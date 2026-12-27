import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pilot, script, startCheck, styles, wrap } from '../bundle.mjs'
import { transaction } from './db.mjs'
import { validateOrigin } from './provider.mjs'
import { execute } from './service.mjs'
import { Problem, requireThat } from './validation.mjs'

function assets() {
  const files = new Map([
    ['/', ['text/html; charset=utf-8', pilot()]],
    ['/app.js', ['text/javascript; charset=utf-8', wrap(script('ui/pilot.mjs'))]],
    ['/check.js', ['text/javascript; charset=utf-8', startCheck]],
    ['/style.css', ['text/css; charset=utf-8', styles('pilot')]],
  ])
  for (const name of ['dmmono-400', 'fraunces-400', 'fraunces-400i', 'inter-400', 'inter-600']) {
    const path = '/assets/' + name + '.woff2'
    files.set(path, ['font/woff2', readFileSync(new URL('..' + path, import.meta.url))])
  }
  for (const type of ['avif', 'webp']) {
    const path = '/assets/podium.' + type
    files.set(path, ['image/' + type, readFileSync(new URL('..' + path, import.meta.url))])
  }
  return files
}

function scoped(pool, secret, action) {
  const digest = createHash('sha256').update(secret).digest()
  return transaction(pool, async db => {
    await db.query('SET LOCAL ROLE valo_api')
    await db.query("SELECT set_config('pilot.browser',$1,true)", [digest.toString('hex')])
    return action(db, digest)
  })
}

function redirect(res, target) {
  res.writeHead(303, { Location: target })
  res.end()
}

const now = () => Math.floor(Date.now() / 1000)

export function createWeb({ origin, provider }, pool, authenticate) {
  validateOrigin(origin)
  const host = new URL(origin).host
  const secure = origin.startsWith('https:')
  const name = secure ? '__Host-valo=' : 'valo-pilot='
  const files = assets()

  function cookie(req) {
    const raw = (req.headers.cookie || '')
      .split(';')
      .map(s => s.trim())
      .find(s => s.startsWith(name))
    const value = raw?.slice(name.length)
    return /^[a-f0-9]{64}$/.test(value) ? value : null
  }
  function setCookie(res, value, seconds) {
    res.setHeader(
      'Set-Cookie',
      name +
        value +
        '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
        seconds +
        (secure ? '; Secure' : ''),
    )
  }

  async function issue(res, kind, data, expires) {
    const secret = randomBytes(32).toString('hex')
    await scoped(pool, secret, async (db, digest) => {
      if (kind === 'pending') await db.query('SELECT pilot.purge_expired_browser_sessions()')
      await db.query(
        'INSERT INTO pilot.browser_sessions(digest,kind,data,expires_at) VALUES ($1,$2,$3,to_timestamp($4))',
        [digest, kind, data, expires],
      )
    })
    setCookie(res, secret, expires - now())
  }

  async function revoke(req, res) {
    const value = cookie(req)
    if (value)
      await scoped(pool, value, (db, digest) =>
        db.query('DELETE FROM pilot.browser_sessions WHERE digest=$1', [digest]),
      )
    setCookie(res, '', 0)
  }

  async function callback(req, res, url) {
    const fail = reason => redirect(res, '/?error=' + reason)
    const value = cookie(req)
    const states = url.searchParams.getAll('state')
    if (!value || states.length !== 1) return fail('expired')
    // Consume exactly one pending attempt, never a session or a different tab's new attempt.
    const pending = await scoped(pool, value, async (db, digest) => {
      const { rows } = await db.query(
        `DELETE FROM pilot.browser_sessions WHERE digest=$1 AND kind='pending'
         AND data->>'state'=$2 AND expires_at>now() RETURNING data`,
        [digest, states[0]],
      )
      return rows[0]?.data
    })
    if (!pending) return fail('expired')
    setCookie(res, '', 0)
    if (url.searchParams.has('error'))
      return fail(url.searchParams.get('error') === 'access_denied' ? 'cancelled' : 'login')
    let identity
    try {
      const { accessToken, subject } = await provider.finish(url, pending)
      identity = await authenticate('Bearer ' + accessToken)
      if (
        identity.subject !== subject ||
        !Number.isSafeInteger(identity.expiresAt) ||
        identity.expiresAt <= now()
      )
        return fail('login')
    } catch {
      return fail('login')
    }
    try {
      await execute(pool, identity, { me: true })
    } catch (error) {
      if (error instanceof Problem && error.status === 403)
        return fail(error.code === 'mfa_required' ? 'mfa' : 'invite')
      throw error
    }
    // Bind the callback to the original login attempt. A revocation while
    // the provider is answering must also cancel the in-flight exchange.
    try {
      await issue(
        res,
        'session',
        { ...identity, loginEpoch: pending.loginEpoch },
        identity.expiresAt,
      )
    } catch (error) {
      if (error.code === 'V0010') return fail('expired')
      throw error
    }
    redirect(res, '/')
  }

  function sameOrigin(req) {
    requireThat(req.headers.origin === origin, 403, 'Same-origin request required.')
  }

  async function handle(req, res) {
    res.setHeader('Referrer-Policy', req.url.startsWith('/auth/') ? 'no-referrer' : 'same-origin')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; " +
        "img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    )
    requireThat(
      req.headers.host === host && req.url.startsWith('/') && !req.url.startsWith('//'),
      400,
    )
    if (req.url.startsWith('/v1/')) return false
    const url = new URL(origin + req.url)
    requireThat(url.origin === origin, 400)
    if (req.method === 'GET' && files.has(url.pathname)) {
      const [type, content] = files.get(url.pathname)
      res.setHeader('Content-Type', type)
      res.end(content)
    } else if (req.method === 'POST' && req.url === '/auth/login') {
      sameOrigin(req)
      const { url: target, pending } = await provider.start()
      await revoke(req, res)
      await issue(res, 'pending', pending, now() + 300)
      redirect(res, target)
    } else if (req.method === 'GET' && url.pathname === '/auth/callback') {
      await callback(req, res, url)
    } else if (req.method === 'POST' && req.url === '/auth/logout') {
      sameOrigin(req)
      await revoke(req, res)
      res.writeHead(204).end()
    } else throw new Problem(404, 'Not found.')
    return true
  }

  async function session(req, res, request) {
    const value = cookie(req)
    const identity =
      value &&
      (await scoped(pool, value, async (db, digest) => {
        const { rows } = await db.query(
          "SELECT data FROM pilot.browser_sessions WHERE digest=$1 AND kind='session' AND expires_at>now()",
          [digest],
        )
        return rows[0]?.data
      }))
    requireThat(identity, 401, 'Sign in to continue.')
    if (request.write) sameOrigin(req)
    if (!request.me) {
      request.expectedAccount = req.headers['x-valo-account']
      requireThat(typeof request.expectedAccount === 'string', 403, 'Account header required.')
    }
    res.setHeader('X-Valo-Expires', String(identity.expiresAt))
    return identity
  }
  return { handle, session }
}

import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { request } from 'node:http'
import { createServer } from './server.mjs'

const origin = 'https://pilot.test'
const token = () => randomBytes(32).toString('base64url')

function cookie(headers) {
  const [issued] = headers['set-cookie']
  assert.match(issued, /^__Host-valo=[a-zA-Z0-9_-]+;/)
  for (const flag of ['HttpOnly', 'Secure', 'Path=/', 'SameSite=Lax'])
    assert.ok(issued.split('; ').includes(flag), 'Missing cookie flag ' + flag)
  const age = Number(/Max-Age=(\d+)/.exec(issued)?.[1])
  assert.ok(age > 0 && age <= 300)
  assert.doesNotMatch(issued, /Domain=/i)
  return issued.split(';')[0]
}

// Exercise the actual cookie and PostgreSQL paths. Only the identity provider is a fixture.
export async function checkSessions(pool, ownerIdentity) {
  const accessToken = token()
  const provider = {
    async start() {
      const pending = { state: token(), nonce: token(), verifier: token() }
      return { url: 'https://login.test/authorize?state=' + pending.state, pending }
    },
    async finish(url, pending) {
      assert.equal(url.searchParams.get('state'), pending.state)
      const subject =
        url.searchParams.get('code') === 'other' ? randomUUID() : ownerIdentity.subject
      return { accessToken, subject }
    },
  }
  let lifetime = 300
  async function authenticate(header) {
    assert.equal(header, 'Bearer ' + accessToken)
    return { ...ownerIdentity, expiresAt: Math.floor(Date.now() / 1000) + lifetime }
  }
  const app = createServer({ pool, authenticate, web: { origin, provider } })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  const address = app.address()
  assert.ok(address && typeof address === 'object')
  const port = address.port

  async function send(method, path, status, extra = {}, body = '') {
    const headers = { Host: 'pilot.test', ...extra }
    const req = request({ host: '127.0.0.1', port, method, path, headers })
    const [res] = await once(req.end(body), 'response')
    let text = ''
    for await (const part of res) text += part
    assert.equal(res.statusCode, status, method + ' ' + path + ' ' + text)
    assert.equal(res.headers['cache-control'], 'no-store')
    if (path.startsWith('/auth/')) assert.equal(res.headers['referrer-policy'], 'no-referrer')
    assert.ok(!text.includes(accessToken) && !JSON.stringify(res.headers).includes(accessToken))
    return { headers: res.headers, text }
  }

  async function start(current = '') {
    const headers = current ? { Origin: origin, Cookie: current } : { Origin: origin }
    const login = await send('POST', '/auth/login', 303, headers)
    const redirect = new URL(login.headers.location)
    assert.equal(redirect.origin, 'https://login.test')
    return { Cookie: cookie(login.headers), state: redirect.searchParams.get('state') }
  }

  async function callback({ Cookie, state }, success, code = 'sample') {
    const path = '/auth/callback?code=' + code + '&state=' + state
    const { headers } = await send('GET', path, 303, { Cookie })
    if (success) {
      assert.equal(headers.location, '/')
      const signedIn = cookie(headers)
      assert.notEqual(signedIn, Cookie)
      return signedIn
    }
    assert.match(headers.location, /^\/\?error=/)
  }

  const me = (Cookie, status) => send('GET', '/v1/me', status, { Cookie })
  try {
    await send('POST', '/auth/login', 400, { Host: 'other.test', Origin: origin })
    await send('POST', '/auth/login', 403)
    await send('POST', '/auth/login', 403, { Origin: 'https://other.test' })
    await callback(await start(), false, 'other')

    const attempt = await start()
    await me(attempt.Cookie, 401)
    await callback({ ...attempt, state: token() }, false)
    await callback({ ...attempt, state: attempt.state + '&state=' + attempt.state }, false)
    const first = await callback(attempt, true)
    await callback(attempt, false)
    await me(first, 200)
    const next = await callback(await start(first), true)
    assert.notEqual(first, next)
    await me(first, 401)

    const account = JSON.parse((await me(next, 200)).text)
    assert.equal(account.role, 'owner')
    const write = {
      Cookie: next,
      'Idempotency-Key': randomUUID(),
      'Content-Type': 'application/json',
    }
    const body = JSON.stringify({ name: 'Sample shop' })
    await send('POST', '/v1/smes', 403, { ...write, Origin: origin }, body)
    await send('POST', '/v1/smes', 403, { ...write, 'X-Valo-Account': account.id }, body)
    await send(
      'POST',
      '/v1/smes',
      409,
      { ...write, Origin: origin, 'X-Valo-Account': account.id },
      body,
    )
    await send(
      'POST',
      '/v1/smes',
      409,
      { ...write, Origin: origin, 'X-Valo-Account': randomUUID() },
      body,
    )

    await send('POST', '/auth/logout', 403, { Cookie: next })
    await me(next, 200)
    // Begin a write in one tab, then finish signing out in another tab
    // after the first session check but before the JSON body completes.
    // This fixture runs serially. The first pool release is the session
    // lookup committing, independent of the Node stream implementation.
    const reading = once(pool, 'release', { signal: AbortSignal.timeout(5000) })
    const slow = request({
      host: '127.0.0.1',
      port,
      method: 'PUT',
      path: '/v1/onboarding',
      headers: { ...write, Host: 'pilot.test', Origin: origin, 'X-Valo-Account': account.id },
    })
    const reply = once(slow, 'response')
    slow.write('{')
    await Promise.race([
      reading,
      reply.then(([response]) => {
        throw Error('Unexpected early response ' + response.statusCode)
      }),
    ])
    await send('POST', '/auth/logout', 204, { Cookie: next, Origin: origin })
    slow.end('"displayName":"Sample","acknowledged":true}')
    const [denied] = await reply
    denied.resume()
    assert.equal(denied.statusCode, 401)
    await me(next, 401)
    const fresh = await callback(await start(), true)
    assert.equal(JSON.parse((await me(fresh, 200)).text).profile, null)
    await send('POST', '/auth/logout', 204, { Cookie: fresh, Origin: origin })

    lifetime = -5
    await callback(await start(), false)
  } finally {
    await app[Symbol.asyncDispose]()
  }
}

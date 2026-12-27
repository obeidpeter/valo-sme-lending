import http from 'node:http'
import { createHash } from 'node:crypto'
import { normalizeScan, ScanError } from './scans.mjs'
import { createAuthenticator, IdentityUnavailable } from './auth.mjs'
import { checkRuntime, openPool } from './db.mjs'
import { createProvider } from './provider.mjs'
import { createWeb } from './web.mjs'
import { execute } from './service.mjs'
import { Problem, requireThat } from './validation.mjs'

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const routes =
  /^\/v1\/smes(?:\/([^/]+)\/loans(?:\/([^/]+)(\/transitions|\/funding|\/servicing)?)?)?$/

function verificationRoute(method, url) {
  const [, , , sme, ...parts] = url.split('/')
  const smeId = sme.toLowerCase()
  requireThat(uuid.test(smeId))
  let loanId
  if (parts[0] === 'loans') {
    loanId = parts[1].toLowerCase()
    requireThat(uuid.test(loanId))
    parts.splice(0, 2)
  }
  const [resource, subject, action, page] = parts
  const write = method === 'PUT'
  const scope = { smeId, loanId, write }
  if (resource === 'underwriting' && loanId) {
    const preview = parts.length === 2 && subject === 'preview'
    requireThat(preview || parts.length === 1, 404, 'Not found.')
    requireThat(write || (method === 'GET' && !preview), 405, 'Method not allowed.')
    return { ...scope, underwriting: preview ? 'preview' : write ? 'save' : 'read' }
  }
  if (resource === 'verification' && parts.length === 1) {
    requireThat(method === 'GET' || (write && !loanId), 405)
    return { ...scope, verification: write ? 'profile' : 'checklist' }
  }
  if (
    resource === 'documents' &&
    parts.length === 2 &&
    (loanId
      ? ['invoice', 'statement'].includes(subject)
      : ['identity', 'registration', 'address'].includes(subject))
  ) {
    requireThat(write, 405)
    return { ...scope, verification: 'upload', kind: subject }
  }
  if (resource === 'documents' && !loanId && uuid.test(subject)) {
    const documentId = subject.toLowerCase()
    if (action === 'review' && parts.length === 3) {
      requireThat(write, 405)
      return { ...scope, verification: 'review', documentId }
    }
    if (action === 'pages' && parts.length === 4 && /^[1-5]$/.test(page)) {
      requireThat(method === 'GET', 405)
      return { ...scope, verification: 'preview', documentId, page: Number(page) }
    }
  }
  throw new Problem(404, 'Not found.')
}

function route(method, url) {
  if (method === 'PUT' && url === '/v1/onboarding') return { onboarding: true, write: true }
  if (
    /^\/v1\/smes\/[^/?]+\/(?:loans\/[^/?]+\/)?(?:verification|documents|underwriting)(?:\/|$)/.test(
      url,
    )
  )
    return verificationRoute(method, url)
  const [path, query, extra] = url.split('?')
  if (path === '/v1/operations' || path === '/v1/reports') {
    requireThat(method === 'GET', 405, 'Method not allowed.')
    const params = new URLSearchParams(query)
    const from = params.get('from')
    const to = params.get('to')
    requireThat(
      extra === undefined &&
        (!query || (path === '/v1/reports' && params.size === 2 && from && to)),
    )
    return { operation: path.slice(4), from, to, write: false }
  }
  const scoped = /^\/v1\/smes\/([^/]+)\/(?:administration|loans\/([^/]+)\/collections)$/.exec(path)
  if (scoped) {
    const smeId = scoped[1].toLowerCase()
    const loanId = scoped[2]?.toLowerCase()
    requireThat(query === undefined && uuid.test(smeId) && (!loanId || uuid.test(loanId)))
    requireThat(method === 'GET' || method === 'PUT', 405, 'Method not allowed.')
    return {
      operation: loanId ? 'collections' : 'administration',
      smeId,
      loanId,
      write: method === 'PUT',
    }
  }
  const me = path === '/v1/me'
  const portfolio = path === '/v1/servicing'
  const match = routes.exec(path)
  requireThat(me || portfolio || match, 404, 'Not found.')
  const smeId = match?.[1]?.toLowerCase()
  const loanId = match?.[2]?.toLowerCase()
  const funding = match?.[3] === '/funding'
  const servicing = match?.[3] === '/servicing'
  const change = match?.[3] === '/transitions'
  if (smeId) requireThat(uuid.test(smeId))
  if (loanId) requireThat(uuid.test(loanId))
  const read = method === 'GET' && !change
  const write =
    method === 'POST' && !me && !portfolio && (!loanId || change || funding || servicing)
  requireThat(read || write, 405, 'Method not allowed.')
  const params = new URLSearchParams(query)
  const after = params.get('after')
  requireThat(
    extra === undefined &&
      (!query || (read && !me && !loanId && params.size === 1 && after && uuid.test(after))),
  )
  return { me, smeId, loanId, after, write, funding, servicing, portfolio }
}

async function readBytes(req, limit) {
  requireThat(
    !req.headers['content-length'] || Number(req.headers['content-length']) <= limit,
    413,
    'Request too large.',
  )
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    requireThat(length <= limit, 413, 'Request too large.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function parseScan(req, pool, identity, request) {
  const type = req.headers['content-type']
  requireThat(
    ['image/jpeg', 'image/png', 'application/pdf'].includes(type),
    415,
    'Upload a JPEG, PNG or PDF.',
  )
  const previous = req.headers['x-valo-previous']
  const profile = req.headers['x-valo-profile']
  requireThat(previous === 'none' || uuid.test(previous))
  requireThat(request.loanId ? profile === undefined : uuid.test(profile))
  const scan = { previous, profile }
  // Authorise before parsing untrusted content. Check membership again at commit.
  await execute(pool, identity, { ...request, scan, preflight: true })
  const bytes = await readBytes(req, 5 * 1024 * 1024)
  try {
    const pages = await normalizeScan(bytes, type)
    requireThat(identity.expiresAt > Date.now() / 1000, 401, 'Session expired.')
    return { ...scan, pages, digest: createHash('sha256').update(bytes).digest() }
  } catch (error) {
    if (error instanceof ScanError) throw new Problem(400, error.message)
    throw error
  }
}

async function parseBody(req) {
  const key = req.headers['idempotency-key']
  if (req.method === 'POST')
    requireThat(typeof key === 'string' && uuid.test(key), 400, 'Provide a UUID Idempotency-Key.')
  requireThat(
    /^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || ''),
    415,
    'Expected JSON.',
  )
  const bytes = await readBytes(req, 8192)
  let body
  try {
    const json = new TextDecoder('utf8', { fatal: true }).decode(bytes)
    // Validate the original numeric token before rounding could turn fractional kobo into an integer.
    body = JSON.parse(json, (name, value, context = { source: '' }) => {
      if (
        typeof value === 'number' &&
        (!Number.isSafeInteger(value) || !/^\d+$/.test(context.source))
      )
        throw Error('Expected an unsigned integer.')
      return value
    })
  } catch {
    throw new Problem(400, 'Invalid JSON.')
  }
  requireThat(body && typeof body === 'object' && !Array.isArray(body))
  return { key: req.method === 'POST' ? key.toLowerCase() : undefined, body }
}

export function createServer({ pool, authenticate, web = null }) {
  const browser = web && createWeb(web, pool, authenticate)
  const options = { requestTimeout: 15000, headersTimeout: 10000, maxHeaderSize: 16384 }
  return http.createServer(options, async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      if (browser && (await browser.handle(req, res))) return
      const request = route(req.method, req.url)
      let identity
      if (browser && req.headers.authorization === undefined) {
        identity = await browser.session(req, res, request)
      } else {
        try {
          identity = await authenticate(req.headers.authorization)
        } catch (err) {
          if (err instanceof IdentityUnavailable)
            throw new Problem(503, 'Identity provider unavailable.')
          res.setHeader('WWW-Authenticate', 'Bearer')
          throw new Problem(401, 'Valid access token required.')
        }
      }
      if ('verification' in request && request.verification === 'upload') {
        Object.assign(request, { scan: await parseScan(req, pool, identity, request) })
        if (browser && req.headers.authorization === undefined)
          identity = await browser.session(req, res, request)
      } else if (request.write) Object.assign(request, await parseBody(req))
      const result = await execute(pool, identity, request)
      if (Buffer.isBuffer(result)) {
        res.setHeader('Content-Type', 'image/jpeg')
        res.setHeader('Content-Disposition', 'inline; filename="document-page.jpg"')
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
        res.end(result)
        return
      }
      res.statusCode = req.method === 'POST' && !request.loanId ? 201 : 200
      res.end(JSON.stringify(result))
    } catch (error) {
      if (!(error instanceof Problem))
        console.error('Pilot API request failed.', error.code ?? 'internal')
      res.statusCode = error instanceof Problem ? error.status : 500
      const body =
        error instanceof Problem
          ? { error: error.message, code: error.code }
          : { error: 'Request failed.' }
      res.end(JSON.stringify(body))
    }
  })
}

if (import.meta.main) {
  const port = Number(process.env.PILOT_PORT || 8766)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PILOT_PORT.')
  const identity = {
    issuer: process.env.OIDC_ISSUER,
    audience: process.env.OIDC_AUDIENCE,
    jwksUrl: process.env.OIDC_JWKS_URL,
  }
  const authenticate = createAuthenticator(identity)
  const origin = process.env.PILOT_ORIGIN
  const web = origin
    ? {
        origin,
        provider: createProvider({
          ...identity,
          origin,
          clientId: process.env.OIDC_CLIENT_ID,
          clientSecret: process.env.OIDC_CLIENT_SECRET,
          authorizationUrl: process.env.OIDC_AUTHORIZATION_URL,
          tokenUrl: process.env.OIDC_TOKEN_URL,
          scope: process.env.OIDC_SCOPE,
        }),
      }
    : null
  const pool = openPool(process.env.DATABASE_URL)
  const server = createServer({ pool, authenticate, web })
  try {
    await checkRuntime(pool)
  } catch {
    await pool.end()
    throw Error('Check DATABASE_URL, migrations and unprivileged valo_api role membership.')
  }
  server.listen(port, '127.0.0.1', () =>
    console.log('Valo pilot API listening on loopback port ' + port),
  )
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => server.close(() => pool.end()))
}

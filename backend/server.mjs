import http from 'node:http'
import { createAuthenticator, IdentityUnavailable } from './auth.mjs'
import { checkRuntime, openPool } from './db.mjs'
import { execute, Problem, requireThat } from './service.mjs'

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const routes = /^\/v1\/smes(?:\/([^/]+)\/loans(?:\/([^/]+)(\/transitions)?)?)?$/

function route(method, url) {
  const [path, query, extra] = url.split('?')
  const me = path === '/v1/me'
  const match = routes.exec(path)
  requireThat(me || match, 404, 'Not found.')
  const smeId = match?.[1]?.toLowerCase()
  const loanId = match?.[2]?.toLowerCase()
  const change = !!match?.[3]
  if (smeId) requireThat(uuid.test(smeId))
  if (loanId) requireThat(uuid.test(loanId))
  const read = method === 'GET' && !change
  const write = method === 'POST' && !me && (!loanId || change)
  requireThat(read || write, 405, 'Method not allowed.')
  const params = new URLSearchParams(query)
  const after = params.get('after')
  requireThat(
    extra === undefined &&
      (!query || (read && !me && !loanId && params.size === 1 && after && uuid.test(after))),
  )
  return { me, smeId, loanId, after, write }
}

async function parseBody(req) {
  const key = req.headers['idempotency-key']
  requireThat(typeof key === 'string' && uuid.test(key), 400, 'Provide a UUID Idempotency-Key.')
  requireThat(
    /^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || ''),
    415,
    'Expected JSON.',
  )
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    requireThat(length <= 8192, 413, 'Request too large.')
    chunks.push(chunk)
  }
  let body
  try {
    const json = new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(chunks))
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
  return { key: key.toLowerCase(), body }
}

export function createServer({ pool, authenticate }) {
  const options = { requestTimeout: 15000, headersTimeout: 10000, maxHeaderSize: 16384 }
  return http.createServer(options, async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      const request = route(req.method, req.url)
      let identity
      try {
        identity = await authenticate(req.headers.authorization)
      } catch (err) {
        if (err instanceof IdentityUnavailable)
          throw new Problem(503, 'Identity provider unavailable.')
        res.setHeader('WWW-Authenticate', 'Bearer')
        throw new Problem(401, 'Valid access token required.')
      }
      if (request.write) Object.assign(request, await parseBody(req))
      const result = await execute(pool, identity, request)
      res.statusCode = request.write && !request.loanId ? 201 : 200
      res.end(JSON.stringify(result))
    } catch (error) {
      if (!(error instanceof Problem))
        console.error('Pilot API request failed.', error.code ?? 'internal')
      res.statusCode = error instanceof Problem ? error.status : 500
      res.end(
        JSON.stringify({ error: error instanceof Problem ? error.message : 'Request failed.' }),
      )
    }
  })
}

if (import.meta.main) {
  const port = Number(process.env.PILOT_PORT || 8766)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PILOT_PORT.')
  const authenticate = createAuthenticator({
    issuer: process.env.OIDC_ISSUER,
    audience: process.env.OIDC_AUDIENCE,
    jwksUrl: process.env.OIDC_JWKS_URL,
  })
  const pool = openPool(process.env.DATABASE_URL)
  const server = createServer({ pool, authenticate })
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

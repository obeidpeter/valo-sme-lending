import http from 'node:http'
import { createHash } from 'node:crypto'
import { normalizeScan, ScanError } from './scans.mjs'
import { IdentityUnavailable } from './auth.mjs'
import { start } from './runtime.mjs'
import { journal } from './monitoring.mjs'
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
    const business = params.get('smeId')
    if (business !== null) requireThat(uuid.test(business))
    const size = business === null ? 2 : 3
    requireThat(
      extra === undefined &&
        (!query || (path === '/v1/reports' && params.size === size && from && to)),
    )
    return { operation: path.slice(4), from, to, smeId: business?.toLowerCase(), write: false }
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

export function createServer({ pool, authenticate, web = null, monitor = null }) {
  const expensive = new Map()
  let active = 0
  const browser = web && createWeb(web, pool, authenticate)
  const options = { requestTimeout: 15000, headersTimeout: 10000, maxHeaderSize: 16384 }
  const app = http.createServer(options, async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    monitor?.observe(req, res, Boolean(browser))
    let reserved
    active++
    try {
      if (monitor && !monitor.ready()) {
        res.setHeader('Retry-After', '10')
        throw new Problem(503, 'Service temporarily unavailable.')
      }
      if (active > 64) {
        res.setHeader('Retry-After', '2')
        throw new Problem(503, 'Service busy. Retry shortly.')
      }
      for (const key of [
        'authorization',
        'host',
        'origin',
        'idempotency-key',
        'x-valo-account',
        'content-type',
      ])
        requireThat((req.headersDistinct[key]?.length ?? 0) <= 1)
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
      // Limit the work actually in progress, even after an impatient client
      // disconnects. Use only authenticated identity, never forwarded IP headers.
      const upload = 'verification' in request && request.verification === 'upload'
      if (upload || ('operation' in request && !request.write)) {
        const key = JSON.stringify([identity.issuer, identity.subject])
        const count = expensive.get(key) ?? 0
        if (count >= 2) {
          res.setHeader('Retry-After', '2')
          throw new Problem(429, 'Wait for other uploads or reports to finish.')
        }
        reserved = key
        expensive.set(key, count + 1)
      }
      if (request.write) {
        if (upload) Object.assign(request, { scan: await parseScan(req, pool, identity, request) })
        else Object.assign(request, await parseBody(req))
        // A slow submission can outlive a token or a sign-out in a different tab.
        // Recheck every write after receiving the body, including JSON and scanned files.
        if (browser && req.headers.authorization === undefined)
          identity = await browser.session(req, res, request)
        requireThat(identity.expiresAt > Date.now() / 1000, 401, 'Session expired.')
      }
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
      if (res.headersSent || res.destroyed) return
      res.statusCode = error instanceof Problem ? error.status : 500
      const body =
        error instanceof Problem
          ? { error: error.message, code: error.code }
          : { error: 'Request failed.' }
      res.end(JSON.stringify(body))
    } finally {
      active--
      if (reserved) {
        const next = expensive.get(reserved) - 1
        if (next) expensive.set(reserved, next)
        else expensive.delete(reserved)
      }
    }
  })
  app.maxConnections = 128
  app.maxRequestsPerSocket = 500
  app.setTimeout(30000)
  return app
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2)
    if (args.length && (args.length !== 1 || args[0] !== '--check')) throw Error('Unknown option.')
    await start(createServer, process.env, args[0] === '--check')
  } catch {
    journal({
      event: 'startup_failed',
      hint: 'Check configuration, credentials, database permissions, migrations and listener ports.',
    })
    process.exitCode = 1
  }
}

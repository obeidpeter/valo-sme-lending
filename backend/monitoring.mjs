import { randomUUID } from 'node:crypto'
import http from 'node:http'

const bounds = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, Infinity]
const areaFor = url => {
  if (url.startsWith('/auth/')) return 'auth'
  if (url.startsWith('/v1/reports') || url.startsWith('/v1/operations')) return 'reporting'
  if (url.startsWith('/v1/')) return 'api'
  return 'web'
}
export const journal = record =>
  console.log(JSON.stringify({ time: new Date().toISOString(), ...record }))

// Only finite categories, counts and server-generated IDs can enter telemetry.
// In particular, never forward callback URLs, exception text, subjects or input headers.
export function monitoring({
  pool,
  check,
  hardened = false,
  log = journal,
  clock = () => performance.now(),
}) {
  let lastSuccess = -Infinity
  let healthy = false
  let draining = false
  let checking = false
  let inflight = 0
  let failures = 0
  let denials = 0
  let signedOutChecks = 0
  let duration = 0
  const counts = new Map()
  const buckets = bounds.map(() => 0)
  const ready = () => !draining && healthy && clock() - lastSuccess < 30000

  async function refresh() {
    if (checking || draining) return
    checking = true
    try {
      await check()
      if (!healthy && !draining) log({ event: 'database_ready' })
      healthy = true
      lastSuccess = clock()
    } catch {
      if (healthy || !failures) log({ event: 'database_check_failed' })
      healthy = false
      failures++
    } finally {
      checking = false
    }
  }

  function observe(req, res, browserEnabled = false) {
    const id = randomUUID()
    const area = areaFor(req.url)
    const started = clock()
    inflight++
    res.setHeader('X-Request-Id', id)
    res.once('close', () => {
      inflight--
      const seconds = (clock() - started) / 1000
      const status = res.writableFinished ? res.statusCode : 499
      const failedLogin =
        area === 'auth' && String(res.getHeader('location')).startsWith('/?error=')
      // The browser asks who is signed in before displaying the login page.
      // Preserve the 401 in request totals and count any supplied credentials as usual.
      const signedOut =
        browserEnabled &&
        status === 401 &&
        req.method === 'GET' &&
        req.url === '/v1/me' &&
        req.headers.authorization === undefined &&
        req.headers.cookie === undefined
      if (signedOut) signedOutChecks++
      else if (failedLogin || status === 401 || status === 403) denials++
      const labels = `area="${area}",status="${status}"`
      counts.set(labels, (counts.get(labels) ?? 0) + 1)
      duration += seconds
      for (const [i, bound] of bounds.entries()) if (seconds <= bound) buckets[i]++
      log({
        event: failedLogin ? 'login_failed' : 'request',
        id,
        area,
        status,
        durationMs: Math.round(seconds * 1000),
      })
    })
  }

  function metrics() {
    const lines = []
    function metric(name, type, value, help) {
      lines.push('# HELP valo_' + name + ' ' + help)
      lines.push('# TYPE valo_' + name + ' ' + type, 'valo_' + name + ' ' + value)
    }
    metric(
      'ready',
      'gauge',
      Number(ready()),
      'Runtime accepting traffic after a recent database check.',
    )
    metric('hardened', 'gauge', Number(hardened), 'Hardened deployment settings enabled.')
    metric('http_inflight', 'gauge', inflight, 'Application responses in progress.')
    metric('db_waiting', 'gauge', pool.waitingCount, 'Requests queued for a database connection.')
    metric('db_connections', 'gauge', pool.totalCount, 'Current PostgreSQL pool size.')
    metric('db_check_failures_total', 'counter', failures, 'Failed database readiness checks.')
    metric('access_denials_total', 'counter', denials, 'Sign-in failures and denied requests.')
    metric(
      'signed_out_checks_total',
      'counter',
      signedOutChecks,
      'Anonymous browser session checks.',
    )
    lines.push('# HELP valo_http_requests_total Application requests by area and status.')
    lines.push('# TYPE valo_http_requests_total counter')
    for (const [labels, count] of counts) lines.push(`valo_http_requests_total{${labels}} ${count}`)
    const name = 'valo_http_request_duration_seconds'
    lines.push('# HELP ' + name + ' Time until application response closes.')
    lines.push('# TYPE ' + name + ' histogram')
    for (const [i, bound] of bounds.entries())
      lines.push(`${name}_bucket{le="${bound === Infinity ? '+Inf' : bound}"} ${buckets[i]}`)
    lines.push(name + '_sum ' + duration, name + '_count ' + buckets.at(-1))
    return lines.join('\n') + '\n'
  }

  // Separate loopback listener. No application routes, cookies, CORS or reflected diagnostics.
  const probes = http.createServer(
    { maxHeaderSize: 4096, requestTimeout: 5000, headersTimeout: 4000 },
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      if (
        !/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(req.headers.host ?? '') ||
        req.method !== 'GET' ||
        !['/readyz', '/livez', '/metrics'].includes(req.url)
      ) {
        res.writeHead(404).end()
        return
      }
      if (req.url === '/metrics') {
        res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
        res.end(metrics())
        return
      }
      const live = req.url === '/livez'
      const ok = live || ready()
      res.statusCode = ok ? 200 : 503
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(live ? { live: true } : { ready: ok }))
    },
  )
  probes.maxConnections = 16
  return {
    probes,
    observe,
    refresh,
    ready,
    metrics,
    drain: () => {
      draining = true
    },
  }
}

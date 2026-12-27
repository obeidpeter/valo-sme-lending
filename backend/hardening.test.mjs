import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chmod, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { configuration } from './config.mjs'
import { monitoring } from './monitoring.mjs'
import { createServer } from './server.mjs'

test('hardened boot requires isolated credentials, HTTPS and separate ports', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'valo-config-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const env = {
    NODE_ENV: 'production',
    PILOT_MODE: 'hardened',
    PILOT_ORIGIN: 'https://pilot.example.test',
    DATABASE_URL_FILE: join(folder, 'db'),
    OIDC_CLIENT_SECRET_FILE: join(folder, 'secret'),
    OIDC_ISSUER: 'https://id.example.test',
    OIDC_CLIENT_ID: 'pilot',
    OIDC_AUDIENCE: 'pilot-api',
    OIDC_JWKS_URL: 'https://id.example.test/keys',
    OIDC_TOKEN_URL: 'https://id.example.test/token',
    OIDC_AUTHORIZATION_URL: 'https://id.example.test/authorise',
  }
  await writeFile(env.DATABASE_URL_FILE, 'postgresql://user:private@127.0.0.1/test\n', {
    mode: 0o600,
  })
  await writeFile(env.OIDC_CLIENT_SECRET_FILE, 'fictional-client-secret\n', { mode: 0o400 })
  await symlink(env.OIDC_CLIENT_SECRET_FILE, join(folder, 'link'))
  assert.equal(configuration(env).probePort, 8767)
  for (const invalid of [
    { PILOT_MODE: undefined },
    { PILOT_MODE: 'typo' },
    { PILOT_ORIGIN: 'http://localhost' },
    { PILOT_PROBE_PORT: '8766' },
    { PILOT_PORT: '0' },
    { PILOT_PORT: '7.5' },
    { PILOT_PROBE_PORT: '65536' },
    { OIDC_CLIENT_SECRET: 'inline' },
    { DATABASE_URL: 'inline' },
    { MIGRATION_DATABASE_URL: 'admin' },
    { TEST_DATABASE_URL: 'test' },
    { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
    { PGOPTIONS: 'unsafe' },
    { OIDC_CLIENT_SECRET_FILE: join(folder, 'link') },
    { DATABASE_URL_FILE: undefined },
  ])
    assert.throws(
      () => configuration({ ...env, ...invalid }),
      err => !String(err).includes('private') && !String(err).includes(folder),
    )
  await chmod(env.OIDC_CLIENT_SECRET_FILE, 0o644)
  assert.throws(() => configuration(env), /permissions/)
})

async function listen(t, server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
  })
  return 'http://127.0.0.1:' + server.address().port
}

function fixture() {
  const logs = []
  let now = 0
  let ok = true
  const monitor = monitoring({
    log: entry => logs.push(entry),
    clock: () => now,
    check: async () => {
      if (!ok) throw Error('private-connection-details')
    },
    pool: { waitingCount: 0, totalCount: 2 },
  })
  return {
    monitor,
    logs,
    fail: () => {
      ok = false
    },
    expire: () => {
      now += 30000
    },
  }
}

test('probes fail closed on stale or failed checks, remain private, and drain traffic', async t => {
  const { monitor, expire, fail, logs } = fixture()
  const url = await listen(t, monitor.probes)
  const app = await listen(
    t,
    createServer({
      monitor,
      pool: null,
      authenticate: async () => {
        throw Error()
      },
    }),
  )
  const status = async path => (await fetch(url + path)).status
  assert.equal(await status('/livez'), 200)
  assert.equal(await status('/readyz'), 503)
  assert.equal(await status('/v1/me'), 404)
  assert.equal(await status('/metrics?token=private'), 404)
  await monitor.refresh()
  assert.equal(await status('/readyz'), 200)
  assert.equal((await fetch(app + '/metrics')).status, 404)
  expire()
  assert.equal(await status('/readyz'), 503)
  const unavailable = await fetch(app + '/v1/me')
  assert.equal(unavailable.status, 503)
  assert.equal(unavailable.headers.get('retry-after'), '10')
  await monitor.refresh()
  assert.equal(monitor.ready(), true)
  fail()
  await monitor.refresh()
  assert.equal(await status('/readyz'), 503)
  assert.equal(await status('/livez'), 200)
  assert.doesNotMatch(JSON.stringify(logs), /private/)
  const second = fixture().monitor
  await second.refresh()
  second.drain()
  await second.refresh()
  assert.equal(second.ready(), false)
})

test('request IDs, logs and metric labels exclude paths, headers, exception text and login codes', async t => {
  const { monitor, logs } = fixture()
  await monitor.refresh()
  const url = await listen(
    t,
    createServer({
      monitor,
      pool: null,
      authenticate: async () => {
        throw Error('private-token')
      },
    }),
  )
  const probe = await listen(t, monitor.probes)
  const headers = {
    Authorization: 'Bearer private-access',
    'X-Request-ID': 'private-id',
    Cookie: 'private-cookie',
  }
  const denied = await fetch(url + '/v1/me', { headers })
  assert.equal(denied.status, 401)
  const id = denied.headers.get('x-request-id')
  assert.match(id, /^[0-9a-f-]{36}$/)
  assert.equal(denied.headers.get('cross-origin-opener-policy'), 'same-origin')
  assert.match(denied.headers.get('permissions-policy'), /geolocation=\(\)/)
  await fetch(url + '/auth/callback?code=private-code&state=private-state')
  await fetch(url + '/v1/smes/private-business/loans')
  const response = await fetch(probe + '/metrics')
  const metrics = await response.text()
  assert.match(response.headers.get('content-type'), /text\/plain/)
  assert.match(metrics, /valo_http_requests_total\{area="api",status="401"\} 1/)
  assert.match(metrics, /valo_http_request_duration_seconds_count 3/)
  assert.match(metrics, /valo_access_denials_total 1/)
  assert.match(metrics, /valo_http_inflight 0/)
  assert.ok(logs.some(entry => entry.id === id))
  assert.doesNotMatch(
    metrics + JSON.stringify(logs),
    /private-|Bearer|callback|cookie|subject|state=|authorization/i,
  )
})

test('signed-out browser checks keep HTTP 401 without paging for failed credentials', async t => {
  const { monitor, logs } = fixture()
  await monitor.refresh()
  const probe = await listen(t, monitor.probes)
  const options = {
    monitor,
    pool: null,
    authenticate: async () => {
      throw Error('Rejected token')
    },
  }
  const url = await listen(
    t,
    createServer({ ...options, web: { origin: 'https://pilot.example.test' } }),
  )
  const check = (path, headers = {}) =>
    new Promise((resolve, reject) => {
      get(url + path, { headers: { host: 'pilot.example.test', ...headers } }, response => {
        response.resume()
        response.on('end', () => resolve(response.statusCode))
      }).on('error', reject)
    })
  for (let i = 0; i < 21; i++) assert.equal(await check('/v1/me'), 401)
  const metrics = async () => (await fetch(probe + '/metrics')).text()
  const initial = await metrics()
  assert.match(initial, /valo_http_requests_total\{area="api",status="401"\} 21\n/)
  assert.match(initial, /valo_access_denials_total 0\n/)
  assert.match(initial, /valo_signed_out_checks_total 21\n/)

  assert.equal(await check('/v1/me', { authorization: 'Bearer private-token' }), 401)
  assert.equal(await check('/v1/me', { cookie: '__Host-valo=private-malformed' }), 401)
  assert.equal(await check('/v1/smes'), 401)
  assert.equal(await check('/auth/callback?code=private-example'), 303)
  const api = await listen(t, createServer(options))
  assert.equal((await fetch(api + '/v1/me')).status, 401)
  const after = await metrics()
  assert.match(after, /valo_signed_out_checks_total 21\n/)
  assert.match(after, /valo_access_denials_total 5\n/)
  assert.doesNotMatch(after + JSON.stringify(logs), /private-/)
})

function signal() {
  let resolve
  const promise = new Promise(done => {
    resolve = done
  })
  return { promise, resolve }
}

test('concurrent expensive requests have per-identity limits, independent of forwarded headers', async t => {
  const { monitor, logs } = fixture()
  await monitor.refresh()
  const waiting = signal()
  let count = 0
  const arrived = signal()
  const pool = {
    connect: async () => {
      if (++count === 2) arrived.resolve()
      await waiting.promise
      throw Error('private-database-details')
    },
  }
  const url = await listen(
    t,
    createServer({
      monitor,
      pool,
      authenticate: async () => ({ issuer: 'test', subject: 'user' }),
    }),
  )
  const first = fetch(url + '/v1/reports')
  const second = fetch(url + '/v1/operations')
  await arrived.promise
  try {
    const busy = await fetch(url + '/v1/reports', { headers: { 'X-Forwarded-For': '127.0.0.2' } })
    assert.equal(busy.status, 429)
    assert.equal(busy.headers.get('retry-after'), '2')
  } finally {
    waiting.resolve()
  }
  for (const response of await Promise.all([first, second, fetch(url + '/v1/reports')])) {
    assert.equal(response.status, 500)
    assert.doesNotMatch(await response.text(), /private/)
  }
  assert.doesNotMatch(JSON.stringify(logs), /private/)
})

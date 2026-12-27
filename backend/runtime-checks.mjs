// Boot the actual service with credential files and a disposable, restricted login.
// Revocation is scoped to this test's random NOINHERIT role.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as pause } from 'node:timers/promises'
import { migrationFiles } from './schema.mjs'
import { checkRuntime } from './db.mjs'

async function reserve() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return { server, port: String(address.port) }
}

async function eventually(condition) {
  for (let i = 0; i < 75; i++) {
    if (await condition()) return
    await pause(250)
  }
  assert.fail('Runtime did not reach expected state.')
}

async function status(port) {
  const req = request({
    host: '127.0.0.1',
    port,
    path: '/v1/me',
    headers: { host: 'pilot.example.test' },
  })
  const [res] = await once(req.end(), 'response')
  res.resume()
  return res.statusCode
}

export async function checkRuntimeService(t, pool, runtime, runtimeUrl) {
  await t.test('runtime rejects missing, extra and modified migration records', async () => {
    const files = await migrationFiles()
    for (const wrong of [
      files.slice(1),
      [...files, files[0]],
      [{ ...files[0], digest: 'changed' }, ...files.slice(1)],
    ])
      await assert.rejects(checkRuntime(runtime, wrong), /Migration history/)
  })
  await t.test(
    'hardened process suspends traffic on database privilege loss and recovers without restarting',
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'valo-boot-'))
      const app = await reserve()
      const probes = await reserve()
      const env = {
        NODE_ENV: 'production',
        PILOT_MODE: 'hardened',
        PILOT_PORT: app.port,
        PILOT_PROBE_PORT: probes.port,
        PILOT_ORIGIN: 'https://pilot.example.test',
        DATABASE_URL_FILE: join(dir, 'db'),
        OIDC_CLIENT_SECRET_FILE: join(dir, 'oidc'),
        OIDC_ISSUER: 'https://login.example.test',
        OIDC_AUDIENCE: 'example-api',
        OIDC_CLIENT_ID: 'example-browser',
        OIDC_JWKS_URL: 'https://login.example.test/keys',
        OIDC_TOKEN_URL: 'https://login.example.test/token',
        OIDC_AUTHORIZATION_URL: 'https://login.example.test/authorize',
      }
      const role = runtimeUrl.username
      assert.match(role, /^test_[0-9a-f]{32}$/)
      const secret = 'internal-test-credential'
      await writeFile(env.DATABASE_URL_FILE, runtimeUrl.href, { mode: 0o600 })
      await writeFile(env.OIDC_CLIENT_SECRET_FILE, secret, { mode: 0o600 })
      app.server.close()
      probes.server.close()
      const child = spawn(
        process.execPath,
        [fileURLToPath(new URL('./server.mjs', import.meta.url))],
        { env },
      )
      let lines = ''
      child.stdout.on('data', chunk => {
        lines += chunk
      })
      child.stderr.on('data', chunk => {
        lines += chunk
      })
      const exited = once(child, 'exit')
      const probe = async path =>
        fetch('http://127.0.0.1:' + probes.port + path, { signal: AbortSignal.timeout(3000) })
      try {
        await eventually(() => child.exitCode !== null || lines.includes('"listening"'))
        assert.equal(child.exitCode, null)
        assert.equal((await probe('/readyz')).status, 200)
        assert.equal(await status(app.port), 401)
        await pool.query('REVOKE valo_api FROM ' + role)
        await eventually(async () => (await probe('/readyz')).status === 503)
        assert.equal((await probe('/livez')).status, 200)
        assert.equal(await status(app.port), 503)
        await pool.query('GRANT valo_api TO ' + role)
        await eventually(async () => (await probe('/readyz')).status === 200)
        assert.equal(await status(app.port), 401)
        const metrics = await (await probe('/metrics')).text()
        assert.match(metrics, /valo_hardened 1/)
        assert.match(metrics, /valo_db_check_failures_total [1-9]/)
      } finally {
        await pool.query('GRANT valo_api TO ' + role)
        child.kill('SIGTERM')
        await exited
        await rm(dir, { recursive: true, force: true })
      }
      assert.equal(child.exitCode, 0)
      assert.ok(lines.includes('"draining"') && lines.includes('database_check_failed'))
      assert.ok(![role, secret, runtimeUrl.password, dir].some(value => lines.includes(value)))
    },
  )
}

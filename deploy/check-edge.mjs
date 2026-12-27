// Exercise the real staged browser assets and proxy on ephemeral loopback ports.
// An isolated readiness stub replaces PostgreSQL for this deployment-only check.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { createServer as socket } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const dir = process.argv[2]
const host = 'pilot.example.test'
const { createServer } = await import(pathToFileURL(dir + '/backend/server.mjs').href)
const { monitoring } = await import(pathToFileURL(dir + '/backend/monitoring.mjs').href)
const monitor = monitoring({
  pool: { waitingCount: 0, totalCount: 0 },
  check: async () => {},
  log: () => {},
  hardened: true,
})
await monitor.refresh()
const app = createServer({
  pool: null,
  authenticate: null,
  monitor,
  web: { origin: 'https://' + host },
})
const probe = monitor.probes

async function port(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}

async function check() {
  const api = await port(app)
  const health = await port(probe)
  const reservation = socket()
  const tls = await port(reservation)
  const template = await readFile(new URL('./nginx.conf', import.meta.url), 'utf8')
  const conf = template
    .replaceAll('listen 443', 'listen 127.0.0.1:' + tls)
    .replaceAll('/etc/valo/tls', dir)
    .replace('127.0.0.1:8766', '127.0.0.1:' + api)
  await writeFile(
    dir + '/edge.conf',
    `daemon off;
pid ${dir}/nginx.pid;
error_log ${dir}/errors.log;
events {}
http {
  access_log ${dir}/access.log;
  client_body_temp_path ${dir}/body;
  proxy_temp_path ${dir}/proxy;
  fastcgi_temp_path ${dir}/fastcgi;
  scgi_temp_path ${dir}/scgi;
  uwsgi_temp_path ${dir}/uwsgi;
  ${conf}
}
`,
  )
  const args = ['-p', dir, '-e', dir + '/errors.log', '-c', dir + '/edge.conf']
  reservation.close()
  await run('nginx', ['-t', ...args])
  const proxy = spawn('nginx', args, { stdio: 'inherit' })
  const finished = once(proxy, 'close')
  try {
    const base = [
      '-q',
      '--silent',
      '--show-error',
      '--noproxy',
      '*',
      '--connect-to',
      host + ':443:127.0.0.1:' + tls,
      '--cacert',
      dir + '/fullchain.pem',
      '--max-time',
      '5',
      '-o',
      '/dev/null',
      '-w',
      '%{http_code}',
    ]
    const code = async (path, ...options) =>
      (await run('curl', [...base, ...options, 'https://' + host + path])).stdout
    for (let i = 0; i < 50; i++) {
      if (await code('/').catch(() => false)) break
      await delay(100)
    }
    await run('bash', ['deploy/smoke.sh', host], {
      env: {
        ...process.env,
        PILOT_PROBE_PORT: String(health),
        VALO_TLS_PORT: String(tls),
        CURL_CA_BUNDLE: dir + '/fullchain.pem',
      },
    })
    assert.equal(await code('/', '-H', 'Host: unrecognised.example.test'), '421')
    assert.equal(
      await code('/auth/login', '-X', 'POST', '-H', 'Origin: https://wrong.example.test'),
      '403',
    )
    assert.equal(await code('/v1/me', '-X', 'PUT', '-H', 'Content-Length: 5242881'), '413')
    const callback = '/auth/callback?code=private-test-marker'
    assert.equal(await code(callback), '303')
    let limited = false
    for (let i = 0; i < 12 && !limited; i++)
      limited = (await code(callback, '-H', 'X-Forwarded-For: 192.0.2.' + i)) === '429'
    assert(limited)
  } finally {
    proxy.kill('SIGTERM')
    await finished
  }
  for (const log of ['errors.log', 'access.log'])
    assert.doesNotMatch(await readFile(dir + '/' + log, 'utf8'), /private-test-marker/)
  console.log('Staged release, nginx TLS, proxy limits, callback privacy and smoke checks passed.')
}

try {
  await check()
} finally {
  app.close()
  probe.close()
}

import { once } from 'node:events'
import { configuration } from './config.mjs'
import { checkRuntime, openPool } from './db.mjs'
import { migrationFiles } from './schema.mjs'
import { journal, monitoring } from './monitoring.mjs'

async function listen(server, port) {
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
}

async function close(server) {
  if (server.listening) await new Promise(resolve => server.close(resolve))
}

export async function start(createServer, env, checkOnly) {
  const config = configuration(env)
  const files = await migrationFiles()
  const pool = openPool(config.database, { runtime: true })
  const monitor = monitoring({
    pool,
    hardened: config.hardened,
    check: () => checkRuntime(pool, files),
  })
  let app
  let timer
  let stopping = false
  async function stop() {
    if (stopping) return
    stopping = true
    monitor.drain()
    clearInterval(timer)
    // Bound shutdown during network or decoder failures. Allow an in-flight
    // transaction to finish before releasing the database pool.
    const deadline = setTimeout(() => process.exit(1), 25000)
    deadline.unref()
    if (app) await close(app)
    await close(monitor.probes)
    await pool.end()
    clearTimeout(deadline)
  }
  try {
    app = createServer({ pool, web: config.web, authenticate: config.authenticate, monitor })
    await monitor.refresh()
    if (!monitor.ready()) throw Error('Database not ready.')
    if (checkOnly) {
      await stop()
      journal({ event: 'preflight_passed', hardened: config.hardened })
      return
    }
    await listen(app, config.appPort)
    if (config.probePort) await listen(monitor.probes, config.probePort)
    timer = setInterval(() => void monitor.refresh(), 10000)
    journal({ event: 'listening', hardened: config.hardened })
    for (const signal of ['SIGTERM', 'SIGINT'])
      process.once(signal, () => {
        journal({ event: 'draining' })
        void stop().catch(() => {
          process.exitCode = 1
        })
      })
  } catch (error) {
    await stop()
    throw error
  }
}

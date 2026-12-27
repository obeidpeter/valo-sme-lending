import { accessSync, closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { createAuthenticator } from './auth.mjs'
import { createProvider } from './provider.mjs'

function port(value) {
  if (!/^[1-9]\d{0,4}$/.test(value) || Number(value) > 65535) throw Error('Invalid listener port.')
  return Number(value)
}

// Read a systemd credential once. Inspect the opened descriptor so the stat
// and read cannot target different files. Never interpolate a path or value.
function secret(env, key, hardened) {
  const file = env[key + '_FILE']
  if (!hardened && !file) return env[key]
  if (env[key] !== undefined || !file || !isAbsolute(file))
    throw Error('Use only a credential file.')
  try {
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = fstatSync(fd)
      if (!stat.isFile() || stat.size > 8192 || stat.mode & 0o077) throw Error()
      const value = readFileSync(fd, 'utf8').replace(/\r?\n$/, '')
      if (!value.trim() || /[\x00-\x1f\x7f]/.test(value)) throw Error()
      return value
    } finally {
      closeSync(fd)
    }
  } catch {
    throw Error('Check credential ownership, size, contents and permissions.')
  }
}

export function configuration(env) {
  const mode = env.PILOT_MODE ?? 'development'
  const hardened = mode === 'hardened'
  if (!['hardened', 'development'].includes(mode) || (env.NODE_ENV === 'production' && !hardened))
    throw Error('Use PILOT_MODE=hardened for production deployments.')
  const origin = env.PILOT_ORIGIN
  const appPort = port(env.PILOT_PORT ?? '8766')
  const probePort =
    hardened || env.PILOT_PROBE_PORT !== undefined ? port(env.PILOT_PROBE_PORT ?? '8767') : null
  if (appPort === probePort) throw Error('Use separate application and monitoring ports.')
  if (hardened) {
    if (!origin?.startsWith('https://')) throw Error('An HTTPS browser origin is required.')
    const forbidden = [
      'MIGRATION_DATABASE_URL',
      'TEST_DATABASE_URL',
      'PGOPTIONS',
      'PGHOST',
      'PGPASSWORD',
      'PGSERVICE',
      'PGSSLMODE',
      'PGUSER',
      'PGDATABASE',
      'NODE_DEBUG',
      'NODE_DEBUG_NATIVE',
    ]
    if (forbidden.some(k => env[k] !== undefined) || env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
      throw Error('Remove operator, debug and database overrides from the service environment.')
    for (const binary of ['pdfinfo', 'pdftoppm', 'prlimit'])
      accessSync('/usr/bin/' + binary, constants.X_OK)
  }
  const database = secret(env, 'DATABASE_URL', hardened)
  if (hardened) {
    const url = URL.parse(database)
    if (!url?.username || !url.hostname || !/^\/[^/]+$/.test(url.pathname) || url.hash)
      throw Error('Use an explicit runtime login, host and database.')
  }
  const identity = {
    issuer: env.OIDC_ISSUER,
    audience: env.OIDC_AUDIENCE,
    jwksUrl: env.OIDC_JWKS_URL,
  }
  const authenticate = createAuthenticator(identity)
  const web = origin
    ? {
        origin,
        provider: createProvider({
          ...identity,
          origin,
          clientId: env.OIDC_CLIENT_ID,
          clientSecret: secret(env, 'OIDC_CLIENT_SECRET', hardened),
          authorizationUrl: env.OIDC_AUTHORIZATION_URL,
          tokenUrl: env.OIDC_TOKEN_URL,
          scope: env.OIDC_SCOPE,
        }),
      }
    : null
  return { appPort, probePort, database, authenticate, web, hardened }
}

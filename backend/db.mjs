import { Pool } from 'pg'

export function openPool(connectionString) {
  if (!connectionString) throw Error('A PostgreSQL connection URL is required.')
  const url = URL.parse(connectionString)
  if (!url || !['postgresql:', 'postgres:'].includes(url.protocol))
    throw Error('Expected a PostgreSQL connection URL.')
  // Do not let connection string options silently weaken certificate verification.
  const socket = url.searchParams.get('host')
  const local =
    socket?.startsWith('/') || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    (url.searchParams.has('host') &&
      (!socket?.startsWith('/') || url.searchParams.getAll('host').length !== 1)) ||
    [...url.searchParams.keys()].some(k => !['host', 'sslmode'].includes(k)) ||
    url.searchParams.getAll('sslmode').some(mode => mode !== 'verify-full') ||
    (!local && !url.searchParams.has('sslmode'))
  )
    throw Error(
      'Use sslmode=verify-full for remote PostgreSQL. Only Unix socket host overrides are supported.',
    )

  const pool = new Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: 10000,
    idle_in_transaction_session_timeout: 15000,
  })
  pool.on('error', () => console.error('Idle PostgreSQL connection failed.'))
  return pool
}

// Test the actual role switch and schema before serving traffic, even for NOINHERIT logins.
export function checkRuntime(pool) {
  return transaction(pool, async db => {
    await db.query('SET LOCAL ROLE valo_api')
    const { rowCount } = await db.query(
      `SELECT 1 FROM pg_roles r WHERE r.rolname IN (session_user, current_user)
       AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb
         OR (r.rolname = 'valo_api' AND r.rolcanlogin)
         OR EXISTS (SELECT FROM pg_class c WHERE c.relnamespace = 'pilot'::regnamespace
                    AND pg_has_role(r.oid, c.relowner, 'MEMBER')))`,
    )
    if (rowCount) throw Error('Use an unprivileged database login for the API.')
    await db.query('SELECT 1 FROM pilot.loans LIMIT 0')
    await db.query('SELECT 1 FROM pilot.profiles LIMIT 0')
    await db.query('SELECT 1 FROM pilot.browser_sessions LIMIT 0')
    await db.query('SELECT 1 FROM pilot.document_reviews LIMIT 0')
    await db.query('SELECT 1 FROM pilot.credit_assessments LIMIT 0')
    await db.query('SELECT 1 FROM pilot.funding_events LIMIT 0')
    await db.query('SELECT 1 FROM pilot.servicing_accounts LIMIT 0')
    await db.query('SELECT 1 FROM pilot.pilot_controls LIMIT 0')
    await db.query('SELECT 1 FROM pilot.latest_promises LIMIT 0')
  })
}

/**
 * @template T
 * @param {import('pg').Pool} pool
 * @param {(client: import('pg').PoolClient) => Promise<T>} work
 */
export async function transaction(pool, work) {
  const client = await pool.connect()
  let broken = false
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      broken = true
    }
    throw error
  } finally {
    client.release(broken)
  }
}

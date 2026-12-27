import { Pool } from 'pg'
import { checkHistory, migrationFiles } from './schema.mjs'

export function openPool(connectionString, { runtime = false } = {}) {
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
    ...(runtime && { query_timeout: 15000 }),
    idle_in_transaction_session_timeout: 15000,
  })
  pool.on('error', () => console.error('Idle PostgreSQL connection failed.'))
  return pool
}

// Test the actual role switch and schema before serving traffic, even for NOINHERIT logins.
export async function checkRuntime(pool, files = undefined) {
  const expected = files ?? (await migrationFiles())
  return transaction(pool, async db => {
    await db.query('SET LOCAL ROLE valo_api')
    await db.query("SET LOCAL statement_timeout='2s'")
    const { rowCount } = await db.query(
      `SELECT 1 FROM pg_roles r WHERE pg_has_role(session_user,r.oid,'MEMBER')
       AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication
         OR r.rolname NOT IN (session_user,current_user)
         OR (r.rolname = 'valo_api' AND r.rolcanlogin) OR (r.rolname=session_user AND r.rolinherit)
         OR has_schema_privilege(r.oid,'pilot','CREATE')
         OR EXISTS (SELECT FROM pg_class c WHERE c.relnamespace = 'pilot'::regnamespace AND c.relowner=r.oid))`,
    )
    if (rowCount) throw Error('Use an unprivileged database login for the API.')
    const {
      rows: [state],
    } = await db.query(
      `SELECT pg_is_in_recovery() OR current_setting('transaction_read_only')='on' AS standby,
       EXISTS (SELECT FROM pg_class c WHERE c.relnamespace='pilot'::regnamespace
         AND c.relkind IN ('r','p') AND c.relname <> 'migrations' AND NOT c.relrowsecurity
         AND has_any_column_privilege(c.oid,'SELECT,INSERT,UPDATE')) AS exposed,
       has_table_privilege('pilot.migrations','INSERT,UPDATE,DELETE,TRUNCATE')
       OR has_table_privilege('pilot.access_events','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
       OR has_function_privilege('pilot.revoke_sessions(uuid)','EXECUTE') AS privileged`,
    )
    if (state.standby || state.exposed || state.privileged)
      throw Error('Database safety checks failed.')
    await checkHistory(db, expected)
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
    await client.query('SET LOCAL search_path = pg_catalog')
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

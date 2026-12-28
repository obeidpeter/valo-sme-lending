// Offline operator commands. The API role cannot provision accounts or assign reviewers.
import { validateIssuer, validSubject } from './auth.mjs'
import { openPool, transaction } from './db.mjs'
import { checkHistory, migrationFiles } from './schema.mjs'

const commands = {
  'revoke-sessions': `SELECT pilot.revoke_sessions(id) AS removed
      FROM pilot.accounts WHERE issuer=$1 AND subject=$2`,
  provision:
    'INSERT INTO pilot.accounts (issuer, subject, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
  disable:
    'UPDATE pilot.accounts SET disabled_at = now() WHERE issuer = $1 AND subject = $2 AND disabled_at IS NULL',
  grant: `INSERT INTO pilot.memberships (account_id, sme_id)
          SELECT id, $3 FROM pilot.accounts
          WHERE issuer = $1 AND subject = $2 AND role = 'reviewer' AND disabled_at IS NULL
          ON CONFLICT DO NOTHING`,
  revoke: `DELETE FROM pilot.memberships AS m USING pilot.accounts AS a
           WHERE m.account_id = a.id AND m.sme_id = $3 AND a.issuer = $1 AND a.subject = $2
           AND a.role = 'reviewer' AND a.disabled_at IS NULL`,
  'grant-release': `INSERT INTO pilot.release_grants(account_id,sme_id)
       SELECT a.id,m.sme_id FROM pilot.accounts a JOIN pilot.memberships m ON m.account_id=a.id
       WHERE a.issuer=$1 AND a.subject=$2 AND a.role='reviewer' AND a.disabled_at IS NULL
         AND m.sme_id=$3 ON CONFLICT DO NOTHING`,
  'revoke-release': `DELETE FROM pilot.release_grants g USING pilot.accounts a
       WHERE g.account_id=a.id AND g.sme_id=$3 AND a.issuer=$1 AND a.subject=$2`,
  'grant-reconcile': `INSERT INTO pilot.reconciliation_grants(account_id,sme_id)
       SELECT a.id,m.sme_id FROM pilot.accounts a JOIN pilot.memberships m ON m.account_id=a.id
       WHERE a.issuer=$1 AND a.subject=$2 AND a.role='reviewer' AND a.disabled_at IS NULL
         AND m.sme_id=$3 ON CONFLICT DO NOTHING`,
  'revoke-reconcile': `DELETE FROM pilot.reconciliation_grants g USING pilot.accounts a
       WHERE g.account_id=a.id AND g.sme_id=$3 AND a.issuer=$1 AND a.subject=$2`,
  'grant-admin': `INSERT INTO pilot.administration_grants(account_id,sme_id)
       SELECT a.id,m.sme_id FROM pilot.accounts a JOIN pilot.memberships m ON m.account_id=a.id
       WHERE a.issuer=$1 AND a.subject=$2 AND a.role='reviewer' AND a.disabled_at IS NULL
         AND m.sme_id=$3 ON CONFLICT DO NOTHING`,
  'revoke-admin': `DELETE FROM pilot.administration_grants g USING pilot.accounts a
       WHERE g.account_id=a.id AND g.sme_id=$3 AND a.issuer=$1 AND a.subject=$2`,
}

const usage =
  'Use an opaque subject ID, or --subject-stdin to read it from standard input. Commands:\n' +
  '  provision <subject> <owner|reviewer>\n  disable <subject>\n' +
  '  grant <subject> <smeId>\n  revoke <subject> <smeId>\n' +
  '  grant-release <subject> <smeId>\n  revoke-release <subject> <smeId>\n' +
  '  grant-reconcile <subject> <smeId>\n  revoke-reconcile <subject> <smeId>\n' +
  '  grant-admin <subject> <smeId>\n  revoke-admin <subject> <smeId>\n' +
  '  revoke-sessions <subject>\n  revoke-all-sessions --confirm\n  audit [beforeEventId]'

async function readSubject() {
  if (process.stdin.isTTY) throw Error()
  let input = ''
  for await (const chunk of process.stdin) {
    input += chunk
    if (input.length > 257) throw Error()
  }
  return input.replace(/\r?\n$/, '')
}

async function parse(command, value, args) {
  if (command === 'audit') {
    if (args.length || (value !== undefined && !/^[1-9]\d{0,18}$/.test(value))) return
    return {
      sql: `SELECT id,recorded_at,operator_name,actor_id,change_ref,action,account_id,account_role,sme_id,sessions_removed
            FROM pilot.access_events WHERE ($1::bigint IS NULL OR id<$1) ORDER BY id DESC LIMIT 100`,
      params: [value ?? null],
    }
  }
  if (command === 'revoke-all-sessions') {
    if (value === '--confirm' && !args.length)
      return { sql: 'SELECT pilot.revoke_sessions(NULL) AS removed', params: [] }
    return
  }
  if (!Object.hasOwn(commands, command)) return
  const subject = value === '--subject-stdin' ? await readSubject() : value
  if (!validSubject(subject) || subject.includes('@')) return
  const accountOnly = command === 'disable' || command === 'revoke-sessions'
  if (args.length !== (accountOnly ? 0 : 1)) return
  if (!accountOnly) {
    if (command === 'provision') {
      if (!['owner', 'reviewer'].includes(args[0])) return
    } else if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(args[0])) return
  }
  validateIssuer(process.env.OIDC_ISSUER)
  /** @type {string} */
  const sql = commands[command]
  return { sql, params: [process.env.OIDC_ISSUER, subject, ...args] }
}

async function main() {
  const [command, value, ...args] = process.argv.slice(2)
  const statement = await parse(command, value, args)
  if (!statement) {
    console.error(usage)
    process.exitCode = 1
    return
  }
  const ref = process.env.PILOT_CHANGE_REF
  if (ref && !/^[A-Z]{2,10}-[1-9][0-9]{0,11}$/.test(ref)) throw Error()
  const files = await migrationFiles()
  const pool = openPool(process.env.MIGRATION_DATABASE_URL)
  try {
    const result = await transaction(pool, async db => {
      // Fail closed on older installations that would accept an unaudited grant.
      await checkHistory(db, files)
      if (ref) await db.query("SELECT set_config('pilot.change_ref',$1,true)", [ref])
      return db.query(statement.sql, statement.params)
    })
    if (command === 'audit') {
      console.log(JSON.stringify(result.rows))
    } else if (result.rowCount !== 1) {
      console.error('No change made. Check the account, role and membership.')
      process.exitCode = 1
    } else if (command === 'revoke-sessions' || command === 'revoke-all-sessions') {
      console.log('Removed ' + result.rows[0].removed + ' browser record(s).')
    } else console.log('Change recorded.')
  } finally {
    await pool.end()
  }
}

main().catch(() => {
  console.error('Operation failed. Check identity settings, migration database, release and input.')
  process.exitCode = 1
})

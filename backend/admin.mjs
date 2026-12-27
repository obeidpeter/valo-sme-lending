// Offline operator commands. The API role cannot provision accounts or assign reviewers.
import { validateIssuer, validSubject } from './auth.mjs'
import { openPool } from './db.mjs'

const commands = {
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

async function main() {
  const [command, subject, ...args] = process.argv.slice(2)
  const issuer = process.env.OIDC_ISSUER
  validateIssuer(issuer)
  const smeId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
  if (
    !Object.hasOwn(commands, command) ||
    !validSubject(subject) ||
    subject.includes('@') ||
    args.length !== (command === 'disable' ? 0 : 1) ||
    (command === 'provision' && !['owner', 'reviewer'].includes(args[0])) ||
    (!['provision', 'disable'].includes(command) && !smeId.test(args[0]))
  ) {
    console.error(
      'Use an opaque subject ID. Commands:\n' +
        '  provision <subject> <owner|reviewer>\n  disable <subject>\n' +
        '  grant <subject> <smeId>\n  revoke <subject> <smeId>\n' +
        '  grant-release <subject> <smeId>\n  revoke-release <subject> <smeId>\n' +
        '  grant-reconcile <subject> <smeId>\n  revoke-reconcile <subject> <smeId>\n' +
        '  grant-admin <subject> <smeId>\n  revoke-admin <subject> <smeId>',
    )
    process.exitCode = 1
    return
  }

  const pool = openPool(process.env.MIGRATION_DATABASE_URL)
  try {
    const result = await pool.query(commands[command], [issuer, subject, ...args])
    if (result.rowCount !== 1) {
      console.error('No change made. Check the account, role and membership.')
      process.exitCode = 1
      return
    }
    console.log('Change recorded.')
  } finally {
    await pool.end()
  }
}

main().catch(() => {
  console.error('Operation failed. Check identity settings, migration database and input.')
  process.exitCode = 1
})

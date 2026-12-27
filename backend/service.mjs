import { createHash } from 'node:crypto'
import { transaction } from './db.mjs'
import { fields, found, label, permitted, Problem, requireThat } from './validation.mjs'
import { verification, checkTransition } from './verification.mjs'
import { underwriting, requireAssessment } from './underwriting.mjs'
import { funding } from './funding.mjs'
import { portfolio, servicing } from './servicing.mjs'
import { servicingSummary } from './repayments.mjs'
import { operations } from './operations.mjs'

// Scope both the SQL queries and the database's row policies to this request.
// Never take an actor ID or role from a client or carry it across pool checkouts.
async function identify(db, identity, { smeId, expectedAccount }) {
  await db.query('SET LOCAL ROLE valo_api')
  await db.query(
    "SELECT set_config('pilot.issuer', $1, true), set_config('pilot.subject', $2, true)",
    [identity.issuer, identity.subject],
  )
  const {
    rows: [actor],
  } = await db.query(
    'SELECT id, role FROM pilot.accounts WHERE issuer = $1 AND subject = $2 AND disabled_at IS NULL',
    [identity.issuer, identity.subject],
  )
  requireThat(actor, 403, 'Invitation required or account disabled.', 'invitation_required')
  requireThat(
    actor.role === 'owner' || identity.mfa,
    403,
    'Lenders must sign in with multi-factor authentication.',
    'mfa_required',
  )
  if (expectedAccount !== undefined)
    requireThat(
      expectedAccount === actor.id,
      409,
      'The signed-in account changed. Reload the page.',
      'account_changed',
    )
  await db.query("SELECT set_config('pilot.actor', $1, true), set_config('pilot.role', $2, true)", [
    actor.id,
    actor.role,
  ])
  if (smeId) {
    const membership = await db.query(
      'SELECT 1 FROM pilot.memberships WHERE account_id = $1 AND sme_id = $2',
      [actor.id, smeId],
    )
    found(membership.rowCount)
  }
  return actor
}

const loanFields = `l.id, l.sme_id AS "smeId", l.principal_kobo AS "principalKobo",
  l.purpose, l.consented_at AS "consentedAt"`
const fundingStatus = `CASE WHEN l.status='approved' THEN pilot.funding_status(l.sme_id,l.id)
  END AS "fundingStatus"`
// The application list needs counts and offer deadlines only. Keep scans,
// review reasons and underwriting notes out of the paginated read.
const progress = `CASE WHEN l.status IN ('submitted','in_review') THEN (
    SELECT json_build_object('uploaded',count(*),
      'verified',count(*) FILTER (WHERE r.status='verified'),
      'rejected',count(*) FILTER (WHERE r.status='rejected'))
    FROM pilot.current_documents(l.sme_id,l.id) d
    LEFT JOIN pilot.document_reviews r ON r.document_id=d.id
  ) END AS documents,
  (SELECT o.expires_at FROM pilot.offers o WHERE o.sme_id=l.sme_id AND o.loan_id=l.id) AS "offerExpiresAt"`
const loan = row => ({ ...found(row), principalKobo: Number(row.principalKobo) })
const servicingJoin = `LEFT JOIN pilot.servicing_accounts a ON a.sme_id=l.sme_id AND a.loan_id=l.id`
function loanWithBalance(row) {
  const { account, ...file } = loan(row)
  return { ...file, servicing: account ? servicingSummary(account) : null }
}

function page(key, rows) {
  const items = rows.slice(0, 50)
  return { [key]: items, next: rows.length > items.length ? items.at(-1).id : null }
}

async function currentAccount(db, actor) {
  const { rows } = await db.query(
    `SELECT display_name AS "displayName", institution, completed_at AS "completedAt"
     FROM pilot.profiles WHERE account_id = $1`,
    [actor.id],
  )
  return { ...actor, profile: rows[0] ?? null }
}

function profileLabel(value, limit) {
  requireThat(typeof value === 'string')
  return label(value.normalize('NFC'), limit)
}

async function onboard(db, actor, body) {
  const reviewer = actor.role === 'reviewer'
  const allowed = ['displayName', 'acknowledged']
  if (reviewer) allowed.push('institution')
  fields(body, allowed)
  requireThat(body.acknowledged === true)
  const displayName = profileLabel(body.displayName, 80)
  const institution = reviewer ? profileLabel(body.institution, 120) : null
  // The primary key serialises concurrent first saves. A separate read sees the winner
  // even when its row was still uncommitted at the start of our insert.
  await db.query(
    `INSERT INTO pilot.profiles (account_id, display_name, institution)
     VALUES ($1, $2, $3) ON CONFLICT (account_id) DO NOTHING`,
    [actor.id, displayName, institution],
  )
  const account = await currentAccount(db, actor)
  requireThat(
    account.profile.displayName === displayName && account.profile.institution === institution,
    409,
    'This account already has a different profile. Reload the page.',
  )
  return account
}

async function read(db, actor, { me, smeId, loanId, after }) {
  if (me) return currentAccount(db, actor)
  if (!smeId) {
    const { rows } = await db.query(
      `SELECT s.id, s.name FROM pilot.smes s JOIN pilot.memberships m ON m.sme_id = s.id
       WHERE m.account_id = $1 AND ($2::uuid IS NULL OR s.id > $2) ORDER BY s.id LIMIT 51`,
      [actor.id, after],
    )
    return page('smes', rows)
  }
  if (!loanId) {
    const { rows } = await db.query(
      `SELECT ${loanFields}, l.status, l.version, ${fundingStatus},
        ${progress}, to_jsonb(a) AS account
       FROM pilot.loans l ${servicingJoin}
       WHERE l.sme_id = $1 AND ($2::uuid IS NULL OR l.id > $2) ORDER BY l.id LIMIT 51`,
      [smeId, after],
    )
    return page('loans', rows.map(loanWithBalance))
  }
  // Read the current version and the timeline in one statement so they share a snapshot.
  const { rows } = await db.query(
    `SELECT ${loanFields}, l.status, l.version, ${fundingStatus},to_jsonb(a) AS account,
      (SELECT json_agg(json_build_object('version', e.version, 'status', e.status,
                'reason', e.reason, 'at', e.recorded_at) ORDER BY e.version)
       FROM pilot.loan_events e WHERE e.sme_id = l.sme_id AND e.loan_id = l.id) AS events
     FROM pilot.loans l ${servicingJoin} WHERE l.sme_id = $1 AND l.id = $2`,
    [smeId, loanId],
  )
  return loanWithBalance(rows[0])
}

async function createSme(db, actor, body) {
  permitted(actor.role === 'owner')
  fields(body, ['name'])
  const {
    rows: [sme],
  } = await db.query('INSERT INTO pilot.smes(name, created_by) VALUES ($1,$2) RETURNING id, name', [
    label(body.name, 120),
    actor.id,
  ])
  await db.query('INSERT INTO pilot.memberships(account_id,sme_id) VALUES ($1,$2)', [
    actor.id,
    sme.id,
  ])
  return sme
}

async function submit(db, actor, smeId, body) {
  permitted(actor.role === 'owner')
  fields(body, ['principalKobo', 'purpose', 'consent'])
  requireThat(
    body.consent === true && Number.isSafeInteger(body.principalKobo) && body.principalKobo > 0,
  )
  const { rows } = await db.query(
    `INSERT INTO pilot.loans AS l(sme_id,submitted_by,principal_kobo,purpose)
     VALUES ($1,$2,$3,$4) RETURNING ${loanFields}, l.status, l.version`,
    [smeId, actor.id, body.principalKobo, label(body.purpose, 240)],
  )
  return loan(rows[0])
}

async function transition(db, actor, { smeId, loanId }, body) {
  const { status, version } = body
  const extra =
    status === 'approved'
      ? ['approvalRef', 'assessmentId']
      : status === 'declined'
        ? ['reason']
        : []
  fields(body, ['status', 'version', ...extra])
  requireThat(Number.isInteger(version) && version > 0 && version <= 2147483647)
  requireThat(['withdrawn', 'in_review', 'approved', 'declined'].includes(status))
  permitted(status === 'withdrawn' ? actor.role === 'owner' : actor.role === 'reviewer')
  await checkTransition(db, { smeId, loanId }, body)
  if (status === 'approved') await requireAssessment(db, { smeId, loanId }, body.assessmentId)
  const reason = status === 'declined' ? label(body.reason, 500) : null
  const from =
    status === 'withdrawn'
      ? ['submitted', 'in_review']
      : [status === 'in_review' ? 'submitted' : 'in_review']
  // A competing update rechecks this predicate after acquiring the row lock.
  const { rows } = await db.query(
    `UPDATE pilot.loans AS l SET status = $1, reason = $2, version = version + 1
     WHERE sme_id = $3 AND id = $4 AND version = $5 AND status = ANY($6::pilot.loan_status[])
     RETURNING ${loanFields}, l.status, l.version`,
    [status, reason, smeId, loanId, version, from],
  )
  if (!rows.length) {
    found(
      (await db.query('SELECT 1 FROM pilot.loans WHERE sme_id = $1 AND id = $2', [smeId, loanId]))
        .rowCount,
    )
    throw new Problem(409, 'Loan changed or transition unavailable. Reload the loan.')
  }
  return loan(rows[0])
}

async function replay(db, receipt) {
  if (receipt.servicing_version) {
    const { rows } = await db.query(
      'SELECT id,version,action FROM pilot.servicing_events WHERE sme_id=$1 AND loan_id=$2 AND version=$3',
      [receipt.sme_id, receipt.loan_id, receipt.servicing_version],
    )
    return found(rows[0])
  }
  if (receipt.funding_version)
    return found(
      (
        await db.query(
          'SELECT version,status FROM pilot.funding_events WHERE sme_id=$1 AND loan_id=$2 AND version=$3',
          [receipt.sme_id, receipt.loan_id, receipt.funding_version],
        )
      ).rows[0],
    )
  if (!receipt.loan_id)
    return found(
      (await db.query('SELECT id,name FROM pilot.smes WHERE id = $1', [receipt.sme_id])).rows[0],
    )
  // Principal, purpose and consent time are immutable. Status comes from the original event.
  const { rows } = await db.query(
    `SELECT ${loanFields}, e.status, e.version FROM pilot.loans l
     JOIN pilot.loan_events e ON e.sme_id = l.sme_id AND e.loan_id = l.id
     WHERE l.sme_id = $1 AND l.id = $2 AND e.version = $3`,
    [receipt.sme_id, receipt.loan_id, receipt.version],
  )
  return loan(rows[0])
}

async function write(db, actor, request) {
  const { smeId, loanId, key, body } = request
  // All accepted request bodies are flat. Property order is immaterial on retry.
  const entries = Object.keys(body)
    .sort()
    .map(name => [name, body[name]])
  // Keep existing receipt hashes stable while distinguishing the loan POST routes.
  const target = [smeId, loanId, entries]
  if (request.funding) target.push('funding')
  if (request.servicing) target.push('servicing')
  const fingerprint = createHash('sha256').update(JSON.stringify(target)).digest()
  // Serialise retries for this identity and key, including across API processes.
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [actor.id + '/' + key])
  const {
    rows: [prior],
  } = await db.query('SELECT * FROM pilot.receipts WHERE account_id=$1 AND request_id=$2', [
    actor.id,
    key,
  ])
  if (prior) {
    requireThat(prior.fingerprint.equals(fingerprint), 409, 'Idempotency key already used.')
    return replay(db, prior)
  }
  let result
  if (!smeId) result = await createSme(db, actor, body)
  else if (!loanId) result = await submit(db, actor, smeId, body)
  else if (request.funding) result = await funding(db, actor, request)
  else if (request.servicing) result = await servicing(db, actor, request)
  else result = await transition(db, actor, request, body)
  const receipt = await db.query(
    `INSERT INTO pilot.receipts(account_id,request_id,fingerprint,sme_id,loan_id,version,funding_version,servicing_version)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
    [
      actor.id,
      key,
      fingerprint,
      smeId || result.id,
      smeId ? (loanId ?? result.id) : null,
      result.loanVersion ?? result.version ?? null,
      request.funding ? result.version : null,
      request.servicing ? result.version : null,
    ],
  )
  requireThat(receipt.rowCount, 409, 'Idempotency key already used.')
  if (request.servicing) return { version: result.version, action: result.action, id: result.id }
  return request.funding ? { version: result.version, status: result.status } : result
}

export function execute(pool, identity, request) {
  return transaction(pool, async db => {
    const actor = await identify(db, identity, request)
    if (request.onboarding) return onboard(db, actor, request.body)
    if (request.expectedAccount !== undefined) {
      const { profile } = await currentAccount(db, actor)
      requireThat(profile, 409, 'Complete your profile first.')
    }
    if (request.verification) return verification(db, actor, request)
    if (request.underwriting) return underwriting(db, actor, request)
    if (request.funding && !request.body) return funding(db, actor, request)
    if (request.portfolio) return portfolio(db, actor, request.after)
    if (request.operation) return operations(db, actor, request)
    if (request.servicing && !request.body) return servicing(db, actor, request)
    return request.body ? write(db, actor, request) : read(db, actor, request)
  }).catch(error => {
    if (error.code === 'V0001') throw new Problem(409, 'New lending is paused for this business.')
    if (error.code === 'V0002')
      throw new Problem(409, 'The business would exceed its pilot exposure limit.')
    throw error
  })
}

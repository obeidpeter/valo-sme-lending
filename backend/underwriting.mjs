import { createHash } from 'node:crypto'
import { calculate } from './affordability.mjs'
import { fields, found, label, permitted, requireThat } from './validation.mjs'
import { lock } from './verification.mjs'

const policy = 'cash-flow-v1'
const stale = 'The file or its commitments changed. Refresh and recalculate the assessment.'
const assessmentFields = `id, loan_version AS version, array_to_string(document_ids, ':') AS "approvalRef",
  to_char(last_month, 'YYYY-MM') AS "lastMonth", cash_flow AS rows, rate_bps AS "rateBps",
  committed_kobo AS "committedKobo", result, policy, rationale, created_at AS "createdAt"`
const assessment = row => ({ ...row, committedKobo: Number(row.committedKobo) })

// Call only under the SME lock also used for evidence changes and loan decisions.
// PostgreSQL supplies the periods, verified revision IDs and aggregate commitments.
async function creditFile(db, { smeId, loanId }) {
  const { rows } = await db.query(
    `SELECT l.status,l.version,l.principal_kobo,l.assessment_id,
       pilot.approval_set(l.sme_id,l.id) AS docs, pilot.commitments(l.sme_id,l.id) AS reserved,
       ARRAY(SELECT to_char(m,'YYYY-MM') FROM unnest(pilot.statement_months()) m) AS periods
     FROM pilot.loans l WHERE l.sme_id=$1 AND l.id=$2`,
    [smeId, loanId],
  )
  const record = found(rows[0])
  const history = (
    await db.query(
      `SELECT ${assessmentFields} FROM pilot.credit_assessments
     WHERE sme_id=$1 AND loan_id=$2 AND reviewer_id=pilot.actor()
     ORDER BY revision DESC LIMIT 10`,
      [smeId, loanId],
    )
  ).rows.map(assessment)
  const approved = record.status === 'approved'
  const current =
    (approved ? history.find(item => item.id === record.assessment_id) : history[0]) ?? null
  const reserved = Number(record.reserved)
  const committedKobo = Number.isSafeInteger(reserved) ? reserved : null
  const approvalRef = record.docs?.join(':') ?? null
  const periods = record.periods
  const fresh = !!(
    current &&
    record.status === 'in_review' &&
    current.policy === policy &&
    current.version === record.version &&
    current.approvalRef === approvalRef &&
    periods.includes(current.lastMonth) &&
    current.committedKobo === committedKobo
  )
  const ready = fresh && current.result.eligible === true
  const report = {
    current,
    history,
    committedKobo,
    periods,
    ready,
    stale: !!current && record.status === 'in_review' && !fresh,
    legacy: approved && !record.assessment_id,
  }
  return { record, report, approvalRef }
}

// Keep the decision separate from the recommendation. A reference to a superseded
// assessment or another reviewer's work cannot authorise the transition.
export async function requireAssessment(db, scope, assessmentId) {
  const { report } = await creditFile(db, scope)
  requireThat(
    report.ready && report.current.id === assessmentId,
    409,
    'Save a current assessment that meets the cash-flow test before approval.',
    'assessment_required',
  )
  await db.query("SELECT set_config('pilot.assessment',$1,true)", [assessmentId])
}

async function statementOpened(db, ids) {
  const { rows } = await db.query('SELECT pilot.opened_statement($1) AS opened', [ids])
  requireThat(
    rows[0].opened,
    409,
    'Open every page of the verified financial statement before assessing it.',
  )
}

export async function underwriting(db, actor, request) {
  permitted(actor.role === 'reviewer')
  const { smeId, loanId, underwriting: action, body } = request
  await lock(db, smeId, action !== 'save')
  const { report, record, approvalRef } = await creditFile(db, request)
  if (action === 'read') return report
  const save = action === 'save'
  const inputs = ['version', 'approvalRef', 'lastMonth', 'rows', 'rateBps']
  fields(body, save ? [...inputs, 'previewRef', 'previous', 'rationale', 'confirmed'] : inputs)
  requireThat(
    record.status === 'in_review' &&
      approvalRef &&
      body.approvalRef === approvalRef &&
      body.version === record.version,
    409,
    'Start review and verify all five current documents first.',
  )
  const { committedKobo, periods, current } = report
  requireThat(committedKobo !== null, 409, 'The approved commitments exceed the calculation range.')
  const { rows, rateBps, lastMonth } = body
  requireThat(
    periods.includes(lastMonth),
    400,
    'Use a statement ending last month or the month before.',
  )
  await statementOpened(db, record.docs)
  const principalKobo = Number(record.principal_kobo)
  const result = calculate({ rows, rateBps, principalKobo, committedKobo })
  // This digest is a comparison token only. The server recalculates every field
  // from validated inputs, independently of what the browser displayed.
  const previewRef = createHash('sha256')
    .update(
      JSON.stringify([
        policy,
        actor.id,
        smeId,
        loanId,
        record.version,
        approvalRef,
        principalKobo,
        lastMonth,
        rows,
        rateBps,
        committedKobo,
        result,
      ]),
    )
    .digest('hex')
  if (!save) return { previewRef, committedKobo, result, policy }

  requireThat(body.previewRef === previewRef, 409, stale)
  requireThat(body.confirmed === true, 400, 'Confirm the statement figures and assessment.')
  const rationale = label(body.rationale, 1000)
  if (
    current &&
    !report.stale &&
    current.rationale === rationale &&
    current.rateBps === rateBps &&
    current.lastMonth === lastMonth &&
    JSON.stringify(current.rows) === JSON.stringify(rows)
  )
    return current
  requireThat((current?.id ?? null) === body.previous, 409, stale)
  const saved = await db.query(
    `INSERT INTO pilot.credit_assessments
     (sme_id,loan_id,reviewer_id,loan_version,document_ids,policy,last_month,cash_flow,
      rate_bps,committed_kobo,result,rationale)
     VALUES ($1,$2,pilot.actor(),$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING ${assessmentFields}`,
    [
      smeId,
      loanId,
      record.version,
      record.docs,
      policy,
      lastMonth + '-01',
      rows,
      rateBps,
      committedKobo,
      result,
      rationale,
    ],
  )
  return assessment(saved.rows[0])
}

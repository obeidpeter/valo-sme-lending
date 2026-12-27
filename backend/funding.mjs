import { randomUUID } from 'node:crypto'
import { agreementFor } from './agreements.mjs'
import { fields, found, label, permitted, Problem, requireThat } from './validation.mjs'
import { lock } from './verification.mjs'

const stale = 'Funding changed or this step is unavailable. Refresh the application.'
const outcomes = {
  issue: 'offered',
  accept: 'accepted',
  reject: 'rejected',
  sign: 'signed',
  prepare: 'prepared',
  disburse: 'disbursed',
  cancel: 'cancelled',
}
const closed = ['cancelled', 'rejected', 'disbursed', 'expired']

// Only the original approver can read the assessment. Once issued, all parties see
// the agreed financial terms from the offer without access to private credit notes.
async function readFile(db, { smeId, loanId }) {
  const { rows } = await db.query(
    `SELECT l.status AS decision,l.version AS loan_version,l.principal_kobo,l.purpose,
      l.submitted_by=pilot.actor() AS applicant, e.actor_id=pilot.actor() AS issuer,
      l.assessment_id IS NULL AS legacy, pilot.parties_active(l.sme_id,l.id) AS active,
      pilot.opened_invoice(l.approval_documents) AS opened,
      l.approval_documents=pilot.approval_set(l.sme_id,l.id) AS verified,
      EXISTS(SELECT FROM pilot.release_grants g WHERE g.sme_id=l.sme_id AND g.account_id=pilot.actor()) AS authority,
      pilot.funding_status(l.sme_id,l.id) AS status,
      pilot.lending_block(l.sme_id) AS hold,
      k.legal_name,k.registration_number,k.representative,
      coalesce(o.lender,p.institution) AS lender,coalesce(o.rate_bps,a.rate_bps) AS rate,
      a.result->'instalmentsKobo'=to_jsonb(pilot.offer_instalments(l.principal_kobo,a.rate_bps)) AS price_matches,
      coalesce(to_jsonb(o.instalments),a.result->'instalmentsKobo') AS instalments,
      coalesce(o.last_month,a.last_month)=ANY(pilot.statement_months()) AS recent,
      to_char(a.last_month,'YYYY-MM-DD') AS last_month,
      o.id AS offer_id,o.supplier,o.invoice_ref,o.issued_at,o.expires_at,o.agreement_text,o.digest,
      clock_timestamp() AS now
    FROM pilot.loans l
    JOIN pilot.loan_events e ON e.sme_id=l.sme_id AND e.loan_id=l.id AND e.version=l.version
    LEFT JOIN pilot.credit_assessments a ON a.id=l.assessment_id
    LEFT JOIN pilot.profiles p ON p.account_id=e.actor_id
    LEFT JOIN pilot.offers o ON o.loan_id=l.id
    LEFT JOIN pilot.documents d ON d.id=ANY(l.approval_documents) AND d.kind='registration'
    LEFT JOIN pilot.kyc_profiles k ON k.id=d.profile_id
    WHERE l.sme_id=$1 AND l.id=$2`,
    [smeId, loanId],
  )
  const file = found(rows[0])
  requireThat(file.decision === 'approved', 409, 'Approve the application before funding.')
  return file
}

function terms(file) {
  if (!file.offer_id && !file.price_matches) return null
  if (!file.rate || !file.lender || !file.instalments) return null
  const principalKobo = Number(file.principal_kobo)
  const totalKobo = file.instalments.reduce((sum, amount) => sum + amount, 0)
  return {
    principalKobo,
    rateBps: file.rate,
    chargeKobo: totalKobo - principalKobo,
    totalKobo,
    instalmentsKobo: file.instalments,
    borrower: file.legal_name,
    registrationNumber: file.registration_number,
    representative: file.representative,
    lender: file.lender,
    purpose: file.purpose,
  }
}

function block(file) {
  if (file.legacy)
    return 'This approval predates underwriting. Submit a new application for an offer.'
  if (closed.includes(file.status)) return null
  if (file.hold === 'paused') return 'New lending is paused for this business.'
  if (file.hold === 'limit') return 'The business would exceed its pilot exposure limit.'
  if (!file.active) return 'An account or assignment changed. Contact the pilot coordinator.'
  if (!file.verified || file.recent === false)
    return 'The approval documents changed or the financial statement is out of date. Start a new application.'
  if (file.issuer && !file.lender) return 'Complete the lender profile before issuing an offer.'
  if (file.issuer && !file.offer_id && !file.price_matches)
    return 'The saved instalments do not match the approved price. Start a new application.'
  return null
}

function controls(file, actor, blocked) {
  const maker = actor.role === 'reviewer' && file.issuer
  const applicant = actor.role === 'owner' && file.applicant
  const checker = actor.role === 'reviewer' && !file.issuer && file.authority
  const authorised = {
    issue: maker,
    accept: applicant,
    reject: applicant,
    sign: applicant,
    prepare: maker,
    disburse: checker,
    cancel: maker || applicant || checker,
  }
  const actions = []
  const status = file.status
  if (!closed.includes(status) && !file.legacy) {
    if (!blocked) {
      if (status === 'approved' && maker) actions.push('issue')
      if (status === 'offered' && applicant) actions.push('accept')
      if (status === 'accepted' && applicant) actions.push('sign')
      if (status === 'signed' && maker) actions.push('prepare')
      if (status === 'prepared' && checker) actions.push('disburse')
    }
    if (status === 'offered' && applicant) actions.push('reject')
    if (
      (maker && (file.offer_id || (blocked && file.lender))) ||
      (applicant && ['accepted', 'signed', 'prepared'].includes(status)) ||
      (checker && status === 'prepared')
    )
      actions.push('cancel')
  }
  return { authorised, actions }
}

function page(file, history, actions, blocked) {
  const offer = file.offer_id
    ? {
        id: file.offer_id,
        supplier: file.supplier,
        invoiceRef: file.invoice_ref,
        issuedAt: file.issued_at,
        expiresAt: file.expires_at,
      }
    : null
  const signature = history.find(event => event.status === 'signed')
  const agreement = offer
    ? {
        text: file.agreement_text,
        digest: file.digest,
        signedAt: signature?.at ?? null,
        signer: signature?.signer ?? null,
      }
    : null
  const events = history.map(({ status, at, reason }) => ({ status, at, reason }))
  let disbursement = null
  if (file.status === 'disbursed') {
    const payment = history.at(-1)
    disbursement = {
      reference: 'SIM-' + payment.payment_ref,
      amountKobo: Number(file.principal_kobo),
      disbursedAt: payment.at,
      dueDates: payment.dates,
    }
  }
  return {
    version: events.length,
    status: file.status,
    actions,
    blocked,
    terms: terms(file),
    offer,
    agreement,
    disbursement,
    events,
  }
}

async function issue(db, { smeId, loanId, body }, file) {
  const offer = {
    id: randomUUID(),
    issuedAt: file.now,
    expiresAt: new Date(file.now.getTime() + 7 * 86400000),
    supplier: label(body.supplier, 120),
    invoiceRef: label(body.invoiceRef, 60),
  }
  const { text, digest } = agreementFor(loanId, terms(file), offer)
  await db.query(
    `INSERT INTO pilot.offers
      (sme_id,loan_id,id,issuer_id,lender,supplier,invoice_ref,rate_bps,instalments,
       last_month,issued_at,expires_at,agreement_text,digest)
     VALUES ($1,$2,$3,pilot.actor(),$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      smeId,
      loanId,
      offer.id,
      file.lender,
      offer.supplier,
      offer.invoiceRef,
      file.rate,
      file.instalments,
      file.last_month,
      offer.issuedAt,
      offer.expiresAt,
      text,
      digest,
    ],
  )
  return offer.id
}

async function record(db, request, file, history, authorised, actions, blocked) {
  const { smeId, loanId, body } = request
  const { action, version, confirmed } = body
  requireThat(typeof action === 'string' && Object.hasOwn(outcomes, action))
  permitted(authorised[action])
  const extra = {
    issue: ['supplier', 'invoiceRef'],
    reject: ['reason'],
    cancel: ['reason'],
    sign: ['digest', 'signer'],
  }
  fields(body, [
    'action',
    'version',
    'confirmed',
    ...(action === 'issue' ? [] : ['offerId']),
    ...(extra[action] ?? []),
  ])
  requireThat(confirmed === true && Number.isInteger(version) && version >= 0)
  requireThat(version === history.length && actions.includes(action), 409, blocked ?? stale)
  if (action !== 'issue') requireThat((body.offerId ?? null) === file.offer_id, 409, stale)
  if (action === 'issue' || action === 'disburse')
    requireThat(file.opened, 409, 'Open every page of the verified invoice before continuing.')

  const reason = ['reject', 'cancel'].includes(action) ? label(body.reason, 500) : null
  const signer = action === 'sign' ? label(body.signer, 120) : null
  if (action === 'sign') {
    requireThat(
      body.digest === file.digest,
      409,
      'The agreement changed. Refresh and read it again.',
    )
    requireThat(
      signer === file.representative,
      400,
      'Enter the verified representative’s name exactly.',
    )
  }
  const offerId = action === 'issue' ? await issue(db, request, file) : file.offer_id
  const { rows } = await db.query(
    `INSERT INTO pilot.funding_events
     (sme_id,loan_id,offer_id,version,status,actor_id,reason,signer,signed_digest,confirmed)
     VALUES ($1,$2,$3,$4,$5,pilot.actor(),$6,$7,$8,$9) RETURNING version,status`,
    [
      smeId,
      loanId,
      offerId,
      version + 1,
      outcomes[action],
      reason,
      signer,
      signer ? file.digest : null,
      confirmed,
    ],
  )
  return { ...rows[0], loanVersion: file.loan_version }
}

export async function funding(db, actor, request) {
  const { smeId, loanId, body } = request
  // Also serialises concurrent approvals, evidence updates and changes to reservations.
  await lock(db, smeId, !body)
  const file = await readFile(db, request)
  const { rows: history } = await db.query(
    `SELECT status,recorded_at AS at,reason,signer,payment_ref,
       CASE WHEN status='disbursed' THEN ARRAY(
         SELECT to_char((recorded_at AT TIME ZONE 'Africa/Lagos')::date + days,'YYYY-MM-DD')
         FROM unnest(ARRAY[30,60,90]) days
       ) END AS dates
     FROM pilot.funding_events
     WHERE sme_id=$1 AND loan_id=$2 ORDER BY version`,
    [smeId, loanId],
  )
  const blocked = block(file)
  const { authorised, actions } = controls(file, actor, blocked)
  if (!body) return page(file, history, actions, blocked)
  try {
    return await record(db, request, file, history, authorised, actions, blocked)
  } catch (error) {
    if (
      error.code === '23505' &&
      [
        'funding_events_sme_id_invoice_digest_key',
        'funding_events_sme_id_invoice_key_key',
      ].includes(error.constraint)
    )
      throw new Problem(409, 'A simulated supplier payment already exists for that invoice.')
    if (['23505', '23514', '42501'].includes(error.code)) throw new Problem(409, stale)
    throw error
  }
}

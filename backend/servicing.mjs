import { allocationsFor, balances, servicingSummary } from './repayments.mjs'
import { followUpDue } from './analytics.mjs'
import { lock } from './verification.mjs'
import { date, fields, found, label, permitted, Problem, requireThat } from './validation.mjs'

const stale = 'The servicing record changed. Refresh before continuing.'
const paymentStatus = {
  record: 'pending',
  reconcile: 'reconciled',
  reject: 'rejected',
  request_reversal: 'reversal_pending',
  decline_reversal: 'reconciled',
  reverse: 'reversed',
}

export async function portfolio(db, actor, after) {
  permitted(actor.role === 'reviewer')
  const { rows } = await db.query(
    `SELECT a.loan_id AS "loanId",a.sme_id AS "smeId",s.name,l.purpose,to_jsonb(a) AS account,
       CASE WHEN p.loan_id IS NOT NULL THEN json_build_object('dueOn',p.follow_up_on,
           'amountKobo',p.amount_kobo,'paidKobo',p.paid_kobo) END AS promise
     FROM pilot.servicing_accounts a JOIN pilot.smes s ON s.id=a.sme_id
     JOIN pilot.loans l ON l.sme_id=a.sme_id AND l.id=a.loan_id
     LEFT JOIN pilot.latest_promises p ON p.sme_id=a.sme_id AND p.loan_id=a.loan_id
     WHERE ($1::uuid IS NULL OR a.loan_id>$1) ORDER BY a.loan_id LIMIT 51`,
    [after],
  )
  const loans = rows.slice(0, 50).map(({ account, promise, ...loan }) => {
    const summary = servicingSummary(account)
    const needsFollowUp = followUpDue(account.as_of, summary, promise)
    return { ...loan, ...summary, needsFollowUp }
  })
  return { loans, next: rows.length > 50 ? loans.at(-1).loanId : null }
}

function paymentActions(last, canCheck) {
  if (last.action === 'reconcile' || last.action === 'decline_reversal') return ['request_reversal']
  if (canCheck && !last.mine) {
    if (last.action === 'record') return ['reconcile', 'reject']
    if (last.action === 'request_reversal') return ['reverse', 'decline_reversal']
  }
  return []
}

// Row policies expose only posted credits and confirmed reversals to owners.
// Build their statement from those entries alone, omitting lender-only annotations.
function statement(account, events, reviewer, canCheck, canFollowUp) {
  const entries = new Map()
  const followUps = []
  const allocations = allocationsFor(account, events)
  const accountBalances = balances(account)
  const actions = []
  if (reviewer && accountBalances.outstandingKobo > account.pending_kobo) actions.push('record')
  if (reviewer && canFollowUp && accountBalances.overdueKobo) actions.push('follow_up')
  for (const event of events) {
    const { paymentId, action, at, reason, kind, followUpOn } = event
    if (action === 'follow_up') {
      if (reviewer) followUps.push({ kind, note: reason, followUpOn, at })
      continue
    }
    if (!entries.has(paymentId)) entries.set(paymentId, [])
    entries.get(paymentId).push(event)
  }
  const payments = Array.from(entries.values())
    .reverse()
    .map(rows => {
      const first = rows[0]
      const last = rows.at(-1)
      return {
        id: first.paymentId,
        reference: first.reference,
        amountKobo: first.amountKobo,
        receivedOn: first.receivedOn,
        status: paymentStatus[last.action],
        recordedAt: first.at,
        reconciledAt: rows.find(e => e.action === 'reconcile')?.at ?? null,
        reversedAt: last.action === 'reverse' ? last.at : null,
        allocations: allocations.get(first.paymentId) ?? [],
        actions: reviewer ? paymentActions(last, canCheck) : [],
        history: reviewer ? rows.map(({ action, at, reason }) => ({ action, at, reason })) : [],
      }
    })
  return { ...accountBalances, payments, followUps: followUps.reverse(), actions }
}

function receipt(body) {
  const ref = label(body.reference, 60)
  requireThat(
    /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(ref),
    400,
    'Start the reference with a letter or number. Use only letters, numbers, dots, dashes, underscores or slashes.',
  )
  requireThat(
    Number.isSafeInteger(body.amountKobo) && body.amountKobo > 0,
    400,
    'Enter a positive amount.',
  )
  return { reference: ref.toUpperCase(), amount: body.amountKobo, received: date(body.receivedOn) }
}

const lineFields = ['reference', 'amountKobo', 'receivedOn']
const inputs = {
  record: lineFields,
  reconcile: ['paymentId', ...lineFields],
  reject: ['paymentId', 'reason'],
  request_reversal: ['paymentId', 'reason'],
  reverse: ['paymentId'],
  decline_reversal: ['paymentId', 'reason'],
  follow_up: ['kind', 'note', 'followUpOn'],
}

const eventFields = `action,payment_id AS "paymentId",actor_id=pilot.actor() AS mine,recorded_at AS at,
  reference,to_jsonb(amount_kobo) AS "amountKobo",to_char(received_on,'YYYY-MM-DD') AS "receivedOn",
  reason,kind,to_char(follow_up_on,'YYYY-MM-DD') AS "followUpOn"`

async function validate(db, { body, smeId, loanId }, account, canCheck) {
  const { version, action, confirmed } = body
  requireThat(typeof action === 'string' && Object.hasOwn(inputs, action))
  fields(body, ['version', 'action', 'confirmed', ...inputs[action]])
  requireThat(Number.isInteger(version) && version >= 0 && confirmed === true)
  requireThat(version === account.version, 409, stale)
  if (action === 'record') {
    const line = receipt(body)
    requireThat(
      line.received >= account.disbursed_on && line.received <= account.as_of,
      400,
      'Use a receipt date from disbursement through today in Lagos.',
    )
    requireThat(
      line.amount <= account.total_kobo - account.paid_kobo - account.pending_kobo,
      409,
      'The amount exceeds the outstanding balance after pending receipts.',
    )
    return line
  }
  if (action === 'follow_up') {
    requireThat(servicingSummary(account).overdueKobo > 0, 409, 'The loan has no arrears.')
    requireThat(['contacted', 'promise', 'escalated'].includes(body.kind))
    requireThat(
      date(body.followUpOn) >= account.as_of,
      400,
      'Choose today or a later follow-up date.',
    )
    return { reason: label(body.note, 500), kind: body.kind, followUpOn: body.followUpOn }
  }

  requireThat(
    typeof body.paymentId === 'string' &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.paymentId),
  )
  const {
    rows: [last],
  } = await db.query(
    `SELECT ${eventFields} FROM pilot.servicing_events WHERE sme_id=$1 AND loan_id=$2 AND payment_id=$3
     ORDER BY version DESC LIMIT 1`,
    [smeId, loanId, body.paymentId],
  )
  requireThat(last, 409, stale)
  if (action !== 'request_reversal') {
    permitted(canCheck)
    if (last.action === 'record' || last.action === 'request_reversal') permitted(!last.mine)
  }
  requireThat(last.action !== 'reverse', 409, 'This payment has already been reversed.')
  requireThat(paymentActions(last, canCheck).includes(action), 409, stale)
  if (action === 'reconcile') {
    const line = receipt(body)
    requireThat(
      line.amount === last.amountKobo &&
        line.reference === last.reference &&
        line.received === last.receivedOn,
      409,
      'The statement reference, amount or date differs. The payment is still pending.',
    )
    return line
  }
  return action === 'reverse' ? {} : { reason: label(body.reason, 500) }
}

export async function servicing(db, actor, request) {
  const { smeId, loanId, body } = request
  const reviewer = actor.role === 'reviewer'
  if (body) permitted(reviewer)
  // Use the same lock as approvals so a repayment and a credit decision see
  // a consistent reservation. One version covers payments and follow-ups.
  await lock(db, smeId, !body)
  const {
    rows: [file],
  } = await db.query(
    `SELECT to_jsonb(a) AS account, EXISTS(SELECT FROM pilot.reconciliation_grants
       WHERE account_id=pilot.actor() AND sme_id=$1) AS authorised,
       pilot.can_follow_up(l.sme_id,l.id) AS "canFollowUp"
       FROM pilot.loans l LEFT JOIN pilot.servicing_accounts a ON l.id=a.loan_id AND l.sme_id=a.sme_id
       WHERE l.sme_id=$1 AND l.id=$2`,
    [smeId, loanId],
  )
  const { account, authorised, canFollowUp } = found(file)
  requireThat(account, 409, 'Loan servicing starts after disbursement.')
  if (!body) {
    const { rows: events } = await db.query(
      `SELECT ${eventFields} FROM pilot.servicing_events WHERE sme_id=$1 AND loan_id=$2 ORDER BY version`,
      [smeId, loanId],
    )
    return statement(account, events, reviewer, authorised, canFollowUp)
  }
  if (body.action === 'follow_up') permitted(canFollowUp)
  const {
    reference = null,
    amount = null,
    received = null,
    kind = null,
    reason = null,
    followUpOn = null,
  } = await validate(db, request, account, authorised)
  try {
    const {
      rows: [result],
    } = await db.query(
      `INSERT INTO pilot.servicing_events
       (sme_id,loan_id,version,actor_id,action,confirmed,payment_id,reference,amount_kobo,
        received_on,kind,reason,follow_up_on)
       VALUES ($1,$2,$3,pilot.actor(),$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,version,action`,
      [
        smeId,
        loanId,
        body.version + 1,
        body.action,
        body.confirmed,
        body.paymentId ?? null,
        reference,
        amount,
        received,
        kind,
        reason,
        followUpOn,
      ],
    )
    return { ...result, loanVersion: account.loan_version }
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'active_references_pkey')
      throw new Problem(
        409,
        'This payment reference is already in use. Check the original receipt.',
      )
    if (['23514', '23505', '42501'].includes(error.code)) throw new Problem(409, stale)
    throw error
  }
}

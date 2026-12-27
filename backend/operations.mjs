import { caseSummary, dashboard, exact, financialReport } from './analytics.mjs'
import { balances } from './repayments.mjs'
import { lock } from './verification.mjs'
import { date, fields, found, label, permitted, Problem, requireThat } from './validation.mjs'

const today = "to_char(statement_timestamp() AT TIME ZONE 'Africa/Lagos','YYYY-MM-DD')"
const stale = 'The record changed. Refresh before continuing.'
const versionNumber = n => Number.isInteger(n) && n >= 0 && n < 2147483647
const positive = n => Number.isSafeInteger(n) && n > 0

// Keep contact notes, actor histories and assessment inputs out of the portfolio.
const caseFields = `s.id AS "smeId",s.name,l.id AS "loanId",l.purpose,to_jsonb(a) AS account,
   pilot.can_administer(s.id) AS "canAdmin",collector.id AS "assigneeId",collector.name AS "assigneeName",
   (SELECT kind FROM pilot.servicing_events e WHERE e.sme_id=a.sme_id AND e.loan_id=a.loan_id
     AND action='follow_up' ORDER BY version DESC LIMIT 1) AS kind,
   CASE WHEN p.loan_id IS NOT NULL THEN json_build_object('dueOn',p.follow_up_on,'amountKobo',p.amount_kobo,
     'paidKobo',p.paid_kobo) END AS promise`
const caseJoins = `LEFT JOIN pilot.servicing_accounts a ON a.sme_id=l.sme_id AND a.loan_id=l.id
   LEFT JOIN LATERAL pilot.collector(a.sme_id,a.loan_id) collector ON true
   LEFT JOIN pilot.latest_promises p ON p.sme_id=a.sme_id AND p.loan_id=a.loan_id`

// A single statement covers all assigned SMEs, including those with no loans.
// The leftmost row supplies a reporting date even before the first assignment.
async function overview(db, actor) {
  const { rows } = await db.query(
    `SELECT day."asOf",${caseFields},coalesce(c.paused,false) AS paused,to_jsonb(c.limit_kobo) AS "limitKobo",
       l.status='approved' AS approved,to_jsonb(l.principal_kobo) AS "principalKobo",
       CASE WHEN l.status='approved' THEN pilot.funding_status(s.id,l.id) ELSE l.status::text END AS stage,
       coalesce(f.recorded_at,e.recorded_at) AS since,o.expires_at AS "expiresAt",
       (SELECT json_object_agg(month,net) FROM (
           SELECT to_char(r.recorded_at AT TIME ZONE 'Africa/Lagos','YYYY-MM') AS month,
              sum(CASE WHEN action='reconcile' THEN amount_kobo ELSE -amount_kobo END) AS net
           FROM pilot.servicing_events r WHERE r.sme_id=a.sme_id AND r.loan_id=a.loan_id
              AND r.action IN ('reconcile','reverse')
              AND (r.recorded_at AT TIME ZONE 'Africa/Lagos') >= date_trunc('month',a.as_of::timestamp) - interval '5 months'
           GROUP BY 1
       ) activity) AS monthly,
       CASE WHEN a.review_count>0 THEN (
         SELECT min(last.recorded_at) FROM (
           SELECT DISTINCT ON (r.payment_id) r.action,r.recorded_at FROM pilot.servicing_events r
           WHERE r.sme_id=a.sme_id AND r.loan_id=a.loan_id AND r.payment_id IS NOT NULL
           ORDER BY r.payment_id,r.version DESC
         ) last WHERE action IN ('record','request_reversal')
       ) END AS "waitingSince"
     FROM (SELECT ${today} AS "asOf") day
     LEFT JOIN pilot.smes s ON pilot.member_of(s.id)
     LEFT JOIN LATERAL pilot.current_limits(s.id) c ON true
     LEFT JOIN pilot.loans l ON l.sme_id=s.id
     LEFT JOIN pilot.loan_events e ON e.sme_id=s.id AND e.loan_id=l.id AND e.version=l.version
     LEFT JOIN LATERAL (
       SELECT recorded_at FROM pilot.funding_events WHERE sme_id=s.id AND loan_id=l.id ORDER BY version DESC LIMIT 1
     ) f ON true
     LEFT JOIN pilot.offers o ON o.loan_id=l.id
     ${caseJoins}
     ORDER BY s.name,s.id,l.id`,
  )
  return dashboard(rows, actor.id)
}

async function reports(db, request) {
  const {
    rows: [clock],
  } = await db.query(`SELECT ${today} AS "asOf"`)
  const { asOf } = clock
  const from = request.from === null ? asOf.slice(0, 8) + '01' : date(request.from)
  const to = request.to === null ? asOf : date(request.to)
  requireThat(
    from <= to && to <= asOf,
    400,
    'Choose an ordered date range ending no later than today in Lagos.',
  )
  // Use the posting date, never the manually entered receipt date. Fetch only
  // period movements and a single opening total per loan in the same snapshot.
  const { rows } = await db.query(
    `SELECT s.name,to_jsonb(a) AS account,to_jsonb(flow.opening) AS "openingPaid",flow.movements
     FROM pilot.servicing_accounts a JOIN pilot.smes s ON s.id=a.sme_id
     CROSS JOIN LATERAL (
       SELECT coalesce(sum(CASE action WHEN 'reconcile' THEN amount WHEN 'reverse' THEN -amount END)
                FILTER (WHERE posted<$1::date),0) AS opening,
          coalesce(json_agg(json_build_object('at',stamp,'postedOn',posted,'action',action,
              'amountKobo',amount,'reference',reference) ORDER BY stamp,seq)
              FILTER (WHERE posted>=$1::date),'[]') AS movements
       FROM (
          SELECT f.recorded_at AS stamp,a.disbursed_on AS posted,'disbursed' AS action,a.principal_kobo AS amount,
               'SIM-'||f.payment_ref AS reference,0 AS seq
          FROM pilot.funding_events f WHERE f.sme_id=a.sme_id AND f.loan_id=a.loan_id AND f.status='disbursed'
          UNION ALL
          SELECT e.recorded_at,(e.recorded_at AT TIME ZONE 'Africa/Lagos')::date,e.action,e.amount_kobo,e.reference,e.version
          FROM pilot.servicing_events e WHERE e.sme_id=a.sme_id AND e.loan_id=a.loan_id
               AND e.action IN ('reconcile','reverse')
       ) postings WHERE posted<=$2::date
     ) flow
     WHERE a.disbursed_on<=$2::date AND ($3::uuid IS NULL OR a.sme_id=$3)
     ORDER BY s.name,s.id,a.loan_id`,
    [from, to, request.smeId],
  )
  const report = financialReport({ from, to, asOf }, rows)
  return request.smeId ? { ...report, smeId: request.smeId } : report
}

async function administration(db, { smeId, body }) {
  const {
    rows: [sme],
  } = await db.query(
    `SELECT name,${today} AS "asOf",pilot.can_administer(id) AS authorised FROM pilot.smes WHERE id=$1`,
    [smeId],
  )
  permitted(found(sme).authorised)
  if (body) {
    fields(body, ['version', 'paused', 'limitKobo', 'reason'])
    const { version, paused, limitKobo } = body
    requireThat(
      versionNumber(version) &&
        typeof paused === 'boolean' &&
        (limitKobo === null || positive(limitKobo)),
    )
    const { rows } = await db.query(
      `INSERT INTO pilot.pilot_controls(sme_id,actor_id,version,paused,limit_kobo,reason)
       VALUES ($1,pilot.actor(),$2,$3,$4,$5) RETURNING version`,
      [smeId, version + 1, paused, limitKobo, label(body.reason, 500)],
    )
    return rows[0]
  }
  const { rows: history } = await db.query(
    `SELECT version,recorded_at AS at,actor_id AS "actorId",actor_name AS "actorName",reason,
       paused,to_jsonb(limit_kobo) AS "limitKobo"
     FROM pilot.pilot_controls WHERE sme_id=$1 ORDER BY version DESC`,
    [smeId],
  )
  const {
    rows: [position],
  } = await db.query('SELECT pilot.committed_principal($1) AS amount', [smeId])
  const { version, paused, limitKobo } = history[0] ?? {
    version: 0,
    paused: false,
    limitKobo: null,
  }
  return {
    smeId,
    name: sme.name,
    asOf: sme.asOf,
    version,
    paused,
    limitKobo,
    committedKobo: exact(Number(position.amount)),
    history,
  }
}

function available(item, canAdmin) {
  const actions = []
  if (item.overdueKobo) {
    if (!item.assigneeId) actions.push('claim')
    if (item.mine) {
      actions.push('contacted')
      if (item.promise?.status !== 'open') actions.push('promise')
      actions.push('escalated')
    }
  }
  if (item.assigneeId && (item.mine || canAdmin)) actions.push('release')
  return actions
}

async function appendCase(db, item, body) {
  const { version, servicingVersion, action, followUpOn, amountKobo } = body
  const contact = ['contacted', 'escalated', 'promise'].includes(action)
  requireThat(
    (contact || ['claim', 'release'].includes(action)) &&
      versionNumber(version) &&
      versionNumber(servicingVersion),
  )
  fields(body, [
    'version',
    'servicingVersion',
    'action',
    'note',
    ...(contact ? ['followUpOn'] : []),
    ...(action === 'promise' ? ['amountKobo'] : []),
  ])
  requireThat(version === item.version && servicingVersion === item.servicingVersion, 409, stale)
  if (contact) {
    permitted(item.mine)
    requireThat(date(followUpOn) >= item.asOf, 400, 'Choose today or a later follow-up date.')
  }
  if (action === 'release' && item.assigneeId) permitted(item.actions.includes('release'))
  if (action === 'promise') {
    requireThat(positive(amountKobo), 400, 'Enter a positive promised amount.')
    requireThat(
      amountKobo <= item.outstandingKobo,
      409,
      'The promise exceeds the outstanding balance.',
    )
    requireThat(item.promise?.status !== 'open', 409, 'A promise is still open for this loan.')
  }
  requireThat(item.actions.includes(action), 409, 'This collection action is no longer available.')
  const { rows } = await db.query(
    `INSERT INTO pilot.collection_events(sme_id,loan_id,version,servicing_version,actor_id,action,note,follow_up_on,amount_kobo)
     VALUES ($1,$2,$3,$4,pilot.actor(),$5,$6,$7,$8) RETURNING version`,
    [
      item.smeId,
      item.loanId,
      version + 1,
      servicingVersion,
      action,
      label(body.note, 500),
      followUpOn ?? null,
      amountKobo ?? null,
    ],
  )
  return rows[0]
}

async function collections(db, actor, { smeId, loanId, body }) {
  const ids = [smeId, loanId]
  const {
    rows: [file],
  } = await db.query(
    `SELECT ${caseFields},coalesce((SELECT max(version) FROM pilot.collection_events
       WHERE sme_id=s.id AND loan_id=l.id),0) AS version
     FROM pilot.smes s JOIN pilot.loans l ON l.sme_id=s.id ${caseJoins}
     WHERE s.id=$1 AND l.id=$2`,
    ids,
  )
  requireThat(found(file).account, 409, 'Collections start after disbursement.')
  const balance = balances(file.account)
  const item = caseSummary(file, balance, actor.id)
  const page = {
    ...item,
    asOf: balance.asOf,
    version: file.version,
    servicingVersion: balance.version,
    actions: available(item, file.canAdmin),
  }
  if (body) return appendCase(db, page, body)

  // Include earlier servicing notes exactly once. A structured contact also
  // appends the next servicing version so both screens see the same follow-up.
  const { rows: history } = await db.query(
    `SELECT action,recorded_at AS at,actor_id AS "actorId",actor_name AS "actorName",note,
        to_char(follow_up_on,'YYYY-MM-DD') AS "followUpOn",to_jsonb(amount_kobo) AS "amountKobo"
     FROM pilot.collection_events WHERE sme_id=$1 AND loan_id=$2
     UNION ALL
     SELECT kind,recorded_at,actor_id,'Reviewer',reason,
        to_char(follow_up_on,'YYYY-MM-DD'),NULL
     FROM pilot.servicing_events e WHERE sme_id=$1 AND loan_id=$2 AND action='follow_up'
       AND NOT EXISTS (SELECT FROM pilot.collection_events c WHERE c.sme_id=e.sme_id AND c.loan_id=e.loan_id
            AND c.follow_up_on IS NOT NULL AND c.servicing_version=e.version-1)
     ORDER BY at DESC`,
    ids,
  )
  return { ...page, history }
}

export async function operations(db, actor, request) {
  permitted(actor.role === 'reviewer')
  if (request.operation === 'operations') return overview(db, actor)
  if (request.operation === 'reports') return reports(db, request)
  await lock(db, request.smeId, !request.body)
  try {
    if (request.operation === 'administration') return await administration(db, request)
    return await collections(db, actor, request)
  } catch (error) {
    if (error.code === '42501') throw new Problem(403, 'Access denied.')
    if (['23505', '23514'].includes(error.code))
      throw new Problem(409, 'No change or the record is stale. Refresh before continuing.')
    throw error
  }
}

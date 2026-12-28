import { allocate } from '../engine.mjs'

// PostgreSQL supplies both dates as Lagos calendar days. Date-only arithmetic
// keeps the result independent of the host or browser's timezone.
const day = 86400000

export function scheduleFor(account, paid = account.paid_kobo) {
  const { instalments, total_kobo, principal_kobo, disbursed_on, as_of } = account
  const charge = total_kobo - principal_kobo
  const firstCharge = Math.round(charge / 3)
  return instalments.map((amountKobo, index) => {
    const no = index + 1
    const chargeKobo = no === 3 ? charge - 2 * firstCharge : firstCharge
    const paidKobo = Math.min(amountKobo, paid)
    paid -= paidKobo
    const outstandingKobo = amountKobo - paidKobo
    const due = Date.parse(disbursed_on) + no * 30 * day
    const days = (Date.parse(as_of) - due) / day
    const status = !outstandingKobo
      ? 'paid'
      : days > 0
        ? 'overdue'
        : days === 0
          ? 'due_today'
          : 'current'
    return {
      no,
      dueDate: new Date(due).toISOString().slice(0, 10),
      amountKobo,
      chargeKobo,
      principalKobo: amountKobo - chargeKobo,
      paidKobo,
      outstandingKobo,
      daysPastDue: outstandingKobo ? Math.max(0, days) : 0,
      status,
    }
  })
}

export function servicingSummary(account, schedule = scheduleFor(account)) {
  const next = schedule.find(item => item.outstandingKobo)
  // The oldest unpaid date can be in the past. The next 30 Lagos days
  // contain at most one further instalment under the fixed 30/60/90 terms.
  const future = schedule.find(item => item.outstandingKobo && item.dueDate > account.as_of)
  let upcoming = null
  if (future) {
    const daysAhead = (Date.parse(future.dueDate) - Date.parse(account.as_of)) / day
    if (daysAhead <= 30)
      upcoming = { dueDate: future.dueDate, amountKobo: future.outstandingKobo, daysAhead }
  }
  const overdueKobo = schedule.reduce(
    (sum, item) => sum + (item.daysPastDue ? item.outstandingKobo : 0),
    0,
  )
  return {
    status: next?.status ?? 'repaid',
    asOf: account.as_of,
    upcoming,
    outstandingKobo: account.total_kobo - account.paid_kobo,
    paidKobo: account.paid_kobo,
    overdueKobo,
    dueKobo: schedule.reduce(
      (sum, i) => sum + (i.dueDate <= account.as_of ? i.outstandingKobo : 0),
      0,
    ),
    daysPastDue: next?.daysPastDue ?? 0,
    nextDueDate: next?.dueDate ?? null,
    nextDueKobo: next?.outstandingKobo ?? 0,
    pendingCount: account.pending_count,
    pendingKobo: account.pending_kobo,
    reviewCount: account.review_count,
    followUpOn: overdueKobo && account.noted_on > next.dueDate ? account.follow_up_on : null,
  }
}

export function balances(account) {
  const schedule = scheduleFor(account)
  const summary = servicingSummary(account, schedule)
  const chargeOutstandingKobo = schedule.reduce(
    (sum, i) => sum + Math.max(0, i.chargeKobo - i.paidKobo),
    0,
  )
  return {
    ...summary,
    version: account.version,
    disbursedOn: account.disbursed_on,
    principalKobo: account.principal_kobo,
    chargeKobo: account.total_kobo - account.principal_kobo,
    totalKobo: account.total_kobo,
    chargeOutstandingKobo,
    principalOutstandingKobo: summary.outstandingKobo - chargeOutstandingKobo,
    schedule,
  }
}

// Allocate in confirmation order. Omitting reversed payments re-applies later
// receipts to the correct instalments without changing any historical entries.
export function allocationsFor(account, events) {
  const reversed = new Set(events.filter(e => e.action === 'reverse').map(e => e.paymentId))
  const allocations = new Map()
  let paid = 0
  for (const e of events) {
    if (e.action !== 'reconcile' || reversed.has(e.paymentId)) continue
    const plan = scheduleFor(account, paid).map(i => {
      const openInterest = Math.max(0, i.chargeKobo - i.paidKobo)
      return {
        no: i.no,
        day: 30 * i.no,
        open: i.outstandingKobo,
        openInterest,
        openPrincipal: i.outstandingKobo - openInterest,
      }
    })
    const { rows } = allocate(plan, e.amountKobo)
    allocations.set(
      e.paymentId,
      rows.map(({ no, principal, interest }) => ({
        no,
        principalKobo: principal,
        chargeKobo: interest,
      })),
    )
    paid += e.amountKobo
  }
  if (paid !== account.paid_kobo) throw Error('Servicing totals differ from the repayment history.')
  return allocations
}

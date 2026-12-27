import { balances } from './repayments.mjs'
import { requireThat } from './validation.mjs'

// Individual agreements fit in integer kobo. Do not silently round a portfolio
// that exceeds the JSON client's exact integer range.
export function exact(value) {
  requireThat(Number.isSafeInteger(value), 422, 'The portfolio total exceeds the supported range.')
  return value
}

function accumulate(target, amounts) {
  for (const key of Object.keys(amounts)) target[key] = exact(target[key] + amounts[key])
}

function zeroFlows() {
  return {
    openingPrincipalKobo: 0,
    openingChargeKobo: 0,
    disbursedKobo: 0,
    newChargeKobo: 0,
    receiptsKobo: 0,
    reversalsKobo: 0,
    netKobo: 0,
    principalPaidKobo: 0,
    chargePaidKobo: 0,
    closingPrincipalKobo: 0,
    closingChargeKobo: 0,
  }
}

// Reversing a prior receipt can reallocate later payments across instalments.
// Compare the waterfall at both cutoffs, preserving the original closed period.
export function financialReport(period, rows) {
  const totals = zeroFlows()
  const loans = []
  const entries = []
  for (const { account, name, openingPaid, movements } of rows) {
    const ids = { name, smeId: account.sme_id, loanId: account.loan_id }
    const flow = zeroFlows()
    if (account.disbursed_on < period.from) {
      const opening = balances({ ...account, paid_kobo: openingPaid })
      flow.openingPrincipalKobo = opening.principalOutstandingKobo
      flow.openingChargeKobo = opening.chargeOutstandingKobo
    } else {
      flow.disbursedKobo = account.principal_kobo
      flow.newChargeKobo = account.total_kobo - account.principal_kobo
    }
    for (const entry of movements) {
      entries.push({ ...ids, ...entry, at: new Date(entry.at).toISOString() })
      if (entry.action === 'reconcile')
        flow.receiptsKobo = exact(flow.receiptsKobo + entry.amountKobo)
      if (entry.action === 'reverse')
        flow.reversalsKobo = exact(flow.reversalsKobo + entry.amountKobo)
    }
    flow.netKobo = flow.receiptsKobo - flow.reversalsKobo
    const paid = exact(openingPaid + flow.netKobo)
    if (paid < 0 || paid > account.total_kobo) throw Error('Posted receipts are out of balance.')
    const closing = balances({ ...account, paid_kobo: paid })
    flow.closingPrincipalKobo = closing.principalOutstandingKobo
    flow.closingChargeKobo = closing.chargeOutstandingKobo
    flow.principalPaidKobo =
      flow.openingPrincipalKobo + flow.disbursedKobo - flow.closingPrincipalKobo
    flow.chargePaidKobo = flow.openingChargeKobo + flow.newChargeKobo - flow.closingChargeKobo
    if (flow.principalPaidKobo + flow.chargePaidKobo !== flow.netKobo)
      throw Error('Allocation mismatch.')
    accumulate(totals, flow)
    loans.push({ ...ids, ...flow })
  }
  entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  return { ...period, totals, loans, entries }
}

// A later contact cannot postpone an unpaid promise. Use the same priority
// for the portfolio filter, operations queue and individual case.
export function followUpDue(asOf, { overdueKobo, followUpOn }, promise) {
  if (!overdueKobo) return false
  if (!followUpOn || followUpOn <= asOf) return true
  return !!promise && promise.dueOn <= asOf && promise.paidKobo < promise.amountKobo
}

export function caseSummary(file, balance, actorId) {
  const { smeId, name, loanId, purpose, assigneeId, assigneeName, kind } = file
  const { asOf, overdueKobo, daysPastDue, outstandingKobo, followUpOn } = balance
  let promise = null
  if (file.promise) {
    const { amountKobo, dueOn, paidKobo } = file.promise
    const status = paidKobo >= amountKobo ? 'kept' : dueOn < asOf ? 'broken' : 'open'
    promise = { amountKobo, dueOn, paidKobo, status }
  }
  const needsFollowUp = followUpDue(asOf, balance, promise)
  return {
    smeId,
    name,
    loanId,
    purpose,
    overdueKobo,
    outstandingKobo,
    daysPastDue,
    followUpOn,
    needsFollowUp,
    assigneeId,
    assigneeName,
    mine: assigneeId === actorId,
    kind,
    promise,
  }
}

function addBalance(totals, business, ageing, balance) {
  const {
    principalKobo,
    principalOutstandingKobo,
    chargeOutstandingKobo,
    outstandingKobo,
    paidKobo,
    pendingKobo,
    reviewCount,
    daysPastDue,
    overdueKobo,
  } = balance
  totals.disbursedCount++
  accumulate(totals, {
    disbursedKobo: principalKobo,
    principalOutstandingKobo,
    chargeOutstandingKobo,
    outstandingKobo,
    paidKobo,
    pendingKobo,
    reviewCount,
    overdueKobo,
  })
  if (!outstandingKobo) {
    totals.repaidCount++
    return
  }
  business.activeCount++
  totals.activeCount++
  if (overdueKobo) totals.overdueCount++
  if (daysPastDue > 30) totals.par30Kobo += principalOutstandingKobo
  accumulate(business, {
    committedKobo: principalOutstandingKobo,
    principalOutstandingKobo,
    overdueKobo,
  })
  const bucket = ageing[Math.min(4, Math.ceil(daysPastDue / 30))]
  bucket.count++
  accumulate(bucket, { principalOutstandingKobo, outstandingKobo, overdueKobo })
}

function par30({ principalOutstandingKobo, par30Kobo }) {
  const denominator = BigInt(principalOutstandingKobo)
  return denominator ? Number((BigInt(par30Kobo) * 10000n + denominator / 2n) / denominator) : null
}

function reportingMonths(asOf) {
  const [year, month] = asOf.split('-').map(Number)
  return Array.from({ length: 6 }, (_, i) => ({
    asOf: i ? new Date(Date.UTC(year, month - i, 0)).toISOString().slice(0, 10) : asOf,
    disbursedKobo: 0,
    netKobo: 0,
    principalOutstandingKobo: 0,
    overdueKobo: 0,
    par30Kobo: 0,
  }))
}

// Work backwards from today's balance. Undoing each month's signed cash flow
// restores the prior month end, including loans since repaid or reversed.
function addMonths(months, { account, monthly }) {
  let paid = account.paid_kobo
  for (const row of months) {
    if (row.asOf < account.disbursed_on) break
    const month = row.asOf.slice(0, 7)
    const netKobo = monthly?.[month] ?? 0
    const { principalOutstandingKobo, overdueKobo, daysPastDue } = balances({
      ...account,
      paid_kobo: paid,
      as_of: row.asOf,
    })
    accumulate(row, {
      disbursedKobo: account.disbursed_on.startsWith(month) ? account.principal_kobo : 0,
      netKobo,
      principalOutstandingKobo,
      overdueKobo,
      par30Kobo: daysPastDue > 30 ? principalOutstandingKobo : 0,
    })
    paid -= netKobo
  }
}

export function dashboard(rows, actorId) {
  const asOf = rows[0].asOf
  const months = reportingMonths(asOf)
  const companies = new Map()
  const work = []
  const cases = []
  const totals = {
    smeCount: 0,
    applicationCount: 0,
    approvedCount: 0,
    disbursedCount: 0,
    activeCount: 0,
    repaidCount: 0,
    overdueCount: 0,
    disbursedKobo: 0,
    outstandingKobo: 0,
    principalOutstandingKobo: 0,
    chargeOutstandingKobo: 0,
    paidKobo: 0,
    overdueKobo: 0,
    pendingKobo: 0,
    reviewCount: 0,
    par30Kobo: 0,
    par30Bps: null,
  }
  const ageing = ['current', '1-30', '31-60', '61-90', '91+'].map(band => ({
    band,
    count: 0,
    principalOutstandingKobo: 0,
    outstandingKobo: 0,
    overdueKobo: 0,
  }))
  for (const file of rows) {
    const {
      smeId,
      name,
      canAdmin,
      paused,
      limitKobo,
      loanId,
      purpose,
      principalKobo,
      stage,
      since,
      expiresAt,
      account,
    } = file
    if (!smeId) continue
    if (!companies.has(smeId))
      companies.set(smeId, {
        smeId,
        name,
        canAdmin,
        paused,
        limitKobo,
        committedKobo: 0,
        activeCount: 0,
        principalOutstandingKobo: 0,
        overdueKobo: 0,
      })
    if (!loanId) continue
    const business = companies.get(smeId)
    totals.applicationCount++
    if (file.approved) totals.approvedCount++
    if (['declined', 'withdrawn', 'cancelled', 'rejected', 'expired'].includes(stage)) continue
    const task = {
      smeId,
      name,
      loanId,
      purpose,
      principalKobo,
      since,
      stage,
      expiresAt,
      reviewCount: 0,
    }
    if (!account) {
      if (file.approved) accumulate(business, { committedKobo: principalKobo })
      work.push(task)
      continue
    }
    const balance = balances(account)
    addMonths(months, file)
    addBalance(totals, business, ageing, balance)
    if (balance.reviewCount)
      work.push({
        ...task,
        stage: 'reconciliation',
        reviewCount: balance.reviewCount,
        since: file.waitingSince,
        expiresAt: null,
      })
    if (balance.overdueKobo) cases.push(caseSummary(file, balance, actorId))
  }
  totals.smeCount = companies.size
  totals.par30Bps = par30(totals)
  const trend = months.reverse().map(row => ({ ...row, par30Bps: par30(row) }))
  work.sort((a, b) => a.since.getTime() - b.since.getTime())
  cases.sort(
    (a, b) =>
      Number(b.needsFollowUp) - Number(a.needsFollowUp) ||
      b.daysPastDue - a.daysPastDue ||
      b.overdueKobo - a.overdueKobo,
  )
  return { asOf, totals, ageing, trend, businesses: [...companies.values()], work, cases }
}

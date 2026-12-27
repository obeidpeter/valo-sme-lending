import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dashboard, financialReport, followUpDue } from './analytics.mjs'

const asOf = '2028-03-12'
function loan(id, days, paid = 0, monthly = {}) {
  const disbursed = new Date(Date.parse(asOf) - days * 86400000).toISOString().slice(0, 10)
  return {
    asOf,
    name: 'Sample',
    smeId: 'shop',
    loanId: id,
    principalKobo: 3000,
    stage: 'disbursed',
    approved: true,
    monthly,
    assigneeId: null,
    kind: null,
    account: {
      sme_id: 'shop',
      loan_id: id,
      principal_kobo: 3000,
      total_kobo: 3300,
      instalments: [1100, 1100, 1100],
      as_of: asOf,
      disbursed_on: disbursed,
      paid_kobo: paid,
      pending_kobo: 0,
      review_count: 0,
    },
  }
}

test('ageing, PAR30 and SME exposure use active principal and the oldest unpaid instalment', () => {
  const files = [30, 31, 60, 61, 90, 91, 120, 121].map(days => loan(String(days), days))
  files.push(loan('settled', 180, 3300), loan('partial', 90, 1100))
  const { ageing, totals, businesses, cases } = dashboard(files, 'reviewer')
  assert.deepEqual(
    ageing.map(b => b.count),
    [1, 3, 2, 2, 1],
  )
  assert.equal(totals.principalOutstandingKobo, 26000)
  assert.equal(totals.par30Kobo, 15000)
  assert.equal(totals.par30Bps, 5769)
  assert.equal(totals.repaidCount, 1)
  assert.equal(cases.length, 8)
  assert.equal(cases[0].daysPastDue, 91)
  assert.equal(businesses[0].committedKobo, 26000)
  for (const metric of ['principalOutstandingKobo', 'outstandingKobo', 'overdueKobo'])
    assert.equal(
      ageing.reduce((sum, row) => sum + row[metric], 0),
      totals[metric],
    )
})

test('six Lagos cutoffs cross the year and leap day and undo later reversals', () => {
  const file = loan('one', 85, 0, { '2028-02': 3300, '2028-03': -3300 })
  const { trend } = dashboard([file], 'reviewer')
  assert.deepEqual(
    trend.map(row => row.asOf),
    ['2027-10-31', '2027-11-30', '2027-12-31', '2028-01-31', '2028-02-29', asOf],
  )
  assert.deepEqual(
    trend.map(row => row.netKobo),
    [0, 0, 0, 0, 3300, -3300],
  )
  assert.deepEqual(
    trend.map(row => row.disbursedKobo),
    [0, 0, 3000, 0, 0, 0],
  )
  assert.deepEqual(
    trend.map(row => row.principalOutstandingKobo),
    [0, 0, 3000, 3000, 0, 3000],
  )
  assert.deepEqual(
    trend.map(row => row.overdueKobo),
    [0, 0, 0, 1100, 0, 2200],
  )
  assert.deepEqual(
    trend.map(row => row.par30Bps),
    [null, null, 0, 0, null, 10000],
  )
})

test('same-second tasks preserve chronological order and terminal offers release the reservation', () => {
  const rows = [
    'submitted',
    'approved',
    'withdrawn',
    'expired',
    'cancelled',
    'rejected',
    'declined',
    'prepared',
  ].map((stage, i) => ({
    asOf,
    smeId: 's',
    loanId: String(i),
    stage,
    principalKobo: 100,
    approved: ![0, 2, 6].includes(i),
    since: new Date(200 - i),
  }))
  const page = dashboard(rows, 'r')
  assert.deepEqual(
    page.work.map(task => task.stage),
    ['prepared', 'approved', 'submitted'],
  )
  assert.equal(page.businesses[0].committedKobo, 200)
  assert.equal(page.totals.outstandingKobo, 0)
  assert.equal(page.totals.par30Bps, null)
})

test('a reversal removes the marginal allocation after subsequent credits are reapplied', () => {
  const { account } = loan('one', 75)
  // Opening paid = 1,100 + 50. Reversing the first receipt leaves only 50 against the first charge.
  const period = { from: asOf, to: asOf, asOf }
  const rows = [
    {
      account,
      name: 'Sample',
      openingPaid: 1150,
      movements: [{ action: 'reverse', amountKobo: 1100, at: '2028-03-12T00:00:00+01:00' }],
    },
  ]
  const { totals, entries } = financialReport(period, rows)
  assert.equal(entries[0].at, '2028-03-11T23:00:00.000Z')
  assert.equal(totals.closingPrincipalKobo, 3000)
  assert.equal(totals.closingChargeKobo, 250)
  assert.equal(totals.principalPaidKobo, -1000)
  assert.equal(totals.chargePaidKobo, -100)
  assert.equal(totals.netKobo, -1100)
})

test('oversized portfolio totals fail explicitly instead of losing kobo', () => {
  const file = {
    asOf,
    smeId: 's',
    loanId: 'l',
    principalKobo: Number.MAX_SAFE_INTEGER,
    approved: true,
    stage: 'approved',
  }
  assert.throws(() => dashboard([file, { ...file, loanId: 'm' }], 'r'), { status: 422 })
})

test('an unpaid promise stays due even if the next contact moves', () => {
  const loan = { overdueKobo: 100, followUpOn: '2026-12-29' }
  const asOf = '2026-12-27'
  const promise = { amountKobo: 80, paidKobo: 79, dueOn: asOf }
  assert.equal(followUpDue(asOf, loan, null), false)
  assert.equal(followUpDue(asOf, loan, promise), true)
  assert.equal(followUpDue(asOf, loan, { ...promise, dueOn: '2026-12-26' }), true)
  assert.equal(followUpDue(asOf, loan, { ...promise, dueOn: '2026-12-28' }), false)
  assert.equal(followUpDue(asOf, loan, { ...promise, paidKobo: 80 }), false)
  assert.equal(followUpDue(asOf, { ...loan, overdueKobo: 0 }, promise), false)
  assert.equal(followUpDue(asOf, { ...loan, followUpOn: null }, null), true)
})

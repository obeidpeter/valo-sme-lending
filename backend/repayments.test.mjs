import assert from 'node:assert/strict'
import { test } from 'node:test'
import { terms } from '../engine.mjs'
import { repaymentTerms } from '../pilot-terms.mjs'
import { allocationsFor, balances, scheduleFor, servicingSummary } from './repayments.mjs'

const account = {
  principal_kobo: 25000050,
  total_kobo: 27250055,
  instalments: [9083352, 9083352, 9083351],
  paid_kobo: 0,
  disbursed_on: '2028-01-30',
  as_of: '2028-02-29',
  version: 0,
  pending_count: 0,
  pending_kobo: 0,
  review_count: 0,
}

const payment = (paymentId, amountKobo) => ({ paymentId, amountKobo, action: 'reconcile' })

test('a due date counts towards the amount due and enters arrears only the next Lagos day', () => {
  const first = balances(account)
  assert.equal(first.status, 'due_today')
  assert.equal(first.nextDueDate, '2028-02-29')
  assert.equal(first.daysPastDue, 0)
  assert.equal(first.dueKobo, 9083352)
  assert.equal(first.overdueKobo, 0)
  const mixed = { ...account, as_of: '2028-03-30', paid_kobo: 9083351 }
  const late = balances(mixed)
  assert.equal(servicingSummary(mixed).dueKobo, late.dueKobo)
  assert.equal(servicingSummary(mixed).nextDueKobo, 1)
  assert.equal(late.daysPastDue, 30)
  assert.equal(late.dueKobo, 9083353)
  assert.equal(late.overdueKobo, 1)
  assert.deepEqual(
    late.schedule.map(i => i.status),
    ['overdue', 'due_today', 'current'],
  )
  const full = balances({ ...account, as_of: '2029-01-01', paid_kobo: account.total_kobo })
  assert.equal(full.status, 'repaid')
  assert.equal(full.dueKobo, 0)
  assert.equal(full.nextDueDate, null)
})

test('next 30 days exclude arrears and today, but include a later unpaid instalment', () => {
  const read = (as_of, paid_kobo = 0) => servicingSummary({ ...account, as_of, paid_kobo })
  assert.deepEqual(read('2028-02-29').upcoming, {
    dueDate: '2028-03-30',
    amountKobo: 9083352,
    daysAhead: 30,
  })
  assert.equal(read('2028-02-28', 9083352).upcoming, null)
  const late = read('2028-03-23', 500)
  assert.equal(late.overdueKobo, 9082852)
  assert.equal(late.upcoming.daysAhead, 7)
  assert.equal(late.upcoming.amountKobo, 9083352)
  assert.equal(read('2028-03-24', 9083353).upcoming.amountKobo, 9083351)
  const last = read('2028-03-30')
  assert.equal(last.dueKobo - last.overdueKobo, 9083352)
  assert.equal(last.upcoming.amountKobo, 9083351)
  assert.equal(read('2028-04-29').upcoming, null)
  assert.equal(read('2028-02-28', account.total_kobo).upcoming, null)
})

test('new servicing follows the original Valo instalment and flat-charge split', () => {
  for (const principal of [10000000, 10000100, 200000000, 999999900]) {
    for (const rate of [100, 301, 900, 1200]) {
      const quote = terms(principal, rate)
      const schedule = scheduleFor({
        ...account,
        principal_kobo: principal,
        total_kobo: quote.total,
        instalments: quote.instalments.map(i => i.amount),
      })
      assert.deepEqual(
        schedule.map(i => i.chargeKobo),
        quote.instalments.map(i => i.interest),
      )
      assert.equal(
        schedule.reduce((n, i) => n + i.principalKobo, 0),
        principal,
      )
    }
  }
})

test('one kobo, a partial charge, a split across two instalments and an early payoff all balance', () => {
  const events = [
    payment('one', 1),
    payment('two', 750000),
    payment('three', 9000000),
    payment('four', account.total_kobo - 9750001),
  ]
  let paid_kobo = 0
  for (const [i, event] of events.entries()) {
    paid_kobo += event.amountKobo
    const current = { ...account, paid_kobo }
    const rows = [...allocationsFor(current, events.slice(0, i + 1)).values()].flat()
    const totals = balances(current)
    assert.equal(
      rows.reduce((sum, r) => sum + r.chargeKobo, 0) + totals.chargeOutstandingKobo,
      totals.chargeKobo,
    )
    assert.equal(
      rows.reduce((sum, r) => sum + r.principalKobo, 0) + totals.principalOutstandingKobo,
      totals.principalKobo,
    )
    assert.equal(
      totals.principalOutstandingKobo + totals.chargeOutstandingKobo,
      account.total_kobo - paid_kobo,
    )
  }
})

test('every supported charge balances across kobo boundaries, partial payment and payoff', () => {
  const tiny = [1, 2, 3, 4, 5, 10, 25]
  const boundaries = [49, 50, 51, 100, 149, 150, 151, 249, 250, 251]
  const orders = [17823, 123450, 25000050, 200000000]
  const limits = [8000000000000049, Number.MAX_SAFE_INTEGER]
  for (const principal of [...tiny, ...boundaries, ...orders, ...limits]) {
    for (let rate = 100; rate <= 1200; rate++) {
      const quote = repaymentTerms(principal, rate)
      const product = BigInt(principal) * BigInt(rate)
      const remainder = product % 10000n
      const rounding = remainder >= 5000n ? 1n : 0n
      const charge = product / 10000n + rounding
      const total = Number(BigInt(principal) + charge)
      if (!Number.isSafeInteger(total)) {
        assert.equal(quote, null)
        continue
      }
      assert.equal(quote.chargeKobo, Number(charge))
      assert.equal(quote.totalKobo, total)
      const instalments = quote.instalmentsKobo
      assert.equal(
        instalments.reduce((a, b) => a + b, 0),
        total,
      )
      const spread = Math.max(...instalments) - Math.min(...instalments)
      assert.ok(spread <= 1)
      for (const paid_kobo of [0, Math.floor(total / 2), total]) {
        const result = balances({
          ...account,
          principal_kobo: principal,
          total_kobo: total,
          instalments,
          paid_kobo,
        })
        const left = result.principalOutstandingKobo
        const due = result.chargeOutstandingKobo
        assert.ok(left >= 0 && due >= 0)
        assert.equal(left + due, total - paid_kobo)
      }
    }
  }
})

test('reversals restore the correct principal and reallocate later receipts in posting order', () => {
  const history = [
    payment('old', 9083352),
    payment('later', 500000),
    payment('last', 300000),
    { action: 'reverse', paymentId: 'old' },
  ]
  const result = allocationsFor({ ...account, paid_kobo: 800000 }, history)
  assert.ok(!result.has('old'))
  assert.deepEqual(result.get('later'), [{ no: 1, chargeKobo: 500000, principalKobo: 0 }])
  assert.deepEqual(result.get('last'), [{ no: 1, chargeKobo: 250002, principalKobo: 49998 }])
  assert.throws(() => allocationsFor(account, history), /totals differ/)
})

test('follow-up dates do not carry into a later missed instalment after arrears clear', () => {
  const late = {
    ...account,
    as_of: '2028-03-01',
    noted_on: '2028-03-01',
    follow_up_on: '2028-03-05',
  }
  assert.equal(balances(late).followUpOn, late.follow_up_on)
  assert.equal(balances({ ...late, paid_kobo: 9083352 }).followUpOn, null)
  const later = balances({ ...late, paid_kobo: 9083352, as_of: '2028-04-02' })
  assert.equal(later.daysPastDue, 3)
  assert.equal(later.followUpOn, null)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sample, terms } from '../engine.mjs'
import { calculate } from './affordability.mjs'
import { Problem } from './validation.mjs'

const months = () => Array.from({ length: 6 }, () => [100, 0, 0, 0])
const run = (changes = {}) =>
  calculate({ principalKobo: 10000, rateBps: 100, rows: months(), committedKobo: 0, ...changes })

test('the pilot reproduces the Valo stock order reference figures', () => {
  const rows = sample.map(([gross, a, b, c, d, expenses, debt]) => [
    gross,
    a + b + c + d,
    expenses,
    debt,
  ])
  const principalKobo = 200000000
  const result = run({ rows, principalKobo, rateBps: 900 })
  assert.equal(result.totalKobo, 218000000)
  assert.equal(result.chargeKobo, 18000000)
  assert.deepEqual(
    result.instalmentsKobo,
    terms(principalKobo, 900).instalments.map(i => i.amount),
  )
  assert.deepEqual(
    result.salesKobo,
    [480000000, 510000000, 500000000, 530000000, 520000000, 560000000],
  )
  assert.equal(result.medianSalesKobo, 515000000)
  assert.equal(result.medianExpensesKobo, 300000000)
  assert.equal(result.peakDebtKobo, 20000000)
  assert.deepEqual(result.scenarios, [
    { shock: 0, availableKobo: 195000000, ceilingKobo: 130000000, gapKobo: 57333333 },
    { shock: 10, availableKobo: 143500000, ceilingKobo: 95666666, gapKobo: 22999999 },
    { shock: 20, availableKobo: 92000000, ceilingKobo: 61333333, gapKobo: -11333334 },
  ])
  assert.equal(result.eligible, true)
  assert.equal(result.risk, 'watch')
  assert.match(result.flags.join(' '), /20%/)
})

test('peak payment includes a larger final instalment, even one kobo over the ceiling', () => {
  const atLimit = run({ principalKobo: 17822 })
  assert.equal(atLimit.eligible, true)
  assert.equal(atLimit.scenarios[1].gapKobo, 0)
  const over = run({ principalKobo: 17823 })
  assert.deepEqual(over.instalmentsKobo, [6000, 6000, 6001])
  assert.equal(over.peakKobo, 6001)
  assert.equal(over.scenarios[1].gapKobo, -1)
  assert.equal(over.eligible, false)
  assert.equal(over.risk, 'high')
  assert.match(over.flags.join(' '), /10%/)
  assert.equal(run({ principalKobo: 15841 }).risk, 'lower')
  assert.equal(run({ principalKobo: 15842 }).risk, 'watch')
})

test('existing commitments reduce each gap without double counting statement debt', () => {
  const atLimit = run({ committedKobo: 2633 })
  assert.deepEqual(
    atLimit.scenarios.map(s => s.gapKobo),
    [666, 0, -667],
  )
  assert.equal(atLimit.eligible, true)
  assert.equal(run({ committedKobo: 2634 }).eligible, false)
  const covered = run({ committedKobo: 100 })
  assert.equal(covered.risk, 'lower')
  assert.match(covered.flags.join(' '), /earlier pilot approvals/)
})

test('a weak historical month is visible even when the median covers both stress tests', () => {
  const rows = months()
  rows[0] = [100, 20, 30, 20]
  const result = run({ rows })
  assert.equal(result.medianExpensesKobo, 0)
  assert.equal(result.peakDebtKobo, 2000)
  assert.ok(result.scenarios[2].gapKobo > 0)
  assert.equal(result.risk, 'watch')
  assert.equal(result.eligible, true)
  assert.match(result.flags.join(' '), /1 of 6 months/)
  rows[0] = [100, 20, 26, 20]
  assert.equal(run({ rows, committedKobo: 33 }).risk, 'lower')
  assert.equal(run({ rows, committedKobo: 34 }).risk, 'watch')
})

test('medians preserve half naira and negative cash leaves zero capacity', () => {
  const rows = months()
  rows.fill([100, 1, 10, 0], 0, 3)
  rows.fill([100, 0, 11, 0], 3)
  const result = run({ rows })
  assert.equal(result.medianSalesKobo, 9950)
  assert.equal(result.medianExpensesKobo, 1050)
  assert.equal(result.scenarios[1].availableKobo, 7905)
  rows.fill([100, 100, 1, 0])
  const deficit = run({ rows })
  assert.equal(deficit.eligible, false)
  for (const scenario of deficit.scenarios) {
    assert.equal(scenario.availableKobo, -100)
    assert.equal(scenario.ceilingKobo, 0)
  }
})

test('rate rounding is exact for fractional naira and principal beyond the demo range', () => {
  assert.equal(run({ principalKobo: 49 }).chargeKobo, 0)
  assert.equal(run({ principalKobo: 50 }).chargeKobo, 1)
  assert.equal(run({ rateBps: 1200 }).chargeKobo, 1200)
  const large = run({ principalKobo: 8000000000000049 })
  assert.equal(large.chargeKobo, 80000000000000)
  assert.equal(large.totalKobo, 8080000000000049)
  assert.equal(
    large.instalmentsKobo.reduce((sum, n) => sum + n, 0),
    large.totalKobo,
  )
  assert.doesNotThrow(() => JSON.stringify(large))
})

test('invalid statement figures, pricing or unsafe payment arithmetic give a client error', () => {
  const bad = change =>
    assert.throws(
      () => run(change),
      e => e instanceof Problem && e.status === 400,
    )
  for (const rows of [undefined, null, {}, months().slice(1), [...months(), [0, 0, 0, 0]]])
    bad({ rows })
  for (const row of [null, {}, [0, 0], [1, 0, 0, 0, 0], [1, 2, 0, 0]])
    bad({ rows: [row, ...months().slice(1)] })
  for (const value of [undefined, NaN, -1, '0', 0.5, 1e9 + 1]) {
    for (let i = 0; i < 4; i++) {
      const row = [100, 0, 0, 0].map((n, j) => (j === i ? value : n))
      bad({ rows: [...months().slice(1), row] })
    }
  }
  for (const rateBps of [99, 1201, 900.5, '900']) bad({ rateBps })
  for (const value of [null, -1, 0.5, '1', Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1]) {
    bad({ principalKobo: value })
    bad({ committedKobo: value })
  }
  bad({ principalKobo: 0 })
})

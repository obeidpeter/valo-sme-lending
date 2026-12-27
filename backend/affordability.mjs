import { assess, maxBps } from '../engine.mjs'
import { requireThat } from './validation.mjs'

// The statement combines non-trading credits in one column. The engine subtracts
// this amount once, leaving its other three exclusion columns at zero.
function statement(rows) {
  requireThat(Array.isArray(rows) && rows.length === 6, 400, 'Enter six months of cash flow.')
  const monthly = []
  for (const row of rows) {
    requireThat(Array.isArray(row) && row.length === 4, 400, 'Enter four amounts for each month.')
    for (const value of row)
      requireThat(
        Number.isInteger(value) && value >= 0 && value <= 1e9,
        400,
        'Enter whole naira amounts from 0 to 1 billion for each month.',
      )
    const [gross, excluded, expenses, debt] = row
    requireThat(excluded <= gross, 400, 'Excluded credits cannot exceed gross credits.')
    monthly.push([gross, excluded, 0, 0, 0, expenses, debt])
  }
  return monthly
}

// Match the demo's 90-day flat charge and day 30/60/90 split even when the
// principal includes kobo. Keep the intermediate products exact before rounding.
function repayments(principalKobo, rateBps) {
  requireThat(
    Number.isSafeInteger(principalKobo) && principalKobo > 0,
    400,
    'The application must have a positive principal in whole kobo.',
  )
  requireThat(
    Number.isInteger(rateBps) && rateBps >= 100 && rateBps <= maxBps,
    400,
    'Enter a 90-day charge between 1% and 12% in whole basis points.',
  )
  const principal = BigInt(principalKobo)
  const charge = (principal * BigInt(rateBps) + 5000n) / 10000n
  const total = principal + charge
  requireThat(
    total <= BigInt(Number.MAX_SAFE_INTEGER),
    400,
    'The total repayment is too large to represent exactly. Review the principal and charge.',
  )
  const first = (total + 1n) / 3n
  const instalmentsKobo = [Number(first), Number(first), Number(total - 2n * first)]
  return {
    chargeKobo: Number(charge),
    totalKobo: Number(total),
    instalmentsKobo,
    peakKobo: Math.max(...instalmentsKobo),
  }
}

// Affordability for a human reviewer. Reserve other pilot approvals separately
// from the existing repayments shown in the statement.
export function calculate({ principalKobo, rateBps, rows, committedKobo }) {
  const monthly = statement(rows)
  const terms = repayments(principalKobo, rateBps)
  requireThat(
    Number.isSafeInteger(committedKobo) &&
      committedKobo >= 0 &&
      Number.isSafeInteger(committedKobo + terms.peakKobo),
    400,
    'Check the monthly commitments. Combined payments must fit the supported range in whole kobo.',
  )
  const combined = committedKobo + terms.peakKobo
  const results = [0, 10, 20].map(shock => assess(monthly, shock))
  const { sales, inflow, outflow, debt } = results[0]
  const scenarios = results.map(({ shock, stress, cap }) => ({
    shock,
    availableKobo: stress,
    ceilingKobo: cap,
    gapKobo: cap - combined,
  }))
  const eligible = scenarios[1].gapKobo >= 0
  const sensitive = scenarios[2].gapKobo < 0
  const shortMonths = sales.filter(
    (value, i) => (value - rows[i][2] - rows[i][3]) * 100 < combined,
  ).length
  const flags = []
  if (!eligible) flags.push('The combined payments exceed the ceiling after a 10% fall in sales.')
  if (sensitive) flags.push('The combined payments exceed the ceiling after a 20% fall in sales.')
  if (shortMonths)
    flags.push(
      'Cash after expenses and debt fell short of the combined payments in ' +
        shortMonths +
        ' of 6 months.',
    )
  if (committedKobo)
    flags.push('The calculation reserves monthly payments for earlier pilot approvals.')
  return {
    ...terms,
    salesKobo: sales.map(value => value * 100),
    medianSalesKobo: inflow * 100,
    medianExpensesKobo: outflow * 100,
    peakDebtKobo: debt * 100,
    scenarios,
    risk: !eligible ? 'high' : sensitive || shortMonths ? 'watch' : 'lower',
    eligible,
    flags,
  }
}

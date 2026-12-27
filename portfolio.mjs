// Three invented loans, each in its own engine state (V19). Every step goes through change(), so no rule is skipped.
import { base, businesses, change, check, project, summary, banks } from './engine.mjs'
function build(bank, shop, amount, bps, commitment, steps = []) {
  let s = { ...base(), commitment }
  // The sample's shop checks and receipts are recorded under Operations · 01.
  const add = (who, action, details) => {
    s = change(s, who, { action, ...details }, null, 0)
  }
  add('sme', 'profile', shop)
  add('sme', 'apply', { ...shop, amount, selected: [bank], consent: true })
  add('ops', 'verify', { verified: true })
  add(bank, 'offer', { bps, reason: 'Sample terms for one separate case.' })
  add('sme', 'accept', { bank, revision: s.version, confirm: true })
  for (const step of steps) add(...step)
  return s
}
const days = n => ['ops', 'advance', { days: n }]
const pay = (ref, amount) => ['sme', 'payment', { ref, amount }]
// A is on schedule. B is accepted and reserved. C is written off and partly recovered.
export const sampleCases = () => [
  build('cedar', businesses[0], 200000000, 900, 1000000000, [
    ['cedar', 'release'],
    days(30),
    pay('A-001', 72666667),
  ]),
  build('grove', businesses[1], 120000000, 1050, 800000000),
  build('cedar', businesses[2], 150000000, 950, 600000000, [
    ['cedar', 'release'],
    days(30),
    pay('C-001', 54750000),
    days(121),
    ['cedar', 'default', { reason: 'Two payments missed.' }],
    ['ops', 'writeoff'],
    pay('C-002', 25000000),
  ]),
]
const line = m => ({
  commitments: m.commitment,
  available: m.available,
  reserved: m.reserved,
  deployed: m.book,
  interest: m.earned,
  fees: m.fee,
  losses: m.loss,
  recoveries: m.recovered,
  claims: m.outstanding,
})
const status = m =>
  m.loss ? 'written' : m.status === 'Accepted' ? 'reserved' : m.status.toLowerCase()
const add = rows =>
  rows.reduce((t, r) => {
    for (const k in r) {
      t[k] = (t[k] || 0) + r[k]
      check(Number.isSafeInteger(t[k]), 'This total is not exact.')
    }
    return t
  }, {})
let shared
// The caller sends this result as it is, so each role gets only its own slice.
export function portfolioView(actor, cases = (shared ??= sampleCases())) {
  if (actor === 'sme' || actor === 'guest') return { explain: true }
  if (actor === 'fund' || actor === 'ops') {
    const rows = cases.map(s => line(summary(s)))
    const view = { actor, count: rows.length, totals: add(rows) }
    // With three loans, a count by status would describe one loan. Only operations may trace a total.
    return actor === 'fund'
      ? view
      : {
          ...view,
          cases: rows.map((r, i) => ({
            letter: 'ABC'[i],
            status: status(summary(cases[i])),
            ...r,
          })),
        }
  }
  if (!banks.includes(actor)) return null
  // project() decides what a lender may see. New numbers leave no gap that hints at a rival's case.
  return {
    actor,
    cases: cases
      .map(s => project(s, actor))
      .filter(v => v.case)
      .map(({ case: a, stats: m, org }, i) => ({
        no: i + 1,
        shop: org.name,
        market: org.market,
        status: status(m),
        amount: a.amount,
        bps: a.offers[actor].bps,
        total: a.offers[actor].total,
        received: m.paid,
        interest: m.earned,
        fees: m.fee,
        deployed: m.book,
        losses: m.loss,
        recoveries: m.recovered,
        claims: m.outstanding,
        plan: m.plan,
      })),
  }
}

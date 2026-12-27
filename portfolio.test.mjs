// V19 three isolated cases, V20 figures and unknowns, V16 register and document, V15 study kit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { change, project, summary, users, businesses } from './engine.mjs'
import { sampleCases, portfolioView } from './portfolio.mjs'
import { register, rules, checked } from './ui/decisions.mjs'
import { inputs, carry, network, left, cedar, compared } from './ui/routes.mjs'
const file = n => readFileSync(new URL(n, import.meta.url), 'utf8')
const cases = sampleCases()
const [a, b, c] = cases
const strings = x =>
  typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []
const numbers = x =>
  typeof x === 'number' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(numbers) : []
// Money that has moved, read from the journal alone.
const posted = (s, kind, side) =>
  s.journal
    .filter(j => j.kind === kind && (!side || j[side[0]] === side[1]))
    .reduce((n, j) => n + j.amount, 0)
const books = s => {
  const lent = posted(s, 'Disbursement')
  const back = posted(s, 'Repayment')
  const lost = posted(s, 'Write-off')
  const fees = posted(s, 'Platform fee')
  return {
    deployed: lent - back - lost,
    interest: posted(s, 'Interest'),
    fees,
    losses: lost,
    recoveries: posted(s, 'Recovery'),
  }
}
test('V19 three invented cases differ in shop, amount, commitment and stage', () => {
  for (const pick of [s => s.org.name, s => s.org.reg, s => s.case.amount, s => s.commitment])
    assert.equal(new Set(cases.map(pick)).size, 3)
  assert.deepEqual(
    cases.map(s => s.case.chosen),
    ['cedar', 'grove', 'cedar'],
  )
  assert.ok(cases.every(s => businesses.some(x => x.name === s.org.name && x.reg === s.org.reg)))
  assert.equal(summary(a).status, 'Current')
  assert.equal(a.case.receipts.length, 1)
  assert.equal(summary(b).status, 'Accepted')
  assert.equal(summary(b).reserved, b.case.amount)
  assert.equal(b.journal.length, 0)
  assert.equal(summary(c).status, 'Default')
  assert.ok(summary(c).loss > summary(c).recovered && summary(c).recovered > 0)
  // One audit line per version: every step went through change().
  for (const s of cases)
    assert.deepEqual(
      s.audit.map(x => x.id),
      Array.from({ length: s.version }, (_, i) => i + 1),
    )
})
test('V19 totals equal the case summaries and the journals to the kobo', () => {
  const v = portfolioView('ops')
  const t = v.totals
  const sum = f => cases.reduce((n, s) => n + f(summary(s)), 0)
  assert.equal(v.count, 3)
  assert.deepEqual(t, {
    commitments: sum(m => m.commitment),
    available: sum(m => m.available),
    reserved: sum(m => m.reserved),
    deployed: sum(m => m.book),
    interest: sum(m => m.earned),
    fees: sum(m => m.fee),
    losses: sum(m => m.loss),
    recoveries: sum(m => m.recovered),
    claims: sum(m => m.outstanding),
  })
  for (const k of ['deployed', 'interest', 'fees', 'losses', 'recoveries'])
    assert.equal(
      t[k],
      cases.reduce((n, s) => n + books(s)[k], 0),
      k,
    )
  for (const [i, s] of cases.entries())
    for (const [k, n] of Object.entries(books(s)))
      assert.equal(v.cases[i][k], n, v.cases[i].letter + ' ' + k)
  for (const k of Object.keys(t))
    assert.equal(
      v.cases.reduce((n, x) => n + x[k], 0),
      t[k],
      k,
    )
  assert.deepEqual(portfolioView('fund').totals, t)
  assert.deepEqual(
    [
      t.commitments,
      t.available,
      t.reserved,
      t.deployed,
      t.interest,
      t.fees,
      t.losses,
      t.recoveries,
      t.claims,
    ],
    [
      2400000000, 2066916667, 120000000, 133333333, 15500000, 5250000, 100000000, 20250000,
      229833333,
    ],
  )
})
test('V19 commitments equal available, reserved, deployed and unrecovered losses', () => {
  const v = portfolioView('ops')
  for (const x of [v.totals, ...v.cases])
    assert.equal(x.available + x.reserved + x.deployed + x.losses - x.recoveries, x.commitments)
})
test('V19 changing one case never changes another', () => {
  const before = JSON.stringify([b, c])
  const old = portfolioView('ops', cases)
  const paid = change(a, 'sme', { action: 'payment', ref: 'A-002', amount: 10000001 })
  const now = portfolioView('ops', [paid, b, c])
  assert.equal(JSON.stringify([b, c]), before)
  assert.deepEqual(now.cases.slice(1), old.cases.slice(1))
  assert.equal(old.totals.claims - now.totals.claims, 10000001)
  assert.equal(
    now.totals.interest - old.totals.interest + old.totals.deployed - now.totals.deployed,
    10000001,
  )
  assert.deepEqual(portfolioView('grove', [paid, b, c]), portfolioView('grove', cases))
  // A reader cannot change the shared sample by editing what it received.
  const mine = portfolioView('cedar')
  mine.cases[0].plan[0].open = 1
  mine.cases.pop()
  assert.deepEqual(portfolioView('cedar'), portfolioView('cedar', sampleCases()))
})
test('V19 a lender receives nothing of another lender’s case', () => {
  for (const [me, own, rival] of [
    ['cedar', [a, c], [b]],
    ['grove', [b], [a, c]],
  ]) {
    const v = portfolioView(me)
    const text = JSON.stringify(v)
    const seen = new Set(numbers(v))
    assert.deepEqual(
      v.cases.map(x => x.shop),
      own.map(s => s.org.name),
    )
    assert.deepEqual(
      v.cases.map(x => x.no),
      own.map((_, i) => i + 1),
    )
    assert.equal(v.totals, undefined)
    assert.equal(v.count, undefined)
    const known = new Set(own.flatMap(s => numbers(project(s, me))))
    for (const s of rival) {
      const who = s.case.chosen
      for (const word of [
        s.org.name,
        s.org.market,
        s.org.reg,
        s.case.purpose,
        who,
        users[who].name,
        'letter',
      ])
        assert.ok(!text.includes(word), me + ' can read ' + word)
      for (const n of [...numbers(summary(s)), ...numbers(s.case), ...numbers(s.journal)])
        if (n > 1000 && !known.has(n)) assert.ok(!seen.has(n), me + ' can read ' + n)
      assert.equal(project(s, me).case, undefined)
    }
    for (const word of ['commitment', 'available', 'reserved":'])
      assert.ok(!text.includes(word), me + ' ' + word)
  }
})
test('V19 treasury totals identify no one and carry no status breakdown', () => {
  const v = portfolioView('fund')
  assert.deepEqual(strings(v), ['fund'])
  assert.deepEqual(Object.keys(v), ['actor', 'count', 'totals'])
  assert.doesNotMatch(JSON.stringify(v), /status|letter|cedar|grove|DEMO|shop|date|day|ref/i)
  // Operations can trace a total to a case letter, still without a shop or lender name.
  const o = JSON.stringify(portfolioView('ops'))
  for (const s of cases)
    for (const word of [s.org.name, s.org.reg, s.case.chosen]) assert.ok(!o.includes(word), word)
})
test('V19 owners and visitors get an explanation flag, unknown roles get nothing', () => {
  for (const r of ['sme', 'guest']) assert.deepEqual(portfolioView(r), { explain: true })
  for (const r of ['admin', '', undefined, null, '__proto__', 'constructor', 'Cedar', ['cedar']])
    assert.equal(portfolioView(r), null)
})
test('V20 the stated inputs give the stated figures', () => {
  const x = carry()
  assert.deepEqual(x.opening, [200000000, 133333333, 66666667])
  assert.equal(x.balance, 400000000)
  assert.equal(x.naira, 7333333)
  assert.equal(x.dollar, 4000000)
  assert.equal(x.total, 6000000)
  assert.equal(x.saving, 1333333)
  assert.equal(x.exposed, 204000000)
  assert.equal((x.move * 100).toFixed(3), '0.654')
  assert.equal(inputs.gas, JSON.parse(file('ethereum/evidence.json')).receiptGas)
  assert.deepEqual(
    inputs.gwei.map(g => network(g)),
    [185422, 1854216, 5562648],
  )
  assert.equal(cedar.fee, 3000000)
  assert.equal(cedar.total, 218000000)
  assert.deepEqual(inputs.work.map(left), [1000000, -500000])
})
test('V20 every route has a marked unknown and someone to answer it', () => {
  assert.deepEqual(Object.keys(compared), [
    'Cost',
    'Currency',
    'Liquidity',
    'Controls',
    'Permissions',
    'Losses',
  ])
  const doc = file('docs/Funding-routes.md').toLowerCase()
  for (const [k, row] of Object.entries(compared)) {
    assert.equal(row.length, 3, k)
    for (const [known, gap, who] of row) {
      assert.ok(known && gap && who, k)
      assert.match(who, /^(the |Nigerian counsel)/)
      for (const line of [known, gap]) assert.ok(doc.includes(line.toLowerCase()), line)
    }
  }
  for (const f of [
    '₦73,333.33',
    '₦40,000',
    '₦20,000',
    '0.654%',
    '₦2,040,000',
    '₦1,854.22',
    '₦18,542.16',
    '₦55,626.48',
    '₦10,000',
    '₦5,000 loss',
  ])
    assert.ok(doc.includes(f), f)
})
test('V16 the register covers each decision and the document mirrors it', () => {
  const doc = file('docs/Decision-register.md')
  const topics = register.map(r => r.topic)
  for (const t of [
    'Lender of record',
    'Permissions',
    'Complaints',
    'Data roles',
    'Pricing',
    'Funding costs',
    'Losses',
  ])
    assert.ok(topics.includes(t), t)
  assert.ok(register.length <= 10)
  for (const r of register) {
    assert.match(r.owner, /( lead|counsel|Founder)$/)
    assert.ok(r.evidence.length > 1 && r.stops)
    assert.match(r.status, /^(Open\. No decision recorded\.|Decided on \d)/)
    const part = doc
      .split('\n## ')
      .find(p => p.startsWith(topics.indexOf(r.topic) + 1 + '. ' + r.topic))
    for (const line of [r.decision, r.owner, ...r.evidence, r.status, r.stops])
      assert.ok(part?.includes(line), r.topic + ': ' + line)
  }
  for (const r of rules)
    for (const line of [r.name, r.site, r.says, r.ask]) assert.ok(doc.includes(line), line)
  assert.ok(doc.includes(checked))
  assert.match(doc, /fresh approval/)
  assert.match(doc, /not legal advice/)
  for (const site of ['cbn.gov.ng', 'ndpc.gov.ng', 'fccpc.gov.ng', 'sec.gov.ng'])
    assert.match(doc, new RegExp('\\]\\(https://(www\\.)?' + site.replaceAll('.', '\\.')))
})
test('V15 the study kit states that nothing has been run and keeps the backlog’s pass rules', () => {
  const doc = file('docs/First-user-study.md')
  const csv = file('docs/first-user-results.csv').trim().split('\n')
  assert.match(
    doc.split('\n').slice(0, 4).join('\n'),
    /No sessions have been run|Sessions run on \d/,
  )
  assert.match(
    doc,
    /At least four of the five\*\* do both without help: find the tour and explain Cedar’s total/,
  )
  assert.match(doc, /All five\*\* recognise a simulation/)
  // While the document says that nothing was run, no row may hold a result.
  const wide = csv[0].split(',').length
  if (/No sessions have been run/.test(doc))
    csv.slice(1).forEach((row, i) => assert.equal(row, i + 1 + ','.repeat(wide - 1)))
  assert.ok(csv.length >= 6)
  assert.doesNotMatch(csv[0], /name|phone|email/i)
})

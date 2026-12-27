// Acceptance rules for the redesigned screens. Figures come from the approved assessment pack.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  seed,
  summary,
  change,
  project,
  assess,
  sample,
  terms,
  economics,
  timing,
  strain,
  choices,
  allocate,
  readStatement,
  stages,
  minAmount,
  businesses,
  desk,
  checked,
  reviewed as counted,
} from './engine.mjs'
// seat is the Operations handler who acts: 0 for Operations · 01 (this helper's default), 1 for Operations · 02.
const edit = (s, actor, action, args = {}, at, seat = 0) =>
  change(s, actor, { action, ...args }, at, seat)
const naira = n => Math.round(n * 100)
const late = () => seed('late')
const decline = (s, k) => edit(s, k, 'decline', { reason: 'Order margin is too thin' })

test('V02 order profit separates the cheaper loan from a profitable order', () => {
  const cedar = economics({ amount: naira(2e6), bps: 900, sales: naira(2.24e6), costs: naira(8e4) })
  const grove = economics({
    amount: naira(2e6),
    bps: 1050,
    sales: naira(2.24e6),
    costs: naira(8e4),
  })
  assert.equal(cedar.total, naira(2.18e6))
  assert.equal(grove.total, naira(2.21e6))
  assert.equal(cedar.margin, naira(24e4))
  assert.equal(cedar.profit, naira(-2e4))
  assert.equal(grove.profit, naira(-5e4))
  assert.equal(cedar.breakEven, naira(2.26e6))
  assert.equal(grove.breakEven, naira(2.29e6))
  assert.equal((cedar.markup * 100).toFixed(1), '13.0')
  assert.equal((grove.markup * 100).toFixed(1), '14.5')
  for (const bad of [{ sales: -1 }, { costs: -1 }, { sales: 1.5 }, { sales: NaN }])
    assert.throws(() => economics({ amount: naira(2e6), bps: 900, sales: 1, costs: 0, ...bad }))
})
test('V02 a day-45 sale leaves the day-30 payment uncovered', () => {
  const t = terms(naira(2e6), 900)
  assert.deepEqual(
    timing(t, { sales: naira(2.24e6), costs: naira(8e4), saleDay: 45 }).map(r => r.covered),
    [false, true, false],
  )
  assert.deepEqual(
    timing(t, { sales: naira(2.3e6), costs: naira(8e4), saleDay: 20 }).map(r => r.covered),
    [true, true, true],
  )
})
test('V02 choices never recommend without two live and different quotes', () => {
  const at = s => choices(project(s, 'sme'))
  let s = seed('review')
  assert.equal(at(s).state, 'waiting')
  assert.deepEqual(at(s).waiting, ['cedar', 'grove'])
  s = edit(s, 'cedar', 'offer', { bps: 900, reason: 'Checked records' })
  assert.equal(at(s).state, 'one')
  assert.equal(at(s).lowest, null)
  assert.equal(at(s).saving, 0)
  const tie = edit(s, 'grove', 'offer', { bps: 900, reason: 'Checked records' })
  assert.equal(at(tie).state, 'tie')
  assert.equal(at(tie).lowest, null)
  assert.equal(at(tie).saving, 0)
  const two = seed('offers')
  assert.equal(at(two).state, 'two')
  assert.equal(at(two).lowest, 'cedar')
  assert.equal(at(two).saving, naira(3e4))
  const paused = edit(two, 'ops', 'access', { user: 'cedar', pause: true })
  assert.equal(at(paused).state, 'one')
  assert.deepEqual(
    at(paused).live.map(x => x[0]),
    ['grove'],
  )
  assert.deepEqual(at(paused).held, ['cedar'])
  assert.equal(at(paused).lowest, null)
  const both = edit(paused, 'ops', 'access', { user: 'grove', pause: true })
  assert.equal(at(both).state, 'paused')
  const none = decline(decline(two, 'cedar'), 'grove')
  assert.equal(at(none).state, 'declined')
  assert.equal(at(none).live.length, 0)
  const revised = edit(two, 'cedar', 'offer', { bps: 1100, reason: 'Repriced after review' })
  assert.equal(at(revised).lowest, 'grove')
  assert.equal(revised.case.offers.cedar.edition, 2)
  assert.equal(revised.case.offers.cedar.was, naira(2.18e6))
  assert.throws(
    () =>
      edit(revised, 'sme', 'accept', {
        bank: 'cedar',
        revision: two.case.offers.cedar.revision,
        confirm: true,
      }),
    /changed/,
  )
  assert.equal(at(seed('new')).state, 'none')
})
test('V06 stress test at 10% and 20% with costs and debt held fixed', () => {
  const ten = assess(sample)
  const twenty = assess(sample, 20)
  assert.equal(ten.inflow, 5150000)
  assert.equal(ten.cap, 95666666)
  assert.equal(ten.stressed, naira(4635000))
  assert.equal(twenty.stressed, naira(4120000))
  assert.equal(twenty.stress, naira(920000))
  assert.equal(twenty.cap, 61333333)
  const t = terms(naira(2e6), 900)
  assert.equal(strain(sample, t, 10)[0].gap, 22999999)
  const short = strain(sample, t, 20)
  assert.equal(short[0].gap, -11333334)
  assert.equal(
    short.findIndex(r => r.gap < 0),
    0,
  )
  assert.throws(() => assess(sample, -5))
  assert.throws(() => assess(sample, 101))
})
test('V06 malformed statements report the row and the remedy', () => {
  const good = sample.map((r, i) => [['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i], ...r].join(','))
  assert.deepEqual(readStatement(good.join('\n')), { rows: sample, errors: [] })
  const bad = (i, line) => {
    const x = [...good]
    x[i] = line
    return readStatement(x.join('\n'))
  }
  for (const [i, line, words] of [
    [2, '', /Sep/],
    [1, 'Jan,1,2,3,4,5,6,7', /Aug/],
    [0, 'Jul,1,2,3', /7 amounts/],
    [3, 'Oct,abc,0,0,0,0,0,0', /Gross credits/],
    [4, 'Nov,100,200,0,0,0,1,1', /exclu/i],
    [5, 'Dec,-5,0,0,0,0,0,0', /whole/i],
    [5, 'Dec,2000000000,0,0,0,0,0,0', /1 billion/],
  ]) {
    const { rows, errors } = bad(i, line)
    assert.equal(rows, null, line)
    assert.ok(errors.length, line)
    assert.equal(errors[0].line, i + 1)
    assert.match(errors.map(e => e.month + ' ' + e.problem + ' ' + e.fix).join(' '), words)
  }
  assert.equal(readStatement(good.slice(1).join('\n')).rows, null)
  assert.equal(readStatement([...good, 'Jan,1,1,1,1,1,1,1'].join('\n')).errors.at(-1).line, 7)
  assert.equal(minAmount, naira(1e5))
})
test('V06 each statement remedy fixes the row it names', () => {
  const good = sample.map((r, i) => [['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i], ...r].join(','))
  const one = lines => {
    const { rows, errors } = readStatement(lines.join('\n'))
    assert.equal(rows, null)
    return errors.map(e => [e.line, e.fix])
  }
  const remove = 'Remove extra amounts, commas inside a figure and any comma at the end.'
  // A heading or an empty line is named alone. It never condemns the months that follow.
  assert.deepEqual(
    one([
      'Month,Gross credits,Transfers,Duplicates,Reversals,Loan proceeds,Expenses,Debt',
      ...good,
    ]),
    [[1, 'Delete it.']],
  )
  assert.deepEqual(one([...good.slice(0, 3), '', ...good.slice(3)]), [[4, 'Delete it.']])
  assert.deepEqual(one(['', ...good]), [[1, 'Delete it.']])
  assert.deepEqual(one([...good.slice(0, 2), '', ...good.slice(3)]), [
    [3, 'Delete it.'],
    [4, 'Add Sep followed by 7 amounts, above row 4.'],
  ])
  assert.deepEqual(one([...good.slice(0, 2), ...good.slice(3)]), [
    [3, 'Add Sep followed by 7 amounts, above row 3.'],
  ])
  assert.deepEqual(one(good.slice(0, 5)), [[6, 'Add Dec followed by 7 amounts.']])
  const at = (i, f) => one(good.map((x, n) => (n === i ? f(x) : x)))
  assert.deepEqual(
    at(2, x => x + ',5'),
    [[3, remove]],
  )
  assert.deepEqual(
    at(0, () => 'Jul,5,300,000,200,000,0,0,0,3,000,000,200,000'),
    [[1, remove]],
  )
  assert.equal(one(good.map(x => x + ',')).length, 6)
  assert.deepEqual(
    at(2, x => x.replace(/,\d+/, ',')),
    [[3, 'Enter 0 if there is nothing to record.']],
  )
  for (const f of [
    x => x.replaceAll(',', '\t'),
    x => x.replaceAll(',', ';'),
    x =>
      x
        .split(',')
        .map(y => '"' + y + '"')
        .join(),
  ])
    assert.match(at(0, f)[0][1], /Put one comma between amounts/)
  assert.match(at(0, x => x.replace('Jul', 'July'))[0][1], /Write the month as Jul/)
  // Figures pasted without the month column. The advice adds the month in front. It never asks to replace a figure.
  for (const gap of ['\t', ';', ' ', ',']) {
    const [[line, fix]] = at(0, x => x.slice(4).replaceAll(',', gap))
    const {
      errors: [e],
    } = readStatement([good[0].slice(4).replaceAll(',', gap), ...good.slice(1)].join('\n'))
    assert.equal(line, 1)
    assert.equal(e.problem, 'This row has no month name.')
    assert.match(fix, /^Start it with the month it is for, such as Jul, and a comma\./)
  }
  for (const gap of ['\t', ';', ' '])
    assert.match(
      at(0, x => 'Jul,' + x.slice(4).replaceAll(',', gap))[0][1],
      /^Put one comma between amounts/,
    )
  assert.match(
    at(0, x => x.replace('5300000', '5 300 000'))[0][1],
    /Remove signs, spaces and decimals/,
  )
  assert.deepEqual(
    at(3, x => x.replace('Oct', 'Nov')),
    [
      [
        5,
        'If one of them is for another month, change its name. If not, keep the right one and delete the other.',
      ],
    ],
  )
  assert.equal(one(Array(500).fill('').concat('x')).length, 1)
  assert.deepEqual(readStatement('\uFEFF' + good.join('\r\n') + '\r\n\r\n').rows, sample)
})
test('V06 the limit is the largest order whose every payment passes the rule', () => {
  const rows = expense => Array(6).fill([1000000, 0, 0, 0, 0, expense, 0])
  // Rounding puts the last kobo on the third payment, so ₦100,000 misses this ceiling by one kobo.
  const c = assess(rows(845500))
  assert.equal(c.max, naira(99999))
  assert.deepEqual(
    terms(naira(1e5), 900).instalments.map(i => i.amount - c.cap),
    [0, 0, 1],
  )
  for (let e = 700000; e < 845600; e += 137) {
    const { max, cap } = assess(rows(e))
    const most = x => Math.max(...terms(x, 900).instalments.map(i => i.amount))
    if (max > 100) assert.ok(most(max) <= cap && most(max + 100) > cap, 'costs ' + e)
  }
})
test('V07 every lender decision records reviewer, input version, time and reason', () => {
  const at = '2026-12-26T10:00:00.000Z'
  let s = edit(seed('review'), 'cedar', 'request', { reason: 'Send the supplier invoice' }, at)
  assert.equal(s.case.inputs, 1)
  s = edit(s, 'sme', 'reply', { bank: 'cedar', text: 'Invoice attached to the sample file' }, at)
  assert.equal(s.case.inputs, 2)
  s = edit(s, 'cedar', 'offer', { bps: 1000, reason: 'Invoice checked' }, at)
  s = edit(s, 'cedar', 'offer', { bps: 900, reason: 'Lower price after review' }, at)
  s = edit(s, 'grove', 'offer', { bps: 1050, reason: 'Independent price' }, at)
  const mine = project(s, 'cedar').case.reviews
  assert.deepEqual(
    mine.map(r => [r.action, r.inputs, r.at, r.day]),
    [
      ['request', 1, at, 0],
      ['offer', 2, at, 0],
      ['revise', 2, at, 0],
    ],
  )
  assert.ok(mine.every(r => r.reviewer && r.reason && r.bank === 'cedar'))
  assert.doesNotMatch(JSON.stringify(project(s, 'cedar')), /Independent price|1050|221000000/)
  assert.doesNotMatch(JSON.stringify(project(s, 'grove')), /Lower price|218000000/)
  assert.equal(project(s, 'sme').case.reviews, undefined)
  s = edit(
    s,
    'sme',
    'accept',
    { bank: 'cedar', revision: s.case.offers.cedar.revision, confirm: true },
    at,
  )
  assert.deepEqual(project(s, 'grove'), {
    actor: 'grove',
    version: s.version,
    day: s.day,
    turn: 'none',
  })
  s = edit(s, 'cedar', 'release', {}, at)
  assert.equal(project(s, 'cedar').case.reviews.at(-1).action, 'release')
})
test('V07 a new estimate marks earlier reviews as older inputs without repricing', () => {
  let s = seed('offers')
  const before = structuredClone(s.case.offers)
  s = edit(s, 'sme', 'estimate', { sales: naira(2.4e6), costs: naira(9e4), saleDay: 20 })
  assert.deepEqual(s.case.offers, before)
  assert.equal(s.case.inputs, 2)
  assert.deepEqual(s.case.order, { sales: naira(2.4e6), costs: naira(9e4), saleDay: 20 })
  assert.equal(project(s, 'cedar').case.reviews[0].inputs, 1)
  assert.throws(() => edit(s, 'cedar', 'estimate', { sales: 1, costs: 0, saleDay: 1 }))
  assert.throws(() => edit(seed('active'), 'sme', 'estimate', { sales: 1, costs: 0, saleDay: 1 }))
})
test('V08 arrears, declared default, book loss and claim stay separate', () => {
  let s = late()
  let m = summary(s)
  assert.equal(m.overdue.principal, 133333333)
  assert.equal(m.defaulted, 0)
  assert.equal(m.loss, 0)
  assert.equal(m.book, 133333333)
  s = edit(s, 'cedar', 'default', { reason: 'More than 90 days overdue' })
  m = summary(s)
  assert.equal(m.defaulted, 133333333)
  assert.equal(m.book, 133333333)
  s = edit(s, 'ops', 'writeoff')
  m = summary(s)
  assert.equal(m.book, 0)
  assert.equal(m.defaulted, 0)
  assert.equal(m.loss, 133333333)
  assert.equal(m.claim, 145333333)
  assert.equal(m.claimPrincipal, 133333333)
  s = edit(s, 'ops', 'payment', { amount: naira(1e5), ref: 'RECOVERY-1' })
  m = summary(s)
  assert.equal(s.case.receipts.at(-1).interest, naira(6e4))
  assert.equal(s.case.receipts.at(-1).principal, naira(4e4))
  assert.equal(m.book, 0)
  assert.equal(m.recovered, naira(4e4))
  assert.equal(m.claim, 135333333)
})
test('V11 overdue payments are itemised and the preview equals the posting', () => {
  const s = late()
  const m = summary(s)
  assert.equal(m.overdue.total, 145333333)
  assert.equal(m.overdue.interest, naira(12e4))
  assert.deepEqual(
    m.overdue.items.map(i => [i.day, i.late, i.open]),
    [
      [60, 91, 72666667],
      [90, 61, 72666666],
    ],
  )
  const amount = naira(8e5)
  const preview = allocate(m.plan, amount)
  assert.deepEqual(
    preview.rows.map(r => [r.no, r.interest, r.principal]),
    [
      [2, naira(6e4), 66666667],
      [3, naira(6e4), 1333333],
    ],
  )
  assert.equal(preview.interest + preview.principal, amount)
  assert.equal(preview.left, 145333333 - amount)
  const paid = edit(s, 'sme', 'payment', { amount, ref: 'REC-X' })
  const got = paid.case.receipts.at(-1)
  assert.deepEqual([got.interest, got.principal], [preview.interest, preview.principal])
  assert.throws(() => edit(paid, 'sme', 'payment', { amount, ref: 'REC-X' }), /already/)
  assert.equal(paid.case.receipts.length, 2)
  const done = edit(paid, 'sme', 'payment', { amount: 145333333 - amount, ref: 'REC-Y' })
  assert.equal(summary(done).outstanding, 0)
  assert.equal(summary(done).status, 'Repaid')
  assert.equal(
    done.journal.filter(j => j.dr === 'Cash').reduce((n, j) => n + j.amount, 0),
    naira(2.18e6),
  )
  for (let i = 1; i <= 60; i++) {
    const a = Math.min(145333333, i * 2430011)
    const p = allocate(m.plan, a)
    const x = edit(s, 'sme', 'payment', { amount: a, ref: 'FUZZ-' + i }).case.receipts.at(-1)
    assert.deepEqual([x.interest, x.principal], [p.interest, p.principal])
  }
})
test('V12 a payment query keeps its receipt, owner, dates and outcome through reopening', () => {
  const at = '2026-12-26T10:00:00.000Z'
  let s = edit(
    late(),
    'sme',
    'ticket',
    { kind: 'payment', text: 'I paid this at the counter', ref: 'REF-2407', amount: naira(1e5) },
    at,
  )
  const t = s.tickets[0]
  const paid = summary(s).paid
  assert.equal(t.status, 'Open')
  assert.deepEqual(t.receipt, { ref: 'REF-2407', amount: naira(1e5), day: 151 })
  assert.equal(t.due, 153)
  assert.equal(summary(s).disputes, 1)
  assert.throws(() => edit(s, 'sme', 'acknowledge', { id: 0 }))
  assert.throws(
    () => edit(s, 'ops', 'resolve', { id: 0, answer: 'No match', outcome: 'unmatched' }),
    /Assign a handler first/,
  )
  s = edit(s, 'ops', 'acknowledge', { id: 0 }, at)
  assert.equal(s.tickets[0].status, 'Acknowledged')
  s = edit(s, 'ops', 'assign', { id: 0, owner: 'Operations · 02' }, at)
  assert.equal(s.tickets[0].owner, 'Operations · 02')
  assert.throws(
    () => edit(s, 'ops', 'resolve', { id: 0, answer: 'No match', outcome: 'unmatched' }, at, 1),
    /journal/,
  )
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'journal' }, at, 1)
  assert.equal(s.tickets[0].checks.journal, 'No matching entry')
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'receipt' }, at, 1)
  s = edit(s, 'ops', 'respond', { id: 0, answer: 'We need the sample receipt' }, at, 1)
  assert.equal(s.tickets[0].status, 'Answered')
  assert.throws(() => edit(s, 'ops', 'investigate', { id: 0, step: 'second' }, at, 1), /different/)
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'second' }, at)
  s = edit(
    s,
    'ops',
    'resolve',
    { id: 0, answer: 'No entry matches this reference', outcome: 'unmatched' },
    at,
    1,
  )
  assert.equal(s.tickets[0].status, 'Resolved')
  assert.equal(summary(s).disputes, 0)
  s = edit(s, 'sme', 'reopen', { id: 0, text: 'Please check the second page' }, at)
  assert.equal(s.tickets[0].status, 'Reopened')
  assert.equal(s.tickets[0].outcome, '')
  assert.equal(s.tickets[0].owner, 'Operations · 02')
  assert.equal(s.tickets[0].due, 153)
  assert.throws(
    () =>
      edit(s, 'ops', 'resolve', { id: 0, answer: 'Same as before', outcome: 'unmatched' }, at, 1),
    /journal/,
  )
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'journal' }, at, 1)
  // The first round's review and receipt request went with the first round's check. This check needs its own.
  assert.deepEqual(s.tickets[0].checks, { journal: 'No matching entry', by: 'Operations · 02' })
  assert.throws(
    () =>
      edit(s, 'ops', 'resolve', { id: 0, answer: 'Same as before', outcome: 'unmatched' }, at, 1),
    /Request an independent receipt/,
  )
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'receipt' }, at, 1)
  assert.throws(
    () =>
      edit(s, 'ops', 'resolve', { id: 0, answer: 'Same as before', outcome: 'unmatched' }, at, 1),
    /other handler must review/,
  )
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'second' }, at)
  assert.throws(
    () => edit(s, 'ops', 'resolve', { id: 0, answer: 'It matches', outcome: 'matched' }, at, 1),
    /agree/,
  )
  s = edit(
    s,
    'ops',
    'resolve',
    { id: 0, answer: 'Checked again. No matching entry', outcome: 'unmatched' },
    at,
    1,
  )
  const mine = project(s, 'sme').tickets[0]
  assert.equal(mine.status, 'Resolved')
  assert.match(mine.answer, /Checked again/)
  assert.ok(mine.log.length >= 8 && mine.log.every(l => l.event && l.at === at))
  assert.equal(summary(s).paid, paid)
  const fund = JSON.stringify(project(s, 'fund'))
  assert.doesNotMatch(fund, /counter|REF-2407|second page|Operations|Wuse|Ada/)
  assert.doesNotMatch(JSON.stringify(project(s, 'cedar')), /counter|second page/)
  assert.throws(
    () => edit(late(), 'sme', 'ticket', { kind: 'payment', text: 'No receipt attached' }),
    /receipt/,
  )
})
test('V08 and V12 default needs an explicit check while a payment query is open', () => {
  const s = seed('dispute')
  assert.equal(summary(s).disputes, 1)
  assert.equal(s.tickets[0].receipt.ref, 'REF-2407')
  assert.throws(() => edit(s, 'cedar', 'default', { reason: 'Late' }), /query/)
  assert.equal(edit(s, 'cedar', 'default', { reason: 'Late', reviewed: true }).case.defaulted, true)
})
test('every sample starting point is reachable and balanced', () => {
  for (const stage of stages) {
    const s = seed(stage)
    const m = summary(s)
    assert.ok(Number.isSafeInteger(m.outstanding), stage)
    for (const actor of ['sme', 'cedar', 'grove', 'fund', 'ops']) project(s, actor)
    const net =
      s.journal.filter(j => j.dr === 'Principal').reduce((n, j) => n + j.amount, 0) -
      s.journal.filter(j => j.cr === 'Principal').reduce((n, j) => n + j.amount, 0)
    assert.equal(net, m.book, stage)
  }
  assert.equal(seed('draft', businesses[1]).org.name, businesses[1].name)
  assert.equal(summary(seed('settled')).status, 'Repaid')
  assert.throws(() => seed('nonsense'))
})

// Found by independent review of the rules, 26 December 2026. Each one failed before its fix.
const query = (s, ref, amount) =>
  edit(
    edit(s, 'sme', 'ticket', { kind: 'payment', text: 'Please check this payment', ref, amount }),
    'ops',
    'acknowledge',
    { id: s.tickets.length },
  )
// The same query, held by Operations · 01.
const taken = (s, ref, amount) =>
  edit(query(s, ref, amount), 'ops', 'assign', { id: s.tickets.length, owner: 'Operations · 01' })
// The handler asks for the independent receipt if they have not yet. Then the other handler reviews.
const holder = s => desk.indexOf(s.tickets[0].owner)
const asked = s =>
  s.tickets[0].checks.receipt
    ? s
    : edit(s, 'ops', 'investigate', { id: 0, step: 'receipt' }, null, holder(s))
const reviewed = s =>
  edit(asked(s), 'ops', 'investigate', { id: 0, step: 'second' }, null, 1 - holder(s))
test('V12 a query for a different amount is never called a match', () => {
  let s = taken(late(), 'REC-001', naira(1e6))
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'journal' })
  assert.equal(s.tickets[0].checks.journal, 'Amount differs')
  s = reviewed(s)
  assert.throws(
    () => edit(s, 'ops', 'resolve', { id: 0, answer: 'Found it', outcome: 'matched' }),
    /agree/,
  )
  assert.equal(
    edit(s, 'ops', 'resolve', { id: 0, answer: 'The amounts differ', outcome: 'unmatched' })
      .tickets[0].outcome,
    'unmatched',
  )
})
test('V12 a query cannot be closed on an out-of-date journal check', () => {
  let s = edit(taken(late(), 'REF-2407', naira(1e5)), 'ops', 'investigate', {
    id: 0,
    step: 'journal',
  })
  s = edit(reviewed(s), 'ops', 'payment', { ref: 'REF-2407', amount: naira(1e5) })
  assert.throws(
    () => edit(s, 'ops', 'resolve', { id: 0, answer: 'No entry found', outcome: 'unmatched' }),
    /Check it again/,
  )
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'journal' })
  // The review saw "No matching entry". The new finding has not been reviewed.
  assert.deepEqual(
    [s.tickets[0].checks.journal, s.tickets[0].checks.second],
    ['Entry found', undefined],
  )
  assert.throws(
    () => edit(s, 'ops', 'resolve', { id: 0, answer: 'Found it', outcome: 'matched' }),
    /other handler must review/,
  )
  assert.equal(
    edit(reviewed(s), 'ops', 'resolve', { id: 0, answer: 'Found it', outcome: 'matched' })
      .tickets[0].outcome,
    'matched',
  )
  // Looking again and finding the same thing keeps the review.
  s = edit(reviewed(s), 'ops', 'investigate', { id: 0, step: 'journal' })
  assert.equal(s.tickets[0].checks.second, 'Operations · 02')
})
test('V12 a payment query closes only after the other handler has reviewed it', () => {
  let s = edit(taken(late(), 'REF-1', naira(1e5)), 'ops', 'investigate', { id: 0, step: 'journal' })
  const close = (state, seat) =>
    edit(state, 'ops', 'resolve', { id: 0, answer: 'No match', outcome: 'unmatched' }, null, seat)
  // The independent receipt is asked for before anyone reviews or closes.
  assert.throws(() => close(s), /Request an independent receipt before closing/)
  assert.throws(
    () => edit(s, 'ops', 'investigate', { id: 0, step: 'second' }, null, 1),
    /must request an independent receipt first/,
  )
  s = asked(s)
  assert.throws(() => close(s), /other handler must review this query before it closes/)
  assert.throws(() => close(s, 1), /Operations · 01 holds this ticket/)
  // A reply while the check is under way is allowed. Only the outcome waits for the review.
  s = edit(s, 'ops', 'respond', { id: 0, answer: 'We are checking' })
  assert.throws(() => close(s), /other handler must review/)
  s = reviewed(s)
  assert.equal(close(s).tickets[0].outcome, 'unmatched')
  // A question with no payment in it has nothing to review. It still needs a handler.
  let plain = edit(late(), 'sme', 'ticket', { kind: 'decision', text: 'Why this price?' })
  for (const seat of [0, 1])
    for (const action of ['respond', 'resolve'])
      assert.throws(
        () => edit(plain, 'ops', action, { id: 0, answer: 'Explained' }, null, seat),
        action === 'respond' ? /already moved on/ : /Assign a handler first/,
      )
  plain = edit(plain, 'ops', 'acknowledge', { id: 0 }, null, 1)
  // Either handler may acknowledge a new ticket. Nobody answers it before it has a handler.
  for (const seat of [0, 1])
    for (const action of ['respond', 'resolve'])
      assert.throws(
        () => edit(plain, 'ops', action, { id: 0, answer: 'Explained' }, null, seat),
        /Assign a handler first/,
      )
  plain = edit(plain, 'ops', 'assign', { id: 0, owner: 'Operations · 02' })
  assert.throws(
    () => edit(plain, 'ops', 'resolve', { id: 0, answer: 'Explained' }),
    /Operations · 02 holds this ticket/,
  )
  assert.equal(
    edit(plain, 'ops', 'resolve', { id: 0, answer: 'Explained' }, null, 1).tickets[0].status,
    'Resolved',
  )
})
test('V12 the second reviewer and the handler stay different people', () => {
  let s = query(late(), 'REF-1', naira(1e5))
  // Nobody holds the ticket yet, so nobody checks it and there is nothing to review.
  for (const seat of [0, 1]) {
    for (const step of ['journal', 'receipt'])
      assert.throws(
        () => edit(s, 'ops', 'investigate', { id: 0, step }, null, seat),
        /Assign a handler before the checks/,
      )
    assert.throws(
      () => edit(s, 'ops', 'investigate', { id: 0, step: 'second' }, null, seat),
      /check the case journal first/,
    )
  }
  s = edit(s, 'ops', 'assign', { id: 0, owner: 'Operations · 01' })
  assert.throws(
    () => edit(s, 'ops', 'investigate', { id: 0, step: 'second' }, null, 1),
    /check the case journal first/,
  )
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'journal' })
  // The handler cannot review their own ticket, whatever name the request carries.
  for (const state of [s, asked(s)])
    assert.throws(
      () => edit(state, 'ops', 'investigate', { id: 0, step: 'second', by: 'Operations · 02' }),
      /different handler/,
    )
  s = asked(s)
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'second', by: 'Operations · 01' }, null, 1)
  assert.equal(s.tickets[0].checks.second, 'Operations · 02')
  assert.equal(s.tickets[0].log.at(-1).event, 'Second review by Operations · 02')
  for (const seat of [0, 1])
    assert.throws(
      () => edit(s, 'ops', 'assign', { id: 0, owner: 'Operations · 02' }, null, seat),
      /second reviewer/,
    )
})
test('V12 one handler holds a ticket, and the other reviews it or takes it over', () => {
  const at = '2027-01-01T10:00:00.000Z'
  let s = query(late(), 'REF-1', naira(1e5))
  // Nobody holds it yet, so either handler may take it or give it to the other.
  for (const seat of [0, 1])
    for (const owner of desk)
      assert.equal(edit(s, 'ops', 'assign', { id: 0, owner }, at, seat).tickets[0].owner, owner)
  s = edit(s, 'ops', 'assign', { id: 0, owner: 'Operations · 01' }, at)
  assert.equal(s.tickets[0].log.at(-1).event, 'Assigned to Operations · 01')
  assert.equal(s.audit.at(-1).event, 'Support case assigned')
  // Operations · 02 does not hold it: no check, no reply, no closing.
  for (const [action, args] of [
    ['investigate', { step: 'journal' }],
    ['investigate', { step: 'receipt' }],
    ['respond', { answer: 'We are checking' }],
    ['resolve', { answer: 'No match', outcome: 'unmatched' }],
  ])
    assert.throws(
      () => edit(s, 'ops', action, { id: 0, ...args }, at, 1),
      /Operations · 01 holds this ticket/,
      action,
    )
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'journal' }, at)
  s = edit(s, 'ops', 'respond', { id: 0, answer: 'We are checking' }, at)
  // Either handler can move the ticket. The reply that was sent stays sent.
  s = edit(s, 'ops', 'assign', { id: 0, owner: 'Operations · 02' }, at, 1)
  assert.equal(s.tickets[0].owner, 'Operations · 02')
  assert.equal(s.tickets[0].status, 'Answered')
  // The handler who moves a ticket to themselves took it over. Nobody handed it to them.
  assert.equal(s.tickets[0].log.at(-1).event, 'Taken over by Operations · 02')
  assert.equal(s.tickets[0].log.at(-1).by, 'Operations · 02')
  assert.equal(s.audit.at(-1).event, 'Support case taken over')
  const given = edit(s, 'ops', 'assign', { id: 0, owner: 'Operations · 01' }, at, 1)
  assert.deepEqual(
    [given.tickets[0].log.at(-1).event, given.tickets[0].log.at(-1).by, given.audit.at(-1).event],
    ['Handed over to Operations · 01', 'Operations · 02', 'Support case handed over'],
  )
  assert.throws(
    () => edit(s, 'ops', 'resolve', { id: 0, answer: 'No match', outcome: 'unmatched' }, at),
    /Operations · 02 holds this ticket/,
  )
  assert.throws(
    () => edit(s, 'ops', 'assign', { id: 0, owner: 'Operations · 02' }, at),
    /different case handler/,
  )
  // The journal check went with the handler who made it, so nobody reviews their own finding.
  assert.deepEqual(s.tickets[0].checks, {})
  assert.throws(
    () => edit(s, 'ops', 'investigate', { id: 0, step: 'second' }, at),
    /check the case journal first/,
  )
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'journal' }, at, 1)
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'receipt' }, at, 1)
  // The former handler is now the different person, and reviews the new handler's check.
  s = edit(s, 'ops', 'investigate', { id: 0, step: 'second' }, at)
  assert.equal(s.tickets[0].checks.second, 'Operations · 01')
  assert.deepEqual(
    s.tickets[0].log.slice(-5).map(l => [l.event, l.by]),
    [
      ['Reply sent', 'Operations · 01'],
      ['Taken over by Operations · 02', 'Operations · 02'],
      ['Case journal checked', 'Operations · 02'],
      ['Independent receipt requested', 'Operations · 02'],
      ['Second review by Operations · 01', 'Operations · 01'],
    ],
  )
  s = edit(s, 'ops', 'resolve', { id: 0, answer: 'No match', outcome: 'unmatched' }, at, 1)
  assert.equal(s.tickets[0].status, 'Resolved')
  // A reopened ticket stays with its handler.
  s = edit(s, 'sme', 'reopen', { id: 0, text: 'Please look again' }, at)
  assert.throws(() => edit(s, 'ops', 'acknowledge', { id: 0 }, at), /holds this ticket/)
  assert.equal(edit(s, 'ops', 'acknowledge', { id: 0 }, at, 1).tickets[0].status, 'Acknowledged')
})
test('V12 a check that names nobody never counts', () => {
  // What an earlier version could save: one account checked the journal and named a second reviewer itself.
  // Neither the check nor the log rows say who acted.
  const older = (owner, second) => {
    const s = edit(
      asked(
        edit(taken(late(), 'REF-1', naira(1e5)), 'ops', 'investigate', {
          id: 0,
          step: 'journal',
        }),
      ),
      'ops',
      'respond',
      { id: 0, answer: 'We are checking' },
    )
    const t = s.tickets[0]
    t.owner = owner
    t.checks = { journal: 'No matching entry', receipt: 'Requested', ...(second && { second }) }
    for (const row of t.log) delete row.by
    return s
  }
  const close = (s, seat) =>
    edit(s, 'ops', 'resolve', { id: 0, answer: 'No match', outcome: 'unmatched' }, null, seat)
  const review = (s, seat) => edit(s, 'ops', 'investigate', { id: 0, step: 'second' }, null, seat)
  for (const [owner, second] of [
    ['Operations · 01', 'Operations · 02'],
    ['Operations · 02', 'Operations · 01'],
    ['Operations · 01', undefined],
    ['Operations · 02', undefined],
  ]) {
    let s = older(owner, second)
    const mine = desk.indexOf(owner)
    assert.deepEqual([checked(s.tickets[0]), counted(s.tickets[0])], [false, false], owner)
    // Nobody closes it, and nobody reviews a check that nobody signed.
    for (const seat of [0, 1])
      assert.throws(
        () => close(s, seat),
        seat === mine ? /Check the case journal before closing/ : /holds this ticket/,
      )
    assert.throws(() => review(s, 1 - mine), /must check the case journal first/)
    assert.throws(() => review(s, mine), /different handler/)
    // The name the old review carries does not stop that handler from taking the ticket over.
    const moved = edit(s, 'ops', 'assign', { id: 0, owner: desk[1 - mine] }, null, 1 - mine)
    assert.deepEqual(moved.tickets[0].checks, { receipt: 'Requested' })
    // The handler checks again. The finding is the same, and the old review still goes.
    s = edit(s, 'ops', 'investigate', { id: 0, step: 'journal' }, null, mine)
    assert.deepEqual(s.tickets[0].checks, {
      journal: 'No matching entry',
      receipt: 'Requested',
      by: owner,
    })
    assert.throws(() => close(s, mine), /other handler must review/)
    s = review(s, 1 - mine)
    assert.equal(counted(s.tickets[0]), true)
    assert.equal(close(s, mine).tickets[0].status, 'Resolved')
  }
  // A check made while nobody held the ticket does not count either.
  const loose = older(null)
  assert.equal(checked(loose.tickets[0]), false)
  for (const seat of [0, 1]) {
    assert.throws(() => close(loose, seat), /Assign a handler first/)
    assert.throws(() => review(loose, seat), /must check the case journal first/)
  }
  // A review that names the holder, or nobody at the desk, is no review.
  for (const second of ['Operations · 01', 'Somebody', true]) {
    const s = edit(taken(late(), 'REF-1', naira(1e5)), 'ops', 'investigate', {
      id: 0,
      step: 'journal',
    })
    s.tickets[0].checks = { ...asked(s).tickets[0].checks, second }
    assert.equal(counted(s.tickets[0]), false, String(second))
    assert.throws(() => close(s, 0), /other handler must review/)
  }
})
test('V12 every Operations step is signed by the handler who took it', () => {
  const at = '2027-01-01T10:00:00.000Z'
  let s = query(late(), 'REF-1', naira(1e5))
  assert.deepEqual(
    s.tickets[0].log.map(l => [l.actor, l.by, l.event]),
    [
      ['sme', undefined, 'Opened'],
      ['ops', 'Operations · 01', 'Acknowledged'],
    ],
  )
  s = edit(s, 'ops', 'assign', { id: 0, owner: 'Operations · 01' }, at, 1)
  assert.deepEqual(
    [s.tickets[0].log.at(-1).by, s.audit.at(-1).actor, s.audit.at(-1).by],
    ['Operations · 02', 'ops', 'Operations · 02'],
  )
  // Shop checks, receipts, access changes and write-offs name their handler in the audit trail too.
  const signed = (state, action, args, seat) =>
    edit(state, 'ops', action, args, at, seat).audit.at(-1)
  assert.equal(
    signed(seed('new'), 'access', { user: 'cedar', pause: true }, 1).by,
    'Operations · 02',
  )
  const file = edit(
    edit(seed('draft'), 'sme', 'statement', { rows: seed('offers').rows }),
    'sme',
    'apply',
    { purpose: 'Stock', amount: naira(2e6), selected: ['cedar'], consent: true },
  )
  assert.equal(signed(file, 'verify', { verified: true }, 1).by, 'Operations · 02')
  const back = edit(file, 'ops', 'return', { reason: 'The name differs' }, at, 1)
  assert.equal(back.tickets.at(-1).owner, 'Operations · 02')
  assert.equal(back.tickets.at(-1).log.at(-1).by, 'Operations · 02')
  assert.equal(
    signed(late(), 'payment', { ref: 'REC-9', amount: naira(1e4) }, 1).by,
    'Operations · 02',
  )
  const lost = edit(late(), 'cedar', 'default', { reason: 'Late' })
  assert.equal(signed(lost, 'writeoff', {}, 1).by, 'Operations · 02')
  // Other roles sign nothing, and a sample's date moves name nobody.
  assert.ok(lost.audit.at(-1).actor === 'cedar' && !('by' in lost.audit.at(-1)))
  const moves = seed('late').audit.filter(x => x.event.startsWith('Scenario advanced'))
  assert.ok(moves.length && moves.every(x => !('by' in x)))
  assert.equal(seed('offers').audit.find(x => x.actor === 'ops').by, 'Operations · 01')
})
test('V12 only a real handler can act for Operations', () => {
  const s = query(late(), 'REF-1', naira(1e5))
  for (const seat of [2, -1, 0.5, '1', 'length', null, false, undefined])
    assert.throws(
      () => change(s, 'ops', { action: 'assign', id: 0, owner: 'Operations · 01' }, null, seat),
      /Permission denied/,
      String(seat),
    )
  // A host that leaves the seat out names nobody. It does not become Operations · 01.
  assert.throws(
    () => change(s, 'ops', { action: 'assign', id: 0, owner: 'Operations · 01' }),
    /Permission denied/,
  )
  assert.throws(
    () => change(seed('offers'), 'ops', { action: 'access', user: 'cedar', pause: true }),
    /Permission denied/,
  )
  // The demo's date control acts for the desk as a whole. It can do nothing else.
  const moved = change(s, 'ops', { action: 'advance', days: 1 }, null, null)
  assert.equal(moved.day, s.day + 1)
  assert.ok(!('by' in moved.audit.at(-1)))
  // The seat means nothing for any other role.
  assert.equal(
    change(seed('offers'), 'sme', { action: 'estimate', sales: 1, costs: 0 }, null, 7).version,
    seed('offers').version + 1,
  )
})
test('V12 a query without a receipt always closes as answered', () => {
  const s = edit(
    edit(
      edit(late(), 'sme', 'ticket', { kind: 'decision', text: 'Why this price?' }),
      'ops',
      'acknowledge',
      { id: 0 },
    ),
    'ops',
    'assign',
    { id: 0, owner: 'Operations · 01' },
  )
  for (const outcome of ['matched', 'nonsense', { a: 1 }, undefined])
    assert.equal(
      edit(s, 'ops', 'resolve', { id: 0, answer: 'Explained', outcome }).tickets[0].outcome,
      'answered',
    )
})
test('V11 one receipt reference cannot be posted twice in another spelling', () => {
  for (const ref of [
    'REC-001',
    'rec-001',
    ' REC-001 ',
    'REC-001\u200b',
    'REC\u2011001',
    'REC\u2212001',
    'REC-001\ufe0f',
    'REC-0\u034f01',
    'REC - 001',
    'ＲＥＣ-001',
  ])
    assert.throws(() => edit(late(), 'sme', 'payment', { amount: naira(1e3), ref }), /already/, ref)
  assert.equal(
    edit(late(), 'sme', 'payment', { amount: naira(1e3), ref: 'REC-0011' }).case.receipts.length,
    2,
  )
})
test('V07 a lender learns nothing from the rival’s questions, answers or decisions', () => {
  let s = edit(seed('review'), 'cedar', 'offer', { bps: 900, reason: 'Checked records' })
  const before = JSON.stringify({ ...project(s, 'cedar'), version: 0 })
  s = edit(s, 'grove', 'request', { reason: 'Send the supplier invoice' })
  s = edit(s, 'sme', 'reply', { bank: 'grove', text: 'It is attached here' })
  s = edit(s, 'grove', 'offer', { bps: 1050, reason: 'Checked again' })
  assert.equal(JSON.stringify({ ...project(s, 'cedar'), version: 0 }), before)
  s = edit(s, 'cedar', 'offer', { bps: 880, reason: 'Better price' })
  assert.deepEqual(
    project(s, 'cedar').case.reviews.map(r => r.no),
    [1, 2],
  )
  s = edit(s, 'sme', 'estimate', { sales: naira(3e6), costs: 0, saleDay: 20 })
  assert.equal(project(s, 'cedar').case.inputs, 2)
  assert.deepEqual(
    project(s, 'cedar').case.reviews.map(r => r.inputs),
    [1, 1],
  )
})
test('V02 lenders paused before quoting are on hold, not about to reply', () => {
  let s = edit(seed('review'), 'ops', 'access', { user: 'cedar', pause: true })
  let c = choices(project(s, 'sme'))
  assert.equal(c.state, 'waiting')
  assert.deepEqual(c.waiting, ['grove'])
  s = edit(s, 'ops', 'access', { user: 'grove', pause: true })
  c = choices(project(s, 'sme'))
  assert.equal(c.state, 'paused')
  assert.deepEqual(c.stopped, ['cedar', 'grove'])
})
test('only a named account can be paused', () => {
  for (const user of [['sme'], ['ops'], {}, null, '__proto__', 'ops'])
    assert.throws(() => edit(seed(), 'ops', 'access', { user, pause: true }))
})
test('V06 a very long statement is read quickly', () => {
  const began = performance.now()
  readStatement('Jul,1' + ' '.repeat(80000) + 'x')
  readStatement('Jul,1' + '\n'.repeat(80000) + 'x')
  assert.ok(performance.now() - began < 1500)
})
test('V06 an extra or repeated row is named once and the other months are still read', () => {
  const good = sample.map(
    (r, i) => ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i] + ',' + r.join(','),
  )
  const at = (i, ...x) => [...good.slice(0, i), ...x, ...good.slice(i)]
  const told = l => {
    const r = readStatement(l.join('\n'))
    assert.equal(r.rows, null)
    return r.errors.map(e => [e.line, e.month, e.problem])
  }
  assert.deepEqual(told(at(3, good[2])), [[4, 'Sep', 'This month is also on row 3.']])
  assert.deepEqual(told([...good, good[0]]), [[7, 'Jul', 'This month is also on row 1.']])
  assert.deepEqual(told(at(2, 'Total,1,1,1,1,1,1,1')), [
    [3, 'Name', 'Expected a month from Jul to Dec but found “Total”.'],
  ])
  const short = [...good]
  short[1] = 'Aug,5.7m,0,0,0,0,1,0'
  assert.match(readStatement(short.join('\n')).errors[0].fix, /such as 5700000/)
})
test('V06 rows in the wrong place are moved, never deleted', () => {
  const names = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const good = sample.map((r, i) => names[i] + ',' + r.join(','))
  const read = l => readStatement(l.join('\n'))
  const orders = x =>
    x.length < 2
      ? [x]
      : x.flatMap((y, i) => orders(x.filter((_, k) => k !== i)).map(z => [y, ...z]))
  const sort = l =>
    [...l].sort((a, b) => names.indexOf(a.slice(0, 3)) - names.indexOf(b.slice(0, 3)))
  for (const list of orders(good)) {
    const { rows, errors } = read(list)
    if (rows) {
      assert.deepEqual(list, good)
      continue
    }
    assert.ok(
      errors.every(e => /out of order/.test(e.problem) && /^Move it/.test(e.fix)),
      list.map(x => x.slice(0, 3)).join(),
    )
    // Moving only the named rows is enough: the others already follow each other.
    const stay = list.filter((_, i) => !errors.some(e => e.line === i + 1))
    assert.deepEqual(stay, sort(stay))
  }
  // A month repeated anywhere: either copy can go, and what is left can be put in order.
  for (let m = 0; m < 6; m++)
    for (let at = 0; at < 7; at++) {
      const list = [...good.slice(0, at), good[m], ...good.slice(at)]
      const { errors } = read(list)
      const two = list.flatMap((x, i) => (x === good[m] ? [i + 1] : []))
      assert.deepEqual(
        errors.map(e => [e.line, e.month, e.problem]),
        [[two[1], names[m], `This month is also on row ${two[0]}.`]],
      )
      for (const n of two) {
        const r = read(list.filter((_, i) => i !== n - 1))
        assert.ok(r.rows || r.errors.every(e => /^Move it/.test(e.fix)))
      }
    }
  assert.equal(
    read([...good, good[2], good[2]]).errors[0].problem,
    'This month is also on rows 3 and 7.',
  )
  assert.deepEqual(
    read(['', 'Month,Gross', ...good]).errors.map(e => [e.line, e.fix]),
    [
      [1, 'Delete it.'],
      [2, 'Delete it.'],
    ],
  )
  // Dates or bare figures in place of a month name get the name to write.
  for (const f of [
    (x, i) => `2026-${String(i + 7).padStart(2, '0')},` + x.slice(4),
    x => x.slice(4),
  ]) {
    const { errors } = read(good.map(f))
    assert.equal(errors.length, 6)
    for (const e of errors)
      assert.match(
        e.fix,
        /^(Change that to|Start it with) the month it is for, such as Jul(\.|, and a comma\.) If it is for none of them, delete the row\.$/,
      )
  }
})
test('V06 following the row advice never loses a month or saves wrong figures', () => {
  // Each row knows the month it is really for and whether its figures are right. An owner follows every message to the letter.
  const names = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const starts = y => names.indexOf(y.t.trim().slice(0, 3))
  const right = m => ({ m, ok: true, t: names[m] + ',' + sample[m].join(',') })
  let x = 7
  const rnd = n => ((x = (x * 1103515245 + 12345) % 2147483648) >>> 8) % n
  const label = (y, s) => ({ ...y, t: s + y.t.slice(y.t.indexOf(',') + (s ? 0 : 1)) })
  const faults = [
    r => {
      const a = rnd(r.length)
      const b = rnd(r.length)
      ;[r[a], r[b]] = [r[b], r[a]]
    },
    r => r.splice(rnd(r.length), 1),
    r => r.splice(rnd(r.length + 1), 0, { t: '' }),
    r => r.push({ t: 'Total,34000000,1,1,1,1,18000000,1' }),
    r => r.unshift({ t: 'Jun,5000000,0,0,0,0,3000000,0' }),
    r => {
      const i = rnd(r.length)
      if (r[i].m >= 0 && starts(r[i]) >= 0) r[i] = label(r[i], names[rnd(6)])
    },
    r => {
      const i = rnd(r.length)
      if (r[i].m >= 0 && starts(r[i]) >= 0) r[i] = label(r[i], '2026-' + (r[i].m + 7))
    },
    r => {
      const i = rnd(r.length)
      if (r[i].m >= 0 && starts(r[i]) >= 0) r[i] = label(r[i], '')
    },
    r => {
      const y = r[rnd(r.length)]
      if (y.m >= 0)
        r.splice(rnd(r.length + 1), 0, { ...y, ok: false, t: y.t.replace(/\d+$/, '777') })
    },
    r => {
      const y = r[rnd(r.length)]
      if (y.m >= 0) r.splice(rnd(r.length + 1), 0, { ...y })
    },
    // The figures alone, pasted with tabs, semicolons or spaces between them.
    r => {
      const i = rnd(r.length)
      if (r[i].m >= 0 && starts(r[i]) >= 0)
        r[i] = { ...r[i], t: r[i].t.slice(4).replaceAll(',', ['\t', ';', ' '][rnd(3)]) }
    },
  ]
  const name = y => ({
    ...y,
    t: names[y.m] + ',' + y.t.replace(/^[^,]*,/, z => (/^\d{5,},$/.test(z) ? z : '')),
  })
  for (let n = 0; n < 6000; n++) {
    let r = names.map((_, m) => right(m))
    for (let k = 0; k < 1 + (n % 3); k++) faults[rnd(faults.length)](r)
    // Two months under each other's names cannot be told apart, so such a statement is left out.
    const known = r.filter(y => y.m >= 0)
    if (
      names.some((_, m) => {
        const at = known.filter(y => starts(y) === m)
        return at.length === 1 && (at[0].m !== m || !at[0].ok)
      })
    )
      continue
    const start = r.map(y => y.t.slice(0, 16)).join(' | ')
    const held = new Set(known.filter(y => y.ok).map(y => y.m))
    let step = 0
    let done
    for (; step < 30 && !done; step++) {
      while (r.length && !r.at(-1).t) r.pop()
      const {
        rows,
        errors: [e],
      } = readStatement(r.map(y => y.t).join('\n'))
      if (rows) {
        assert.deepEqual(rows, sample, start)
        done = true
        break
      }
      const i = e.line - 1
      const y = r[i]
      const m = names.indexOf(e.month)
      if (/^Delete it/.test(e.fix)) {
        assert.ok(!(y.m >= 0))
        r.splice(i, 1)
      } else if (e.month === 'Name') {
        if (y.m >= 0) r[i] = name(y)
        else r.splice(i, 1)
      } else if (/also on/.test(e.problem)) {
        const same = r.filter(z => starts(z) === m)
        const other = same.find(z => z.m !== m)
        if (other) r[r.indexOf(other)] = name(other)
        else {
          const keep = same.find(z => z.ok) || same[0]
          r = r.filter(z => z === keep || !same.includes(z))
        }
      } else if (/^Add/.test(e.fix))
        r.splice(
          +e.fix.match(/above row (\d+)/)?.[1] - 1 || (/above row 1\./.test(e.fix) ? 0 : r.length),
          0,
          right(m),
        )
      else if (/commas alone/.test(e.problem))
        r[i] = { ...y, t: y.t.slice(0, 4) + y.t.slice(4).replace(/[\t; ]+/g, ',') }
      else if (/^Move/.test(e.fix)) {
        r.splice(i, 1)
        const a = e.fix.match(/(above|below|between) (\w+)/)
        const at = r.findIndex(z => starts(z) === names.indexOf(a[2]))
        r.splice(at + (a[1] !== 'above'), 0, y)
      } else assert.fail(start + ' >> ' + e.problem + ' ' + e.fix)
      for (const z of held)
        assert.ok(
          r.some(y => y.m === z && y.ok),
          `${start} >> row ${e.line} ${e.problem} ${e.fix}`,
        )
    }
    assert.ok(done, start)
  }
})
test('V01 a typed email address or long number is refused in every free text', () => {
  const s = seed('review')
  const no = /Use invented details only/
  for (const reason of [
    'Write to ada@shop.example',
    'Call 0803 123 4567 today',
    'Account 0123456789',
    'Pay 0803-123-4567',
    'Call (0803) 123 4567',
    '0803.123.4567',
    '0803/123/4567',
    '+234 (0) 803 123 4567',
    '4111.1111.1111.1111',
    'ada @ example.com please',
    'ada(at)example.com',
    '0123 456 789',
    '0803,123,4567',
    '0803:123:4567',
    '0803\u200b123\u200b4567',
    '+234 803 123 4567',
    '4111 1111 1111 1111',
    '０８０３１２３４５６７',
    '0803\u00a0123\u00a04567',
  ])
    assert.throws(() => edit(s, 'cedar', 'request', { reason }), no, reason)
  for (const reason of [
    'Send invoice 2027-014 for ₦2,000,000',
    'Missed on 2027-01-31 2027-03-02',
    'Due 31/01/2027 and 2/3/2027 at 12:30',
    '₦2,000,000 and ₦2,180,000.00',
    'I paid 31.01.2027 - 02.03.2027, both missing',
    'Paid 60000.00 666666.67 on 31/01/2027',
    '2027/01/31 2027/03/02',
    '31/01/27 02/03/27',
    'Sales 5 300 000 - 3 000 000',
    '50 bags @ 12000. Thanks',
    '0, 100,000, 200,000 and 0.50',
    'DEMO-0048 200000',
    'Cartons by month: 12/15/18/20/22/25',
    'Paid 2.000.000 (2027)',
    '2027/01/15 - 100000',
    'Ref 20270115/001',
    'Deliveries at 08:00, 11:00, 14:00 and 17:00',
    'Deliver between 08:00-10:00, 14:00-16:00',
    'Shop opens 08:00 - 17:00, 09:00 - 14:00 on Saturday',
    'Open 0800-1700, 0900-1400',
    'Where is invoice 001-2027-015?',
    'LPO 0012-2027-09',
    'Sales by week 1200,1300,1400,1500',
    'Sales by week 3500,4200,3900,4100',
    '5000,5000,5000,5000 each week',
  ])
    edit(s, 'cedar', 'request', { reason })
  for (const ref of ['REC-20270302-01', 'REC-101'])
    edit(seed('active'), 'sme', 'payment', { ref, amount: 100 })
})
test('V02 one lender can still reply while the other lender’s quote is on hold', () => {
  let s = edit(seed('review'), 'cedar', 'offer', { bps: 900, reason: 'Checked records' })
  s = edit(s, 'ops', 'access', { user: 'cedar', pause: true })
  const c = choices(project(s, 'sme'))
  assert.deepEqual([c.state, c.held, c.waiting], ['waiting', ['cedar'], ['grove']])
})
test('V02 saving the same figures again never tells a lender that the order changed', () => {
  const s = seed('offers')
  const same = s.case.order
  assert.throws(() => edit(s, 'sme', 'estimate', same), /already saved/)
  assert.equal(
    edit(s, 'sme', 'estimate', { ...same, sales: same.sales + 100 }).case.inputs,
    s.case.inputs + 1,
  )
})
test('V07 a returned order keeps its figures for the owner alone', () => {
  let s = edit(seed('draft'), 'sme', 'apply', {
    purpose: 'Restock lamps',
    amount: naira(1.5e6),
    selected: ['grove'],
    consent: true,
    sales: naira(1.9e6),
    costs: naira(5e4),
    saleDay: 60,
  })
  s = edit(s, 'ops', 'return', { reason: 'Check the shop name' })
  assert.deepEqual(project(s, 'sme').tickets.at(-1).file, {
    amount: naira(1.5e6),
    purpose: 'Restock lamps',
    sales: naira(1.9e6),
    costs: naira(5e4),
    saleDay: 60,
    selected: ['grove'],
    reg: 'DEMO-2048',
    shop: 'Wuse Stockroom',
  })
  for (const k of ['ops', 'cedar', 'grove', 'fund'])
    assert.ok(!JSON.stringify(project(s, k)).includes('Restock lamps'), k)
})

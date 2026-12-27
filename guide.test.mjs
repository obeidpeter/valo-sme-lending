import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seed, change, project, stages, users } from './engine.mjs'
import { next, firstTicket, ticketSteps, ticketTurn } from './ui/guide.mjs'
// Operations acts as its first handler here, unless a test names the seat.
const edit = (s, actor, action, args = {}) => change(s, actor, { action, ...args }, null, 0)
const see = (s, r) => next(project(s, r))
test('V05 every role has exactly one next action or one waiting reason in every sample state', () => {
  const extra = {
    verification: edit(seed('draft'), 'sme', 'apply', {
      purpose: 'Restock',
      amount: 2e8,
      selected: ['cedar', 'grove'],
      consent: true,
    }),
    declined: edit(
      edit(seed('offers'), 'cedar', 'decline', { reason: 'Too thin' }),
      'grove',
      'decline',
      { reason: 'Too thin' },
    ),
    paused: edit(seed('offers'), 'ops', 'access', { user: 'cedar', pause: true }),
    question: edit(seed('review'), 'cedar', 'request', { reason: 'Which supplier?' }),
    defaulted: edit(seed('late'), 'cedar', 'default', { reason: 'Late' }),
  }
  extra.written = edit(extra.defaulted, 'ops', 'writeoff')
  for (const [label, s] of [...stages.map(x => [x, seed(x)]), ...Object.entries(extra)])
    for (const r of Object.keys(users)) {
      const n = see(s, r)
      const at = label + ' ' + r
      assert.ok(n.who && n.title && n.text && n.state, at)
      assert.equal(n.wait, !n.go, at)
      assert.equal(!!n.label, !!n.go, at)
      assert.doesNotMatch(n.text + n.title, /undefined|NaN|null/, at)
      if (r === 'fund') assert.doesNotMatch(JSON.stringify(n), /Wuse|Ada|Cedar|Grove/, at)
    }
})
test('V05 named states route each role to the right place', () => {
  const cases = [
    ['draft', 'sme', 'apply'],
    ['offers', 'sme', 'loan'],
    ['review', 'cedar', 'evidence'],
    ['accepted', 'cedar', 'releases'],
    ['accepted', 'sme', null],
    ['late', 'sme', 'payments'],
    ['late', 'fund', 'exposure'],
    ['late', 'cedar', 'collections'],
    ['dispute', 'ops', 'complaints/7'],
    ['settled', 'sme', 'payments'],
    ['active', 'ops', null],
  ]
  for (const [stage, r, go] of cases) assert.equal(see(seed(stage), r).go, go, stage + ' ' + r)
  assert.equal(see(seed('late'), 'sme').title, 'Two missed payments')
  assert.equal(see(seed('late'), 'fund').title, 'One loan is 91 days overdue')
  let s = seed('offers')
  s = edit(s, 'sme', 'estimate', { sales: 25e7, costs: 8e6, saleDay: 20 })
  assert.equal(see(s, 'cedar').state, 'changed')
  const zero = edit(seed('draft'), 'sme', 'statement', {
    rows: Array.from({ length: 6 }, () => [0, 0, 0, 0, 0, 10, 0]),
  })
  assert.equal(see(zero, 'sme').state, 'blocked')
})

test('V05 Operations is told when a paused owner holds up the order', () => {
  const pause = (s, user) => edit(s, 'ops', 'access', { user, pause: true })
  for (const stage of ['offers', 'active']) {
    const n = see(pause(seed(stage), 'sme'), 'ops')
    assert.equal(n.state, 'paused', stage)
    assert.equal(n.go, 'access')
    assert.match(n.text, /Wuse Stockroom|cannot act/)
  }
  assert.notEqual(see(pause(seed('accepted'), 'sme'), 'ops').state, 'paused') // Cedar acts next, so nothing waits for the owner.
})
test('V05 while the owner is paused, every role that waits for the owner waits for Operations', () => {
  const pause = s => edit(s, 'ops', 'access', { user: 'sme', pause: true })
  for (const s of [
    seed('offers'),
    seed('active'),
    edit(seed('review'), 'cedar', 'request', { reason: 'Who is the supplier?' }),
  ]) {
    assert.equal(see(s, 'cedar').who, 'The owner')
    const p = pause(s)
    for (const role of ['cedar', ...(s.case.chosen ? [] : ['fund'])])
      assert.equal(see(p, role).who, 'Operations', role)
    assert.match(see(p, 'cedar').text, /restore the buyer’s access/)
    assert.equal(see(p, 'ops').state, 'paused')
  }
})
test('S04 Operations sees the account of an owner who joined by invitation', () => {
  const s = project(edit(seed('offers'), 'ops', 'access', { user: 'sme', pause: true }), 'ops')
  assert.match(next({ ...s, owner: 'sme' }).text, /^Ada Okoro/)
  assert.match(next(s).text, /^Ada Okoro/)
  assert.match(next({ ...s, owner: 'pilot-one' }).text, /^Owner account pilot-one/)
  assert.match(next({ ...s, owner: null }).text, /^The owner cannot act/)
})
test('V12 the first ticket is one that still needs a reply', () => {
  const t = (status, owner = null) => ({ status, owner, kind: 'other', checks: {} })
  assert.equal(firstTicket([t('Resolved'), t('Answered'), t('Open')]), 2)
  assert.equal(firstTicket([t('Resolved'), t('Answered')]), 1)
  assert.equal(firstTicket([t('Resolved')]), -1)
  assert.equal(firstTicket([]), -1)
  // A ticket the other handler holds comes after any ticket this handler can move.
  const [one, two] = ['Operations · 01', 'Operations · 02']
  const list = [t('Assigned', two), t('Answered', one), t('Open'), t('Resolved', one)]
  assert.equal(firstTicket(list, { seat: 0 }), 2)
  assert.equal(firstTicket(list, { seat: 1 }), 0)
  assert.equal(firstTicket([t('Assigned', two), t('Answered', one)], { seat: 0 }), 1)
  assert.equal(firstTicket([t('Assigned', two), t('Answered', two)], { seat: 0 }), 0)
})
test('V12 each handler is told whose step a ticket waits for', () => {
  const [one, two] = ['Operations · 01', 'Operations · 02']
  const as = (s, seat) => next({ ...project(s, 'ops'), seat })
  const step = (s, action, args, seat = 0) =>
    change(s, 'ops', { action, id: 0, ...args }, null, seat)
  let s = step(seed('dispute'), 'acknowledge')
  // Nobody holds it yet: both handlers can start.
  for (const seat of [0, 1]) assert.equal(as(s, seat).who, 'You')
  s = step(s, 'assign', { owner: one })
  assert.deepEqual([as(s, 0).who, as(s, 0).wait], ['You', false])
  assert.deepEqual([as(s, 1).who, as(s, 1).wait, as(s, 1).go], [one, true, null])
  assert.match(as(s, 1).text, /^Operations · 01 holds Ticket 007 and takes the next step\.$/)
  s = step(step(s, 'investigate', { step: 'journal' }), 'investigate', { step: 'receipt' })
  // The second review swaps the turn: the holder waits and the other handler acts.
  assert.deepEqual([as(s, 0).who, as(s, 0).wait], [two, true])
  assert.match(as(s, 0).text, /Operations · 02 must record the second review/)
  assert.deepEqual([as(s, 1).who, as(s, 1).go], ['You', 'complaints/7'])
  assert.match(as(s, 1).title, /second review/)
  // A reply sent while the checks are under way does not turn the next step into closing.
  let early = step(step(seed('dispute'), 'acknowledge'), 'assign', { owner: one })
  early = step(early, 'respond', { answer: 'We are checking' })
  assert.match(as(early, 0).title, /needs matching/)
  early = step(step(early, 'investigate', { step: 'journal' }), 'investigate', { step: 'receipt' })
  assert.match(as(early, 0).title, /waits for its second review/)
  early = step(early, 'investigate', { step: 'second' }, 1)
  assert.match(as(early, 0).title, /Close the ticket/)
  // A question with no payment in it has nothing to check, so a sent reply only needs closing.
  const asked = change(seed('offers'), 'sme', {
    action: 'ticket',
    kind: 'other',
    text: 'A question',
  })
  const told = step(step(step(asked, 'acknowledge'), 'assign', { owner: one }), 'respond', {
    answer: 'An answer',
  })
  assert.match(as(told, 0).title, /Close the ticket/)
  s = step(s, 'investigate', { step: 'second' }, 1)
  assert.deepEqual([as(s, 0).who, as(s, 1).who], ['You', one])
  // A case saved before each handler had an account: its check and review name nobody, so the steps start
  // again at the journal check, with the handler and not with the reviewer.
  const older = structuredClone(s)
  delete older.tickets[0].checks.by
  for (const row of older.tickets[0].log) delete row.by
  assert.deepEqual(
    ticketSteps(older.tickets[0], older.case.receipts)
      .filter(x => !x[1])
      .map(x => x[0]),
    ['journal', 'second', 'reply', 'resolve'],
  )
  assert.deepEqual(ticketTurn(older.tickets[0], older.case.receipts), { key: 'journal', who: one })
  assert.deepEqual([as(older, 0).who, as(older, 0).title], ['You', 'A payment needs matching'])
  assert.deepEqual([as(older, 1).who, as(older, 1).wait], [one, true])
  // A view without a seat is the first handler, as before there were two.
  assert.equal(next(project(s, 'ops')).who, 'You')
})
test('V05 the guide names the right work after a pause, a reply and a full recovery', () => {
  let s = seed('review')
  for (const user of ['cedar', 'grove']) s = edit(s, 'ops', 'access', { user, pause: true })
  assert.equal(see(s, 'sme').who, 'Operations')
  assert.match(see(s, 'sme').text, /Cedar Finance and Grove Credit cannot act/)
  s = edit(seed('late'), 'sme', 'ticket', { kind: 'other', text: 'When is this due?' })
  s = edit(edit(s, 'ops', 'acknowledge', { id: 0 }), 'ops', 'assign', {
    id: 0,
    owner: 'Operations · 01',
  })
  s = edit(s, 'ops', 'respond', { id: 0, answer: 'It was due in March' })
  assert.match(see(s, 'ops').title, /Close the ticket/)
  s = edit(s, 'sme', 'ticket', {
    kind: 'payment',
    text: 'Missing payment',
    ref: 'REF-9',
    amount: 1000,
  })
  assert.equal(see(s, 'ops').title, 'A payment needs matching')
  s = edit(edit(seed('late'), 'cedar', 'default', { reason: 'No reply' }), 'ops', 'writeoff')
  assert.equal(see(s, 'fund').state, 'written')
  s = edit(s, 'ops', 'payment', { ref: 'REC-ALL', amount: project(s, 'ops').stats.outstanding })
  assert.equal(see(s, 'fund').state, 'settled')
  assert.equal(project(s, 'fund').stats.claim, 0)
})

test('V05 a paused lender is never named as the one who acts next', () => {
  const pause = (s, user) => edit(s, 'ops', 'access', { user, pause: true })
  let s = pause(seed('accepted'), 'cedar')
  assert.deepEqual([see(s, 'sme').who, see(s, 'sme').state], ['Operations', 'paused-release'])
  assert.deepEqual([see(s, 'ops').who, see(s, 'ops').go], ['You', 'access'])
  s = pause(seed('late'), 'cedar')
  assert.equal(see(s, 'ops').state, 'paused')
  s = pause(seed('review'), 'cedar')
  assert.equal(see(s, 'ops').state, 'offers')
  s = pause(s, 'grove')
  assert.match(see(s, 'ops').text, /Cedar Finance and Grove Credit cannot act/)
  s = edit(edit(seed('review'), 'cedar', 'decline', { reason: 'Too thin' }), 'grove', 'decline', {
    reason: 'Too thin',
  })
  assert.equal(see(s, 'ops').who, 'The owner')
  assert.equal(see(pause(s, 'cedar'), 'ops').state, 'declined')
})

// Found by independent review of the finished screens, 27 December 2026.
test('V05 every dashboard names the person who really acts next', () => {
  const who = (s, ...roles) => roles.map(r => see(s, r).who)
  const pause = (s, user) => edit(s, 'ops', 'access', { user, pause: true })
  let s = seed('draft')
  assert.deepEqual(who(s, 'cedar', 'grove', 'fund', 'ops'), Array(4).fill('The owner'))
  s = edit(s, 'sme', 'apply', { selected: ['cedar'], purpose: 'Stock', amount: 2e8, consent: true })
  assert.deepEqual(who(s, 'sme', 'cedar', 'fund', 'ops'), [
    'Operations',
    'Operations',
    'Operations',
    'You',
  ])
  assert.equal(see(s, 'grove').who, 'The owner') // it was never asked, and learns nothing about the check
  s = seed('review')
  assert.deepEqual(who(s, 'fund', 'ops'), ['The lender', 'Cedar Finance and Grove Credit'])
  s = edit(s, 'cedar', 'offer', { bps: 900, reason: 'Fine' })
  assert.deepEqual(who(s, 'fund', 'ops'), ['The owner', 'The owner'])
  s = seed('offers')
  assert.deepEqual(who(s, 'fund', 'ops'), ['The owner', 'The owner'])
  for (const stage of ['accepted', 'late', 'settled'])
    assert.deepEqual(
      [see(seed(stage), 'grove').who, see(seed(stage), 'grove').state],
      ['No one', 'closed'],
      stage,
    )
  assert.equal(see(pause(seed('accepted'), 'cedar'), 'fund').who, 'Operations')
  // A question that only a paused lender can use is not the owner's next action.
  s = edit(seed('review'), 'cedar', 'request', { reason: 'Who is the supplier?' })
  assert.equal(see(s, 'sme').state, 'question')
  assert.equal(see(s, 'ops').who, 'The owner')
  s = pause(s, 'cedar')
  assert.equal(see(s, 'sme').state, 'waiting')
  assert.equal(see(s, 'sme').who, 'Grove Credit')
  s = edit(edit(seed('late'), 'cedar', 'default', { reason: 'No reply' }), 'ops', 'writeoff')
  assert.deepEqual([see(s, 'ops').state, see(s, 'ops').who], ['written', 'The owner'])
})
test('V05 a quote on hold is mentioned while another lender can still reply', () => {
  let s = change(seed('review'), 'cedar', { action: 'offer', bps: 900, reason: 'Checked records' })
  s = edit(s, 'ops', 'access', { user: 'cedar', pause: true })
  assert.match(see(s, 'sme').text, /Grove.*Cedar Finance is paused, so that quote is on hold/)
  assert.match(see(s, 'ops').text, /Cedar Finance is paused, so its reply is on hold/)
})
test('V05 a lender with no review is not told that the order changed', () => {
  const s = seed('offers')
  s.case.reviews = []
  assert.equal(see(s, 'cedar').state, 'offers')
})

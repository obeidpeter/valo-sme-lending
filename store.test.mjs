import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seed, change } from './engine.mjs'
import { createStore, KEY, OLD, CLEARED } from './ui/store.mjs'
const area = () => {
  const m = new Map()
  return {
    m,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: k => void m.delete(k),
  }
}
const denied = () => {
  const no = () => {
    throw Error('denied')
  }
  return { getItem: no, setItem: no, removeItem: no }
}
const take = s => change(s, 'sme', { action: 'accept', bank: 'cedar', revision: 4, confirm: true })
test('V14 an older tab can never undo an acceptance, five times', () => {
  for (let i = 0; i < 5; i++) {
    const local = area()
    const told = []
    const a = createStore({ session: area(), local })
    a.remember(true)
    a.create('tour', { full: seed('offers') })
    const b = createStore({ session: area(), local, tell: x => told.push(x) })
    assert.equal(b.read('tour').case.chosen, undefined)
    a.commit('tour', take(a.read('tour')))
    const before = local.getItem(KEY)
    assert.throws(
      () =>
        b.commit(
          'tour',
          change(b.read('tour'), 'sme', {
            action: 'accept',
            bank: 'grove',
            revision: 5,
            confirm: true,
          }),
        ),
      /another tab/,
    )
    assert.equal(b.stale, true)
    assert.deepEqual(told, ['conflict'])
    assert.throws(() => b.commit('tour', b.read('tour')), /another tab/)
    assert.equal(local.getItem(KEY), before)
    b.reload()
    assert.equal(b.read('tour').case.chosen, 'cedar')
    b.commit('tour', change(b.read('tour'), 'cedar', { action: 'release' }))
    assert.equal(JSON.parse(local.getItem(KEY)).slots.tour.full.case.funded, true)
  }
})
test('V14 a storage event makes the other tab read-only before it acts', () => {
  const local = area()
  const a = createStore({ session: area(), local })
  a.remember(true)
  a.create('tour', { full: seed('offers') })
  const b = createStore({ session: area(), local })
  assert.equal(b.changed('tour'), false)
  a.commit('tour', take(a.read('tour')))
  assert.equal(b.changed('tour'), true)
  assert.throws(() => b.commit('tour', {}), /another tab/)
  const c = createStore({ session: area(), local })
  a.clear()
  assert.equal(c.changed('tour', true), true)
})
test('V04 a return visit keeps the role that opened the example, and never its case data', () => {
  const local = area()
  const a = createStore({ session: area(), local })
  a.remember(true)
  a.create('tour', { full: seed('offers'), profile: { stage: 'offers' } })
  const before = JSON.parse(local.getItem(KEY)).slots.tour
  a.opened('tour', 'cedar')
  const b = createStore({ session: area(), local })
  assert.deepEqual(b.profile('tour'), { stage: 'offers', role: 'cedar' })
  const after = JSON.parse(local.getItem(KEY)).slots.tour
  assert.equal(after.rev, before.rev)
  assert.deepEqual(after.full, before.full)
  // A tab with an older copy changes nothing.
  b.commit('tour', take(b.read('tour')))
  const saved = local.getItem(KEY)
  a.opened('tour', 'grove')
  assert.equal(local.getItem(KEY), saved)
})
test('V14 a return visit to Operations keeps the handler who left, and no other role carries one', () => {
  const local = area()
  const a = createStore({ session: area(), local })
  a.remember(true)
  a.create('tour', { full: seed('dispute'), profile: { stage: 'dispute' } })
  const read = () => createStore({ session: area(), local }).profile('tour')
  a.opened('tour', 'ops')
  assert.deepEqual(read(), { stage: 'dispute', role: 'ops' })
  a.opened('tour', 'ops', 1)
  assert.deepEqual(read(), { stage: 'dispute', role: 'ops', seat: 1 })
  // The same handler again writes nothing.
  const saved = local.getItem(KEY)
  a.opened('tour', 'ops', 1)
  assert.equal(local.getItem(KEY), saved)
  a.opened('tour', 'ops', 0)
  assert.deepEqual(read(), { stage: 'dispute', role: 'ops' })
  a.opened('tour', 'ops', 1)
  a.opened('tour', 'fund')
  assert.deepEqual(read(), { stage: 'dispute', role: 'fund' })
})
test('V14 the clear page can list a copy that another tab saved', () => {
  const local = area()
  const a = createStore({ session: area(), local })
  const b = createStore({ session: area(), local })
  a.create('tour', { full: seed('offers') })
  b.create('tour', { full: seed('late') })
  a.remember(true)
  assert.deepEqual(
    a.all().map(x => [x.id, !!x.device]),
    [['tour', false]],
  )
  assert.deepEqual(
    b.all().map(x => [x.id, !!x.device, x.full.day]),
    [
      ['tour', false, 151],
      ['tour', true, 0],
    ],
  )
})
test('V14 a damaged example counts as nothing saved', () => {
  for (const full of [
    null,
    {},
    { paused: [], tickets: [] },
    { ...seed('late'), tickets: [null] },
    { ...seed('offers'), audit: undefined },
    { ...seed('offers'), case: {} },
    { ...seed('offers'), day: '0' },
    { ...seed('offers'), org: { ...seed('offers').org, name: '<img src=x>' } },
    { ...seed('accepted'), case: { ...seed('accepted').case, offers: {} } },
    { ...seed('offers'), case: { ...seed('offers').case, amount: 1.5 } },
    { ...seed('offers'), selected: 'cedar' },
  ]) {
    const local = area()
    local.setItem(
      KEY,
      JSON.stringify({
        format: 3,
        slots: { tour: { rev: '5-abc', full }, good: { rev: '1-a', full: seed('late') } },
      }),
    )
    const s = createStore({ session: area(), local })
    assert.equal(s.has('tour'), false)
    assert.equal(s.has('good'), true)
  }
})
test('V14 examples stay in the tab unless the visitor opts in', () => {
  const local = area()
  const session = area()
  const s = createStore({ session, local })
  s.create('tour', { full: seed() })
  assert.equal(s.status, 'tab')
  assert.equal(local.m.size, 0)
  assert.equal(createStore({ session, local }).read('tour').version, seed().version)
  s.remember(true)
  assert.equal(s.status, 'saved')
  assert.equal(local.m.size, 1)
  assert.equal(session.m.size, 0)
  s.leave()
  assert.equal(createStore({ session: area(), local }).has('tour'), true)
  s.remember(false)
  assert.equal(local.m.size, 0)
  assert.equal(session.m.size, 1)
  s.leave()
  assert.equal(session.m.size, 0)
  assert.equal(s.has('tour'), false)
})
test('V14 blocked storage warns, keeps working in memory and never claims to save', () => {
  const told = []
  const s = createStore({ session: denied(), local: denied(), tell: x => told.push(x) })
  assert.equal(s.status, 'blocked')
  s.create('tour', { full: seed() })
  assert.ok(told.includes('blocked'))
  s.commit('tour', take(s.read('tour')))
  assert.equal(s.read('tour').case.chosen, 'cedar')
  assert.throws(() => s.remember(true), /blocked saving/)
  assert.equal(s.remembered, false)
  assert.deepEqual(s.clear(), ['this tab', 'this browser'])
  const full = area()
  full.setItem = () => {
    throw Error('quota')
  }
  const q = createStore({ session: area(), local: full })
  q.create('tour', { full: seed() })
  assert.throws(() => q.remember(true), /blocked saving/)
  assert.equal(q.status, 'blocked')
})
test('V04 one press creates one profile and saved examples stay separate', () => {
  const s = createStore({ session: area(), local: area() })
  s.create('tour', { full: seed('offers') })
  s.create('p-1', { full: seed('draft'), profile: { name: 'Ada' } })
  s.create('p-1', { full: seed('late'), profile: { name: 'Other' } })
  assert.equal(s.list().length, 2)
  assert.equal(s.profile('p-1').name, 'Ada')
  assert.equal(s.read('p-1').case, null)
  s.commit('tour', take(s.read('tour')))
  assert.equal(s.read('p-1').case, null)
})
test('V14 two tabs can save different examples without losing either', () => {
  const local = area()
  const a = createStore({ session: area(), local })
  a.remember(true)
  a.create('tour', { full: seed() })
  const b = createStore({ session: area(), local })
  b.create('p-2', { full: seed('draft'), profile: { name: 'Ada' } })
  a.commit('tour', take(a.read('tour')))
  b.commit('p-2', b.read('p-2'))
  const c = createStore({ session: area(), local })
  assert.equal(c.read('tour').case.chosen, 'cedar')
  assert.equal(c.has('p-2'), true)
})
test('V14 clearing removes the earlier edition too, and damaged data is ignored', () => {
  const local = area()
  local.setItem(OLD[0], '{}')
  local.setItem(KEY, '{broken')
  const s = createStore({ session: area(), local })
  assert.equal(s.remembered, false)
  assert.deepEqual(s.clear(), [])
  assert.equal(local.m.size, 0)
})

// Found by independent review of the saved state, 26 December 2026. Each one failed before its fix.
const grove = s => change(s, 'sme', { action: 'accept', bank: 'grove', revision: 5, confirm: true })
const kept = local => {
  const s = createStore({ session: area(), local })
  s.remember(true)
  return s
}
const onDisk = (local, id = 'tour') => JSON.parse(local.getItem(KEY)).slots[id]?.full.case?.chosen
test('V14 opening an example another tab already saved never replaces its decision', () => {
  const local = area()
  const a = kept(local)
  const b = createStore({ session: area(), local })
  a.create('tour', { full: seed('offers') })
  a.commit('tour', take(a.read('tour')))
  b.create('tour', { full: seed('offers') })
  assert.equal(onDisk(local), 'cedar')
  assert.equal(b.read('tour').case.chosen, 'cedar')
})
test('V14 Remember never replaces an example that another tab saved', () => {
  const local = area()
  const b = createStore({ session: area(), local })
  b.create('tour', { full: seed('offers') })
  b.commit('tour', grove(b.read('tour')))
  const a = kept(local)
  a.create('tour', { full: seed('offers') })
  a.commit('tour', take(a.read('tour')))
  assert.throws(() => b.remember(true), /Nothing was replaced/)
  assert.equal(onDisk(local), 'cedar')
  assert.equal(b.status, 'tab')
  assert.equal(b.read('tour').case.chosen, 'grove')
  a.commit('tour', change(a.read('tour'), 'cedar', { action: 'release' }))
})
test('V14 after a refused device write a tab never writes there again', () => {
  const local = area()
  const a = kept(local)
  a.create('tour', { full: seed('offers') })
  const b = createStore({ session: area(), local })
  const set = local.setItem
  local.setItem = () => {
    throw Error('quota')
  }
  a.commit('tour', grove(a.read('tour')))
  local.setItem = set
  assert.equal(a.status, 'blocked')
  assert.equal(a.read('tour').case.chosen, 'grove')
  b.commit('tour', take(b.read('tour')))
  a.commit('tour', change(a.read('tour'), 'grove', { action: 'release' }))
  assert.equal(onDisk(local), 'cedar')
  local.setItem = () => {
    throw Error('quota')
  }
  const c = createStore({ session: area(), local: area() })
  c.create('p-1', { full: seed() })
  c.remember(true)
  assert.equal(c.status, 'saved')
})
test('V14 an older tab that stops saving takes the newest decision with it', () => {
  const local = area()
  const a = kept(local)
  a.create('tour', { full: seed('offers') })
  a.create('p-1', { full: seed('late') })
  const b = createStore({ session: area(), local })
  b.commit('tour', take(b.read('tour')))
  assert.equal(a.changed('tour'), true)
  a.remember(false)
  assert.equal(local.getItem(KEY), null)
  assert.equal(a.read('tour').case.chosen, 'cedar')
  assert.equal(a.stale, false)
  // The deciding tab keeps its own copy and says it is no longer saved.
  assert.equal(b.changed('tour'), false)
  assert.equal(b.status, 'tab')
  b.reload()
  assert.equal(b.read('tour').case.chosen, 'cedar')
  assert.ok(b.has('p-1'))
})
test('V14 a refresh keeps the example of a tab that did not opt in', () => {
  const local = area()
  const session = area()
  const b = createStore({ session, local })
  b.create('tour', { full: seed('settled') })
  const a = kept(local)
  a.create('tour', { full: seed('offers') })
  const again = createStore({ session, local })
  assert.equal(again.status, 'tab')
  assert.equal(again.read('tour').version, seed('settled').version)
  again.reload()
  assert.equal(again.read('tour').version, seed('settled').version)
})
test('V14 cleared examples stay cleared when another tab saves later', () => {
  const local = area()
  const a = kept(local)
  a.create('tour', { full: seed() })
  a.create('p-1', { full: seed('draft') })
  const b = createStore({ session: area(), local })
  const wrote = []
  const set = local.setItem
  local.setItem = (k, v) => {
    wrote.push(v)
    set(k, v)
  }
  assert.deepEqual(a.clear(), [])
  assert.deepEqual(wrote, [CLEARED])
  assert.equal(local.m.size, 0)
  b.create('p-2', { full: seed('draft') })
  assert.equal(local.m.size, 0)
  assert.equal(b.status, 'tab')
  const c = kept(local)
  c.create('tour', { full: seed() })
  const d = createStore({ session: area(), local })
  c.clear()
  assert.equal(d.changed('tour', true), true)
  d.reload()
  assert.equal(d.has('tour'), false)
})
test('V14 damaged saved examples are ignored one by one', () => {
  const good = createStore({ session: area(), local: area() })
  good.create('p-1', { full: seed('late') })
  const fine = { rev: '1-a', full: seed('late'), profile: null }
  for (const bad of [null, {}, { rev: 1, full: null }, { rev: 1, full: {} }, 'x', [], 7]) {
    const local = area()
    local.setItem(KEY, JSON.stringify({ format: 3, slots: { tour: bad, 'p-1': fine } }))
    const s = createStore({ session: area(), local })
    assert.equal(s.has('tour'), false)
    assert.equal(s.list().length, 1)
    assert.equal(s.read('p-1').case.funded, true)
  }
  // One wrong value in an otherwise sound example.
  const harm = [
    f => {
      f.day = 9e9
    },
    f => {
      f.case.offers.cedar.instalments.pop()
    },
    f => {
      f.case.offers.cedar.instalments[0].amount = null
    },
    f => {
      delete f.case.chosen
    },
    f => {
      f.case.amount = 7
    },
    f => {
      f.case.offers.cedar.charge = '9'
    },
    f => {
      f.org = null
    },
    f => {
      f.rows = []
    },
    f => {
      f.case.receipts = {}
    },
  ]
  for (const h of harm) {
    const full = seed('accepted')
    h(full)
    const local = area()
    local.setItem(KEY, JSON.stringify({ format: 3, slots: { tour: { ...fine, full } } }))
    assert.equal(createStore({ session: area(), local }).list().length, 0, String(h))
  }
  for (const raw of [
    'null',
    '7',
    '[]',
    '{"format":2,"slots":{}}',
    '{"format":3,"slots":null}',
    '{',
  ])
    for (const where of ['local', 'session']) {
      const areas = { local: area(), session: area() }
      areas[where].setItem(KEY, raw)
      assert.equal(createStore(areas).list().length, 0)
    }
})
test('V04 a tab opened before another tab saved an example still finds it', () => {
  const local = area()
  const b = createStore({ session: area(), local })
  const a = createStore({ session: area(), local })
  a.remember(true)
  a.create('tour', { full: take(seed('offers')) })
  assert.equal(b.has('tour'), false)
  b.reload()
  assert.equal(b.read('tour').case.chosen, 'cedar')
  assert.equal(b.remembered, true)
  // A tab with its own example keeps it.
  const c = createStore({ session: area(), local: area() })
  c.create('tour', { full: seed('late') })
  c.reload()
  assert.equal(c.read('tour').day, seed('late').day)
})
test('V14 a tab can look at the newest saved copy without opening it', () => {
  const local = area()
  const a = createStore({ session: area(), local })
  a.remember(true)
  a.create('tour', { full: seed('offers') })
  const b = createStore({ session: area(), local })
  a.commit('tour', take(a.read('tour')))
  assert.equal(b.latest('tour').case.chosen, 'cedar')
  assert.equal(b.read('tour').case.chosen, undefined)
  assert.equal(b.latest('none'), undefined)
  assert.deepEqual(
    b.all().map(x => [x.id, !!x.device]),
    [['tour', true]],
  ) // The clear page shows what the device holds now.
})

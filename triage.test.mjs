import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
const read = f => readFileSync(new URL('analytics/' + f, import.meta.url), 'utf8')
const rows = f =>
  read(f)
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map(l => {
      const [ref, memo, kobo, actual] = l.split(',')
      return { ref, memo, kobo: Number(kobo), actual }
    })
const words = s => (s.toLowerCase().match(/[a-z]{2,}/g) || []).join(' ')
const saved = JSON.parse(read('results.json'))
const second = JSON.parse(read('evaluation.json'))
const classes = ['sale', 'internal', 'financing', 'reversal']
const python = ['python3', 'python'].find(p => spawnSync(p, ['--version']).status === 0)
// Without Python the two reruns are skipped. On GitHub nothing may be skipped, so there they run and fail.
const needsPython = { skip: !python && !process.env.CI && 'Python 3 is not installed' }
const rerun = file => {
  assert.ok(python, 'Python 3 is not installed')
  const r = spawnSync(
    python,
    ['-B', fileURLToPath(new URL('analytics/' + file, import.meta.url))],
    { encoding: 'utf8' },
  )
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout)
}
test('V13 the saved results show 16 correct, 1 incorrect and 7 with no suggestion', () => {
  assert.deepEqual(
    [saved.holdout_count, saved.correct, saved.incorrect, saved.abstained],
    [24, 16, 1, 7],
  )
  assert.deepEqual(saved.mislabelled_as_sales, ['R05'])
  assert.deepEqual(saved.flags, ['S06'])
  const r05 = saved.examples.find(r => r.ref === 'R05')
  const s06 = saved.examples.find(r => r.ref === 'S06')
  assert.deepEqual(
    [r05.memo, r05.kobo, r05.actual, r05.suggestion],
    ['Merchant settlement correction', 5600000, 'reversal', 'sale'],
  )
  assert.deepEqual([s06.kobo, s06.actual, s06.suggestion], [51000000, 'sale', 'abstain'])
  assert.ok(saved.examples.every(r => r.human_review))
  assert.equal(saved.examples.filter(r => r.actual === 'sale' && r.suggestion === 'sale').length, 3)
})
test('V13 triage.py still produces the saved results', needsPython, () =>
  assert.deepEqual(rerun('triage.py'), saved),
)
test('V18 evaluate.py produces the saved comparison exactly', needsPython, () =>
  assert.deepEqual(rerun('evaluate.py'), second),
)
test('V18 the new holdout has 60 fresh memos, 15 for each class, with neutral references', () => {
  const fresh = rows('holdout2.csv')
  const old = [
    ...read('train.csv')
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map(l => l.split(',')[1]),
    ...rows('heldout.csv').map(r => r.memo),
  ].map(words)
  assert.equal(fresh.length, 60)
  for (const c of classes) assert.equal(fresh.filter(r => r.actual === c).length, 15, c)
  assert.equal(new Set(fresh.map(r => words(r.memo))).size, 60)
  for (const r of fresh) {
    assert.match(r.ref, /^N\d\d$/)
    assert.ok(Number.isSafeInteger(r.kobo) && r.kobo > 0 && r.kobo % 100 === 0, r.ref)
    assert.ok(!old.includes(words(r.memo)), r.memo)
    assert.doesNotMatch(r.memo, /\d{6,}/, 'looks like an account number')
  }
  // Digests of the frozen inputs. Editing any of them after scoring breaks this test.
  for (const [f, want] of Object.entries(second.sha256))
    assert.equal(createHash('sha256').update(read(f).replace(/\r\n/g, '\n')).digest('hex'), want, f)
})
test('V18 every method accounts for all 60 memos and all the money', () => {
  const fresh = rows('holdout2.csv')
  const sum = list => list.reduce((n, r) => n + r.kobo, 0)
  assert.equal(second.genuine_sale_kobo, sum(fresh.filter(r => r.actual === 'sale')))
  assert.equal(second.other_kobo, sum(fresh.filter(r => r.actual !== 'sale')))
  assert.deepEqual(
    second.methods.map(m => m.id),
    ['classifier', 'rules', 'everything'],
  )
  for (const m of second.methods) {
    assert.equal(m.correct + m.incorrect + m.abstained, 60, m.id)
    for (const k of ['correct', 'incorrect', 'abstained'])
      assert.equal(
        m[k],
        classes.reduce((n, c) => n + m.by_class[c][k], 0),
        m.id + k,
      )
    assert.equal(m.suggested_sales, m.by_class.sale.correct + m.false_sales)
    assert.equal(m.missed_sales, 15 - m.by_class.sale.correct)
    if (m.id === 'everything') continue
    assert.equal(m.reviewer_decisions, m.suggested_sales + m.abstained)
    assert.equal(
      m.false_sale_kobo,
      sum(second.false_sales.filter(r => r.methods.includes(m.id))),
      m.id,
    )
  }
  const all = second.methods[2]
  assert.equal(all.false_sale_kobo, second.other_kobo)
  assert.equal(all.reviewer_decisions, 0)
})
test('V18 the sentence on the page still fits the numbers', () => {
  // ui/triage.mjs says the simple rules did slightly better and most suggested sales were wrong.
  const [c, r] = second.methods
  assert.ok(
    r.correct > c.correct && r.false_sales < c.false_sales && r.false_sale_kobo < c.false_sale_kobo,
  )
  for (const m of [c, r]) assert.ok(m.false_sales > m.suggested_sales / 2)
})

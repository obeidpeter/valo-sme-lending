import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Script } from 'node:vm'
import { script, slim, demo, evidence } from './bundle.mjs'

const hasEsbuild = await import('esbuild').then(
  () => true,
  () => false,
)
const needsEsbuild = hasEsbuild ? {} : { skip: 'esbuild is not installed. Run npm ci first.' }

test('The bundler removes comments on their own lines and keeps one that shares a line with code', () => {
  const code = [
    '/* one line */',
    '  /** two',
    '   * lines */',
    'const a = 1 // stays, it follows code',
    '  // goes',
    '/** @type {any} */ (b).focus()',
    'const c = 2 /* stays */',
    '/* goes */',
  ].join('\n')
  assert.equal(
    slim(code),
    [
      'const a = 1 // stays, it follows code',
      '/** @type {any} */ (b).focus()',
      'const c = 2 /* stays */',
    ].join('\n'),
  )
})

// The demo's second file is given three modules of the first instead of joining its own copies.
const held = { 'engine.mjs': 'given.engine', 'ui/app.mjs': 'given.app', 'ui/kit.mjs': 'given.kit' }
const entries = [['ui/demo.mjs'], ['ui/local.mjs'], ['ui/evidence.mjs', held]]

for (const [entry, given] of entries)
  test(`The joined script of ${entry} is valid JavaScript`, () => {
    assert.doesNotThrow(() => new Script(`given=>{${script(entry, given)}}`))
  })

// Safari and iOS before 16.4 cannot read a pattern that looks behind, and one such pattern stops the whole script.
test('No pattern in any script looks behind', () => {
  for (const [entry, given] of entries)
    assert.doesNotMatch(script(entry, given), /\(\?<[=!]/, entry)
})

test('A namespace import becomes the module itself', () => {
  const code = script('ui/demo.mjs')
  assert.match(code, /^const engine=\$engine_mjs;$/m)
  assert.match(code, /^const frame=\$ui_app_mjs;$/m)
})

test('The bundler refuses a name that the other module does not export', () => {
  const files = {
    'a.mjs': "import { one, two as other } from './b.mjs'\nexport const three = one + other\n",
    'b.mjs': 'export const one = 1\n',
  }
  const build = given => script('a.mjs', given, [], f => files[f])
  const refused = /^a\.mjs imports two, which b\.mjs does not export$/
  assert.throws(() => build(), { message: refused })
  // A module that the script is given, and does not join, is checked the same way.
  assert.throws(() => build({ 'b.mjs': 'given.b' }), { message: refused })
  files['b.mjs'] += 'export function two() {}\n'
  assert.doesNotThrow(() => new Script(build()))
  assert.match(build({ 'b.mjs': 'given.b' }), /^const \{ one, two:other \}=given\.b;$/m)
})

test('The two demo files share the engine and the page frame instead of each holding a copy', () => {
  const first = []
  const second = []
  script('ui/demo.mjs', {}, first)
  const code = script('ui/evidence.mjs', held, second)
  assert.deepEqual(
    second.filter(f => first.includes(f)),
    [],
  )
  // The evidence pages moved out of the first file, and the second reads the shared modules from what it is given.
  for (const f of ['ui/library.mjs', 'ui/replay.mjs', 'ui/triage.mjs', 'portfolio.mjs']) {
    assert.ok(second.includes(f), f + ' belongs in the second file')
    assert.ok(!first.includes(f), f + ' must stay out of the first file')
  }
  assert.match(code, /=given\.engine;/)
  assert.doesNotMatch(code, /\$engine_mjs|\$ui_app_mjs|\$ui_kit_mjs/)
})

// The server test also searches the served script for demo words. That search cannot see a phrase that the
// source builds from two strings, so the list of joined modules is checked as well.
test('V04 the local edition joins none of the modules that belong to the demo alone', () => {
  const local = []
  script('ui/local.mjs', {}, local)
  const own = ['demo', 'access', 'store', 'landing', 'info', 'tour', 'evidence'].map(
    n => `ui/${n}.mjs`,
  )
  assert.deepEqual(
    local.filter(f => own.includes(f)),
    [],
  )
  // The persona switch and the sample code live in these two, and the demo does join them.
  const first = []
  script('ui/demo.mjs', {}, first)
  for (const f of ['ui/demo.mjs', 'ui/access.mjs']) assert.ok(first.includes(f), f)
})

test('Valo-Demo.html and Valo-Evidence.js are what the sources build', needsEsbuild, async () => {
  const saved = name => readFileSync(new URL('./' + name, import.meta.url), 'utf8')
  const page = await demo()
  const pages = await evidence()
  assert.ok(page === saved('Valo-Demo.html'), 'Run node bundle.mjs and commit Valo-Demo.html')
  assert.ok(pages === saved('Valo-Evidence.js'), 'Run node bundle.mjs and commit Valo-Evidence.js')
  // One build stamps both files, so the page can refuse a second file from another build.
  const stamp = pages.match(/ValoEvidence\.pair='([0-9a-f]{12})'/)?.[1]
  assert.ok(
    stamp && page.includes(`globalThis.VALO_PAIR='${stamp}'`),
    'The two files carry one stamp',
  )
})

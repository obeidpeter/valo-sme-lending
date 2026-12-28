import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Script } from 'node:vm'
import { script, slim, styles, demo, evidence, held, pilot } from './bundle.mjs'

// A test that needs a development tool is skipped on a machine without it. On GitHub nothing may be skipped,
// so there the test runs and fails.
const installed = name =>
  import(name).then(
    () => true,
    () => false,
  )
const needs = async name =>
  process.env.CI || (await installed(name))
    ? {}
    : { skip: name + ' is not installed. Run npm ci first.' }
const needsEsbuild = await needs('esbuild')
const needsEslint = await needs('eslint')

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
const entries = [['ui/demo.mjs'], ['ui/local.mjs'], ['ui/pilot.mjs'], ['ui/evidence.mjs', held]]
const source = name => readFileSync(new URL('./' + name, import.meta.url), 'utf8')
// What each joined module hands on: file → the names in the last line of its part of the script.
const handed = (code, files) => {
  const parts = code.split(/^(?=const \$[\w$]+=\(\(\)=>\{$)/m)
  assert.equal(parts.length, files.length)
  return files.map((file, i) => {
    const list = parts[i].match(/\nreturn \{([^}]*)\}\n\}\)\(\);\s*$/)
    assert.ok(list, file)
    return [file, list[1].split(',').filter(Boolean).sort()]
  })
}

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

test('A comment never adds an import or an export, wherever its lines stand', () => {
  const kept = '/* Kept for the next edition:\nexport const two = 2\n*/\n'
  const files = {
    'a.mjs': "import { one } from './b.mjs'\nexport const three = one + 2\n",
    'b.mjs': 'export const one = 1\n' + kept,
    'c.mjs': 'export const four = 4\nconsole.log("c.mjs ran")\n',
  }
  const build = () => script('a.mjs', {}, [], f => files[f])
  const run = () => new Script(build() + '\n$a_mjs').runInNewContext({ console })
  assert.deepEqual({ ...run() }, { three: 3 })
  assert.doesNotMatch(build(), /two/)
  // The same lines indented, as inside a function.
  files['b.mjs'] = 'export const one = 1\n' + kept.replace(/^/gm, '    ')
  assert.deepEqual({ ...run() }, { three: 3 })
  // A name that only a comment declares is not there to import.
  files['a.mjs'] = "import { one, two } from './b.mjs'\nexport const three = one + two\n"
  assert.throws(build, { message: 'a.mjs imports two, which b.mjs does not export' })
  // An import that a comment holds joins nothing, so a module left out of an edition stays out.
  files['a.mjs'] =
    "/* Once used:\nimport { four } from './c.mjs'\n*/\n// import './c.mjs'\nexport const three = 3\n"
  const joined = []
  script('a.mjs', {}, joined, f => files[f])
  assert.deepEqual(joined, ['a.mjs'])
  // A comment may follow a name in a list of imports.
  files['a.mjs'] =
    "import {\n  one, // the first\n  one as first /* again */,\n} from './b.mjs'\nexport const three = one + first + 1\n"
  assert.deepEqual({ ...run() }, { three: 3 })
})

test('The bundler refuses what it cannot join, and says which file', () => {
  const build = files => () => script('a.mjs', {}, [], f => files[f])
  const b = 'export const one = 1\n'
  for (const [line, message] of [
    ['export let count = 0', 'Unsupported export in a.mjs'],
    ['export const { x, y } = { x: 1, y: 2 }', 'Unsupported export in a.mjs'],
    ['export function* each() {}', 'Unsupported export in a.mjs'],
    ['export default 1', 'Unsupported export in a.mjs'],
    ["import fs from 'node:fs'", 'Unsupported import in a.mjs'],
    [
      "import { default as b } from './b.mjs'",
      'a.mjs imports default, which b.mjs does not export',
    ],
  ])
    assert.throws(build({ 'a.mjs': line + '\n', 'b.mjs': b }), { message }, line)
  // Each module is named after its path. Two paths that differ only in punctuation would get one name.
  const twins = {
    'a.mjs':
      "import { one } from './x-y.mjs'\nimport { two } from './x_y.mjs'\nexport const three = one + two\n",
    'x-y.mjs': b,
    'x_y.mjs': 'export const two = 2\n',
  }
  assert.throws(build(twins), {
    message: 'x_y.mjs and x-y.mjs would share one name in the script. Rename one.',
  })
  assert.throws(
    build({ 'a.mjs': "import { one } from './b.mjs'\n", 'b.mjs': "import './a.mjs'\n" + b }),
    {
      message: 'Import cycle at a.mjs',
    },
  )
})

// The bundler reads exports by line. esbuild parses the module, so it knows what is really exported.
test('The bundler finds exactly the names each module exports', needsEsbuild, async () => {
  const { buildSync } = await import('esbuild')
  const real = file => {
    const options = { bundle: false, write: false, metafile: true, logLevel: 'silent' }
    const built = buildSync({ ...options, format: 'esm', stdin: { contents: source(file) } })
    return Object.values(built.metafile.outputs)[0].exports.sort()
  }
  let count = 0
  for (const [entry, given] of entries) {
    const files = []
    for (const [file, names] of handed(script(entry, given, files), files)) {
      assert.deepEqual(names, real(file), file)
      count++
    }
  }
  // Every module of every script was compared, not an empty list.
  assert.ok(count > 30, String(count))
  // The check itself: a line that only looks like an export is found by the bundler and not by the parser.
  const fake = { 'a.mjs': "export const one = 'A list:\\\nexport const fake = 1'\n" }
  assert.deepEqual(
    handed(
      script('a.mjs', {}, [], f => fake[f]),
      ['a.mjs'],
    )[0][1],
    ['fake', 'one'],
  )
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

// A module that the second file is given and the page does not hand over would be undefined there, and every
// page of the second file would fail to open.
test('The page hands the second file every module that the bundler says it is given', () => {
  const call = source('ui/demo.mjs').match(/\bmake\(\{([^}]*)\}\)/)
  assert.ok(call, 'ui/demo.mjs calls make({ … })')
  const passed = call[1].split(',').map(part => part.split(':')[0].trim())
  const wanted = Object.values(held).map(name => name.replace(/^given\./, ''))
  assert.deepEqual(passed.filter(Boolean).sort(), wanted.sort())
  // And the second file reads nothing else from what it is given.
  const used = script('ui/evidence.mjs', held).match(/\bgiven\.[\w$]+/g)
  assert.deepEqual([...new Set(used)].sort(), Object.values(held).sort())
})

// The server test also searches the served script for demo words. That search cannot see a phrase that the
// source builds from two strings, so the list of joined modules is checked as well.
// A new module reaches the authenticated edition only when it is added to this list, so it is added on purpose.
test('V04 the local edition joins these modules and no other', () => {
  const local = []
  script('ui/local.mjs', {}, local)
  const screens =
    'owner lender treasury operations facilities routes decisions library replay triage'
  const frame = 'app kit widgets guide signin local'
  const expected = ['engine.mjs', ...`${frame} ${screens}`.split(' ').map(n => `ui/${n}.mjs`)]
  assert.deepEqual([...local].sort(), expected.sort())
  // The sample facilities stay on the server, which gives each account only its own.
  assert.ok(!local.includes('portfolio.mjs'))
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

test('The shared widgets are independent of the demo and available through the original kit', async () => {
  const files = []
  script('ui/widgets.mjs', {}, files)
  assert.deepEqual(files, ['ui/widgets.mjs'])
  const kit = await import('./ui/kit.mjs')
  const widgets = await import('./ui/widgets.mjs')
  for (const [name, helper] of Object.entries(widgets)) assert.equal(kit[name], helper, name)
  const html = widgets.accessLayout('<h1>Sign in</h1>', {
    edition: 'Valo',
    label: 'Owners & lenders',
    line: 'Inventory finance',
    note: 'Review <one> application.',
  })
  assert.match(html, /<main id="workspace"><h1>Sign in<\/h1><\/main>/)
  assert.match(html, /Owners &amp; lenders/)
  assert.match(html, /Review &lt;one&gt; application\./)
})

test('The pilot shell uses the shared access styles and external scripts', () => {
  const html = pilot()
  assert.match(html, /<title>Valo · SME applications<\/title>/)
  assert.match(html, /href="#workspace"/)
  assert.match(html, /href="\/style\.css"/)
  assert.match(html, /src="\/app\.js".*src="\/check\.js"/s)
  assert.doesNotMatch(html, /demo|sample|simulation|<script>/i)
  assert.match(styles('pilot'), /\.access-art \{/)
})

test('The pilot shares the widgets without bundling demo accounts or simulated loans', () => {
  const files = []
  script('ui/pilot.mjs', {}, files)
  assert.deepEqual(files.sort(), [
    'pilot-terms.mjs',
    'ui/collections.mjs',
    'ui/credit.mjs',
    'ui/funding.mjs',
    'ui/lender-desk.mjs',
    'ui/pilot-forms.mjs',
    'ui/pilot-outputs.mjs',
    'ui/pilot-views.mjs',
    'ui/pilot.mjs',
    'ui/reports.mjs',
    'ui/servicing.mjs',
    'ui/verification.mjs',
    'ui/widgets.mjs',
  ])
})

// Chrome and Edge 105 to 107 do not know the dvh unit. A length that used it would be dropped there: the tour's
// picture was 0 pixels high. ui/base.css keeps the unit in one variable, which is 1vh in those browsers.
test('Only one line of the styles names the dvh unit, and it sits behind a check for that unit', () => {
  for (const edition of ['demo', 'local', 'pilot']) {
    const css = styles(edition)
    assert.deepEqual(css.match(/[\d.]+dvh\b/g), ['1dvh', '1dvh'], edition)
    assert.match(
      css,
      /--dvh: 1vh;[^}]*\}\n@supports \(height: 1dvh\) \{\n:root \{\n--dvh: 1dvh;\n\}\n\}/,
      edition,
    )
    assert.ok(css.match(/var\(--dvh\)/g).length > 3, edition)
  }
})

// The rules that keep the bundler's assumptions true are set for a list of paths (eslint.config.mjs).
test(
  'Every module that reaches a browser is checked by the bundler’s lint rules',
  needsEslint,
  async () => {
    const { ESLint } = await import('eslint')
    const eslint = new ESLint({ cwd: new URL('.', import.meta.url).pathname })
    const all = new Set()
    for (const [entry, given] of entries) {
      const files = []
      script(entry, given, files)
      for (const f of [...files, ...Object.keys(given || {})]) all.add(f)
    }
    const rules = ['template-lines', 'comment-lines', 'module-shape'].map(r => 'bundler/' + r)
    for (const file of all) {
      const set = (await eslint.calculateConfigForFile(file)).rules
      for (const rule of [...rules, 'no-multi-str', 'no-restricted-syntax'])
        assert.equal(set[rule]?.[0], 2, `${rule} is off for ${file}`)
    }
    assert.ok(all.size > 20, String(all.size))
  },
)

test('Valo-Demo.html and Valo-Evidence.js are what the sources build', needsEsbuild, async () => {
  const saved = source
  const page = await demo()
  const pages = await evidence()
  const previous = saved('Valo-Demo.html')
  if (page !== previous) {
    let i = 0
    while (page[i] === previous[i]) i++
    const reason = 'Run node bundle.mjs and commit Valo-Demo.html. First difference at ' + i
    assert.fail(reason + ' near ' + JSON.stringify(page.slice(Math.max(0, i - 20), i + 55)))
  }
  assert.ok(pages === saved('Valo-Evidence.js'), 'Run node bundle.mjs and commit Valo-Evidence.js')
  // One build stamps both files, so the page can refuse a second file from another build.
  const stamp = pages.match(/ValoEvidence\.pair='([0-9a-f]{12})'/)?.[1]
  assert.ok(
    stamp && page.includes(`globalThis.VALO_PAIR='${stamp}'`),
    'The two files carry one stamp',
  )
})

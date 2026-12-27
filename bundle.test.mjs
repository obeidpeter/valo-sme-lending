import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Script } from 'node:vm'
import { script, slim, demo } from './bundle.mjs'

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

for (const entry of ['ui/demo.mjs', 'ui/local.mjs'])
  test(`The joined script of ${entry} is valid JavaScript`, () => {
    assert.doesNotThrow(() => new Script(script(entry)))
  })

// Safari and iOS before 16.4 cannot read a pattern that looks behind, and one such pattern stops the whole script.
test('No pattern in either edition looks behind', () => {
  for (const entry of ['ui/demo.mjs', 'ui/local.mjs'])
    assert.doesNotMatch(script(entry), /\(\?<[=!]/, entry)
})

test('Valo-Demo.html is what the sources build', needsEsbuild, async () => {
  const built = await demo()
  const saved = readFileSync(new URL('./Valo-Demo.html', import.meta.url), 'utf8')
  assert.ok(built === saved, 'Run node bundle.mjs and commit Valo-Demo.html')
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { keccak, seal } from './ui/replay.mjs'
const lab = JSON.parse(readFileSync(new URL('ethereum/evidence.json', import.meta.url)))
const hash = x => keccak(new TextEncoder().encode(x))
test('V09 Keccak-256 matches known vectors, including both sides of the block size', () => {
  assert.equal(hash(''), '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470')
  assert.equal(hash('abc'), '0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45')
  assert.equal(
    hash('Transfer(address,address,uint256)'),
    '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
  )
  assert.equal(
    hash('The quick brown fox jumps over the lazy dog'),
    '0x4d741b6f1eb29cb2a9b9911c82f56fa8d73b04959d3d9d222895df6c0b28aa15',
  )
  // Reference values from OpenSSL 3.5. Each input is the letter a, repeated.
  for (const [n, want] of [
    [135, '34367dc248bbd832f4e3e69dfaac2f92638bd0bbd18f2912ba4ef454919cf446'],
    [136, 'a6c4d403279fe3e0af03729caada8374b5ca54d8065329a3ebcaeb4b60aa386e'],
    [137, 'd869f639c7046b4929fc92a4d988a8b22c55fbadb802c0c66ebcd484f1915f39'],
  ])
    assert.equal(hash('a'.repeat(n)), '0x' + want)
})
test('V09 all four Cedar records recalculate to the stored fingerprint', () => {
  assert.equal(lab.receipts.length, 4)
  lab.receipts.forEach((r, i) => assert.equal(seal(lab, i, r), r.commitment, 'record ' + i))
})
test('V09 one kobo, a new date or a new position breaks the match, and restoring brings it back', () => {
  lab.receipts.forEach((r, i) => {
    for (const k of ['principalKobo', 'interestKobo', 'feeKobo'])
      for (const by of [1, -1]) {
        if (r[k] + by < 0) continue
        assert.notEqual(seal(lab, i, { ...r, [k]: r[k] + by }), r.commitment, k)
      }
    assert.notEqual(seal(lab, i, { ...r, date: '2027-01-02' }), r.commitment)
    assert.notEqual(seal(lab, i + 1, r), r.commitment)
    assert.equal(seal(lab, i, { ...r, principalKobo: r.principalKobo + 1 - 1 }), r.commitment)
  })
})
test('V09 the saved evidence holds 18 passed checks and the Cedar totals', () => {
  assert.equal(lab.checks.length, 18)
  assert.equal(lab.summary.passed, 18)
  assert.equal(lab.amounts.paidKobo, 218000000)
  assert.equal(
    lab.receipts.reduce(
      (n, r) => n + r.principalKobo * (r.type === 'repayment') + r.interestKobo,
      0,
    ),
    218000000,
  )
})
// evidence.json is the output of the lab, saved: node run.mjs --json > evidence.json, in ethereum/.
// run.mjs carries everything it needs, so this run needs no install.
test('V09 a new run of the lab gives the saved evidence, value for value', () => {
  const run = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('ethereum/run.mjs', import.meta.url)), '--json'],
    { encoding: 'utf8' },
  )
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(JSON.parse(run.stdout), lab)
})
test('V09 the lab was built from the engine in this project and names its loan on every row', () => {
  const lab = n => readFileSync(new URL('ethereum/' + n, import.meta.url), 'utf8')
  const shop = readFileSync(new URL('engine.mjs', import.meta.url), 'utf8').match(
    /Wuse Stockroom/,
  )[0]
  for (const f of ['run.mjs', 'Valo-Ethereum-Lab.html'])
    assert.ok(
      lab(f).includes(shop),
      f + ' is older than engine.mjs. Run node build.mjs in ethereum/',
    )
  assert.ok(lab('Valo-Ethereum-Lab.html').includes('Cedar example · '))
})

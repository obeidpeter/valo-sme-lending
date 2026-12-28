import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { assess, publish } from './evidence.mjs'
import { message } from './exercise.mjs'

const keys = generateKeyPairSync('ed25519')
const now = Date.now()
const stamp = seconds => new Date(now + seconds * 1000).toISOString()
const envelope = {
  schema: 1,
  environment: 'staging',
  startedAt: stamp(-500),
  completedAt: stamp(-10),
  reference: 'TEST-01',
}
const dr = {
  ...envelope,
  kind: 'recovery',
  sourceSite: 'primary',
  recoverySite: 'secondary',
  snapshotAt: stamp(-900),
  retrievedAt: stamp(-400),
  retainedUntil: stamp(86000),
  archiveSha256: 'd'.repeat(64),
  objectVersion: 'test-version',
  signatureVerified: true,
  separateFailureDomain: true,
  ledgerMatched: true,
  runtimeChecked: true,
  sessionsExcluded: true,
}
const page = {
  ...envelope,
  kind: 'oncall',
  channel: 'pagerduty',
  exercise: 'ValoPilotExercise0123456789abcdef',
  responderRef: 'sample-operator',
  deliveredAt: stamp(-480),
  acknowledgedAt: stamp(-410),
  resolvedAt: stamp(-20),
  receivedResolution: true,
}
function verifyRecord(record, keysForCheck = keys, env = 'staging', time = now) {
  const bytes = Buffer.from(JSON.stringify(record))
  return assess(
    bytes,
    sign(null, bytes, keys.privateKey),
    keysForCheck.publicKey,
    record.kind,
    env,
    time,
  )
}

test('only the appropriate external reviewer can provide fresh scoped evidence', () => {
  for (const record of [dr, page]) {
    const result = verifyRecord(record)
    assert.equal(result.timestamp, Math.floor((now - 10000) / 1000))
    assert.throws(() => verifyRecord(record, generateKeyPairSync('ed25519')))
    assert.throws(() => verifyRecord(record, keys, 'production'))
    assert.throws(() => verifyRecord(record, keys, 'staging', now + 35 * 86400000))
    assert.throws(() => verifyRecord({ ...record, completedAt: stamp(200) }))
    assert.throws(() => verifyRecord({ ...record, startedAt: stamp(-1) }))
    const bytes = Buffer.from(JSON.stringify(record))
    const sig = sign(null, bytes, keys.privateKey)
    bytes[0] ^= 1
    assert.throws(() => assess(bytes, sig, keys.publicKey, record.kind, 'staging', now))
  }
})

test('restore evidence requires a second site, active retention and reconciliation', () => {
  for (const patch of [
    { recoverySite: 'PRIMARY' },
    { objectVersion: 'null' },
    { snapshotAt: stamp(-60) },
    { retainedUntil: stamp(-50) },
    { sourceSite: undefined },
    { archiveSha256: 'not-a-hash' },
    { signatureVerified: false },
    { separateFailureDomain: false },
    { ledgerMatched: false },
    { sessionsExcluded: false },
    { runtimeChecked: false },
    { startedAt: stamp(-7300), snapshotAt: stamp(-8000) },
  ])
    assert.throws(() => verifyRecord({ ...dr, ...patch }))
})

test('an exercise needs an external route, receipt, human acknowledgement and recovery confirmation', () => {
  for (const patch of [
    { channel: 'loopback' },
    { deliveredAt: stamp(-510) },
    { acknowledgedAt: stamp(-499) },
    { responderRef: '' },
    { receivedResolution: false },
    { resolvedAt: stamp(-4) },
    { acknowledgedAt: undefined },
    { exercise: 'ValoReplicaStale' },
  ])
    assert.throws(() => verifyRecord({ ...page, ...patch }))
})

test('atomic export omits identifiers and rejects replay or rollback', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pilot-evidence-'))
  try {
    for (const record of [dr, page]) {
      const result = verifyRecord(record)
      await publish(dir, result)
      await assert.rejects(publish(dir, result))
      await assert.rejects(publish(dir, { ...result, timestamp: result.timestamp - 10 }))
      const metric = record === dr ? 'independent_recovery' : 'oncall'
      assert.equal(
        await readFile(join(dir, 'valo-' + metric + '.prom'), 'utf8'),
        'valo_' + metric + '_last_success_timestamp_seconds ' + result.timestamp + '\n',
      )
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a local exercise cannot be promoted or used to resolve an operational alert', () => {
  const record = { mode: 'local', name: page.exercise, startedAt: stamp(-60) }
  const start = message(record, 'local', now, false)
  const end = message(record, 'local', now, true)
  assert.equal(start.labels.service, 'valo-local')
  assert.deepEqual(start.labels, end.labels)
  assert.equal(start.endsAt, stamp(840))
  assert.equal(end.endsAt, stamp(0))
  assert.throws(() => message(record, 'oncall', now, false))
  assert.throws(() => message(record, 'local', now + 840000, true))
  assert.throws(() => message({ ...record, name: 'ValoReplicaStale' }, 'local', now, true))
  assert.equal(
    message({ ...record, mode: 'oncall' }, 'oncall', now, false).labels.service,
    'valo-pilot',
  )
})

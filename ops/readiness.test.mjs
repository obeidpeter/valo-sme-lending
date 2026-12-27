import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { readiness } from './readiness.mjs'

const now = 4000000
const config = readFileSync(new URL('./monitoring/alerts.yml', import.meta.url), 'utf8')
function sample(job, metrics) {
  return Object.entries(metrics).map(([name, value]) => ({
    metric: { job, __name__: name },
    value: [now, String(value)],
  }))
}

function fixture() {
  const rules = Array.from(config.matchAll(/alert: (\w+)/g), match => ({
    name: match[1],
    health: 'ok',
    state: 'inactive',
    lastEvaluation: new Date(now * 1000).toISOString(),
  }))
  const result = [
    ...sample('alertmanager', { up: 1 }),
    ...sample('valo-pilot', { up: 1, valo_ready: 1, valo_hardened: 1 }),
    ...sample('prometheus', { up: 1, prometheus_notifications_alertmanagers_discovered: 1 }),
    ...sample('valo-recovery', {
      up: 1,
      valo_backup_last_success_timestamp_seconds: now - 500,
      valo_replica_last_success_timestamp_seconds: now - 500,
      valo_recovery_last_success_timestamp_seconds: now - 3600,
      valo_recovery_duration_seconds: 37,
    }),
  ]
  const read = async path =>
    path.startsWith('8767')
      ? { ready: true }
      : { status: 'success', data: { result, groups: [{ name: 'valo-pilot', rules }] } }
  return { read, result, rules }
}

test('passing operational checks never authorises live lending', async () => {
  const { read } = fixture()
  const report = await readiness(read, now)
  assert.deepEqual(report.blocked, [])
  assert.equal(report.technicalChecksPassed, true)
  assert.equal(report.liveAuthorised, false)
  assert.equal(report.openDecisions.length, 8)
})

test('readiness fails on active alerts, stale or missing evidence and unavailable monitoring', async () => {
  const { read, result, rules } = fixture()
  rules[0].state = 'pending'
  rules[1].lastEvaluation = new Date((now - 120) * 1000).toISOString()
  result.at(-3).value[1] = '0'
  result.pop()
  const report = await readiness(read, now)
  assert.equal(report.blocked.length, 4)
  assert.equal(report.technicalChecksPassed, false)
  const absent = await readiness(async () => {
    throw Error('secret')
  }, now)
  assert.equal(absent.technicalChecksPassed, false)
  assert.doesNotMatch(JSON.stringify(absent), /secret/)
})

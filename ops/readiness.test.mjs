import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { readiness } from './readiness.mjs'

const now = 4000000
const config = readFileSync(new URL('./monitoring/alerts.yml', import.meta.url), 'utf8')
function sample(job, metrics) {
  return Object.entries(metrics).map(([name, value]) => ({
    metric: { job, instance: job + '.test', __name__: name },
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
  const times = result
    .filter(item => item.metric.__name__ === 'up')
    .map(({ metric: { job, instance } }) => ({
      metric: { job, instance },
      value: [now, String(now)],
    }))
  const groups = [{ name: 'valo-pilot', rules }]
  async function read(path) {
    if (path.startsWith('8767')) return { ready: true }
    if (path.includes('rules?')) return { status: 'success', data: { groups } }
    const data = decodeURIComponent(path).includes('timestamp(up{') ? times : result
    return { status: 'success', data: { result: data } }
  }
  return { read, result, rules, times, groups }
}

test('passing operational checks never authorises live lending', async () => {
  const { read } = fixture()
  const report = await readiness(read, now)
  assert.deepEqual(report.blocked, [])
  assert.equal(report.technicalChecksPassed, true)
  assert.equal(report.liveAuthorised, false)
  assert.equal(report.openDecisions.length, 8)
})

test('scrape time, target identity and rule names must be unambiguous', async () => {
  for (const mutate of [
    ({ times }) => (times[0].value[1] = String(now - 90)),
    ({ times }) => (times[1].value[1] = String(now + 61)),
    ({ times }) => (times[2].metric.instance = 'other.test'),
    ({ times }) => times.pop(),
    ({ times }) => times.push(times[0]),
    ({ groups }) => groups.push(groups[0]),
    ({ rules }) => rules.push({ ...rules[0], state: 'firing' }),
    ({ result }) => result.push(result[0]),
    ({ result }) => (result[0].value = null),
    ({ result }) => (result[0] = null),
  ]) {
    const data = fixture()
    mutate(data)
    const report = await readiness(data.read, now)
    assert.equal(report.technicalChecksPassed, false)
    assert.equal(report.liveAuthorised, false)
    assert.ok(report.blocked.length)
  }
})

test('malformed responses produce a closed readiness report', async () => {
  const read = async () => ({ status: 'success', data: { groups: {}, result: true } })
  const report = await readiness(read, now)
  assert.equal(report.technicalChecksPassed, false)
  assert.ok(report.blocked.includes('Pilot alert rules unavailable'))
  assert.ok(report.blocked.includes('Prometheus unavailable'))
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

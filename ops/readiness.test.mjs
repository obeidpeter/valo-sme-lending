import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { readiness } from './readiness.mjs'

const now = 4000000
const active = `route:
  routes:
  - receiver: valo-oncall
    matchers:
    - alertname=~"Valo[A-Za-z0-9]{1,64}"
    - service="valo-pilot"
    - severity=~"warning|critical"
  - receiver: valo-oncall
    matchers:
    - alertname=~"ValoPilotExercise[0-9a-f]{16}"
    - service="valo-pilot"
    - severity="exercise"
receivers:
- name: valo-oncall
  pagerduty_configs:
  - send_resolved: true
    http_config:
      follow_redirects: false
    routing_key_file: /operator/key
    url: https://events.pagerduty.com/v2/enqueue
`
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
      valo_immutable_replica_last_success_timestamp_seconds: now - 500,
      valo_independent_recovery_last_success_timestamp_seconds: now - 3000,
      valo_oncall_last_success_timestamp_seconds: now - 1000,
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
    if (path.startsWith('9093')) return { config: { original: active } }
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

test('a local restore and snapshot cannot prove retention, independent recovery or on-call receipt', async () => {
  for (const metric of ['immutable_replica', 'independent_recovery', 'oncall']) {
    for (const value of ['NaN', now + 61, now - 35 * 86400 - 1, null]) {
      const { read, result } = fixture()
      const name = 'valo_' + metric + '_last_success_timestamp_seconds'
      const index = result.findIndex(item => item.metric.__name__ === name)
      if (value === null) result.splice(index, 1)
      else result[index].value[1] = String(value)
      assert.equal((await readiness(read, now)).technicalChecksPassed, false)
    }
  }
  const { read, result } = fixture()
  result.find(
    x => x.metric.__name__ === 'valo_immutable_replica_last_success_timestamp_seconds',
  ).value[1] = String(now - 501)
  assert.ok(
    (await readiness(read, now)).blocked.includes(
      'Immutable retention refers to a different replica',
    ),
  )
})

test('even current exercise evidence cannot substitute for an active external receiver', async () => {
  const { read } = fixture()
  for (const route of [
    null,
    '',
    active.replace('send_resolved: true', 'send_resolved: false'),
    active.replace('https://events.pagerduty.com', 'http://127.0.0.1:19093'),
  ]) {
    const report = await readiness(
      path => (path.startsWith('9093') ? { config: { original: route } } : read(path)),
      now,
    )
    assert.equal(report.oncallRouteRecognised, false)
    assert.equal(report.technicalChecksPassed, false)
  }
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
  assert.deepEqual(report.blocked, [
    'Missing or stale replica evidence',
    'Immutable retention refers to a different replica',
    'Restore duration missing or over two hours',
    'ValoUnavailable missing, unhealthy, stale or active',
    'ValoUnsafeConfiguration missing, unhealthy, stale or active',
  ])
  assert.equal(report.technicalChecksPassed, false)
  const absent = await readiness(async () => {
    throw Error('secret')
  }, now)
  assert.equal(absent.technicalChecksPassed, false)
  assert.doesNotMatch(JSON.stringify(absent), /secret/)
})

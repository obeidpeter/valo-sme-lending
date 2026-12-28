// Read-only acceptance checks for the single-host deployment. Run on the host
// from the reviewed operator checkout, without access to any database secrets.
import { register } from '../ui/decisions.mjs'
import { oncallConfigured } from './monitoring/exercise.mjs'

const requiredAlerts = [
  'ValoUnavailable',
  'ValoUnsafeConfiguration',
  'ValoServerErrors',
  'ValoSlowRequests',
  'ValoDatabaseQueue',
  'ValoAccessDenials',
  'ValoBackupStale',
  'ValoReplicaStale',
  'ValoRetentionUnverified',
  'ValoIndependentRestoreOverdue',
  'ValoOnCallUnverified',
  'ValoRestoreOverdue',
  'ValoRestoreSlow',
  'ValoAlertDelivery',
]

const jobs = ['valo-pilot', 'valo-recovery', 'prometheus', 'alertmanager']
const matcher = 'job=~"' + jobs.join('|') + '"'

function vector(response) {
  const result = response?.data?.result
  return response?.status === 'success' && Array.isArray(result) ? result : null
}

function sample(values, job, name = undefined) {
  const rows = values.filter(
    row => row?.metric?.job === job && (!name || row.metric.__name__ === name),
  )
  const pair = rows[0]?.value
  if (rows.length !== 1 || !Array.isArray(pair) || pair.length !== 2) return NaN
  if (typeof pair[1] !== 'string' || !pair[1].trim()) return NaN
  const value = Number(pair[1])
  return Number.isFinite(value) ? value : NaN
}

async function localJSON(path) {
  const response = await fetch('http://127.0.0.1:' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
  })
  if (!response.ok) throw Error()
  return response.json()
}

export async function readiness(read = localJSON, now = Date.now() / 1000) {
  const blocked = []
  const query = encodeURIComponent(
    '{__name__=~"up|valo_ready|valo_hardened|valo_replica_last_success_timestamp_seconds|' +
      'valo_backup_last_success_timestamp_seconds|valo_immutable_replica_last_success_timestamp_seconds|' +
      'valo_independent_recovery_last_success_timestamp_seconds|valo_oncall_last_success_timestamp_seconds|' +
      'valo_recovery_last_success_timestamp_seconds|valo_recovery_duration_seconds|prometheus_notifications_alertmanagers_discovered",' +
      matcher +
      '}',
  )
  // An instant query returns the evaluation time, even if the target stopped
  // responding several minutes ago. Ask Prometheus for each actual scrape time.
  const timestamps = encodeURIComponent('timestamp(up{' + matcher + '})')
  const paths = [
    '8767/readyz',
    '9090/api/v1/query?query=' + query,
    '9090/api/v1/rules?type=alert',
    '9090/api/v1/query?query=' + timestamps,
    '9093/api/v2/status',
  ]
  const [probe, metrics, rules, scrapes, manager] = await Promise.all(
    paths.map(async path => {
      try {
        return await read(path)
      } catch {
        return null
      }
    }),
  )
  if (probe?.ready !== true) blocked.push('Local readiness probe failed')
  const oncall = oncallConfigured(manager?.config?.original)
  if (!oncall) blocked.push('External on-call route is missing or unrecognised')
  const values = vector(metrics)
  const times = vector(scrapes)
  if (!values || !times) blocked.push('Prometheus unavailable')
  else {
    for (const job of jobs) {
      const age = now - sample(times, job)
      const target = times.find(row => row?.metric?.job === job)?.metric?.instance
      const matching = values.filter(row => row?.metric?.job === job)
      if (
        sample(values, job, 'up') !== 1 ||
        !target ||
        matching.some(row => row.metric.instance !== target) ||
        !(age >= -60 && age < 90)
      )
        blocked.push('Missing, stale or inconsistent scrape for ' + job)
    }
    const pilot = name => sample(values, 'valo-pilot', name)
    if (pilot('valo_hardened') !== 1 || pilot('valo_ready') !== 1)
      blocked.push('Hardened runtime missing or unready')
    const discovered = 'prometheus_notifications_alertmanagers_discovered'
    if (!(sample(values, 'prometheus', discovered) >= 1)) blocked.push('No Alertmanager discovered')
    for (const [name, limit, label] of [
      ['backup', 7200, 'backup'],
      ['replica', 7200, 'replica'],
      ['immutable_replica', 7200, 'immutable retention'],
      ['recovery', 35 * 86400, 'recovery'],
      ['independent_recovery', 35 * 86400, 'independent recovery'],
      ['oncall', 35 * 86400, 'responder acknowledgement and resolution'],
    ]) {
      const metric = 'valo_' + name + '_last_success_timestamp_seconds'
      const age = now - sample(values, 'valo-recovery', metric)
      if (!(age >= -60 && age <= limit)) blocked.push('Missing or stale ' + label + ' evidence')
    }
    const replica = sample(values, 'valo-recovery', 'valo_replica_last_success_timestamp_seconds')
    const locked = sample(
      values,
      'valo-recovery',
      'valo_immutable_replica_last_success_timestamp_seconds',
    )
    if (Number.isFinite(locked) && Number.isFinite(replica) && locked !== replica)
      blocked.push('Immutable retention refers to a different replica')
    const duration = sample(values, 'valo-recovery', 'valo_recovery_duration_seconds')
    if (!(duration > 0 && duration <= 7200))
      blocked.push('Restore duration missing or over two hours')
  }
  const groups = rules?.data?.groups
  const named = Array.isArray(groups) ? groups.filter(item => item?.name === 'valo-pilot') : []
  const alerts = named.length === 1 && named[0].rules
  if (rules?.status !== 'success' || !Array.isArray(alerts))
    blocked.push('Pilot alert rules unavailable')
  else
    for (const name of requiredAlerts) {
      const matches = alerts.filter(item => item?.name === name)
      const rule = matches.length === 1 ? matches[0] : null
      if (
        rule?.health !== 'ok' ||
        rule.state !== 'inactive' ||
        !(Math.abs(Date.parse(rule.lastEvaluation) / 1000 - now) < 90)
      )
        blocked.push(name + ' missing, unhealthy, stale or active')
    }
  return {
    checkedAt: new Date(now * 1000).toISOString(),
    technicalChecksPassed: blocked.length === 0,
    oncallRouteRecognised: oncall,
    blocked,
    liveAuthorised: false,
    scope: 'Fictional-data rehearsal only',
    openDecisions: register
      .filter(entry => entry.status.startsWith('Open'))
      .map(entry => entry.topic),
  }
}

if (import.meta.main) {
  try {
    const report = await readiness()
    console.log(JSON.stringify(report, null, 2))
    if (!report.technicalChecksPassed) process.exitCode = 1
  } catch {
    console.error('Could not verify local pilot readiness. Keep ingress closed.')
    process.exitCode = 1
  }
}

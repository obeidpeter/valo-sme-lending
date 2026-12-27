// Read-only acceptance checks for the single-host deployment. Run on the host
// from the reviewed operator checkout, without access to any database secrets.
import { register } from '../ui/decisions.mjs'

const requiredAlerts = [
  'ValoUnavailable',
  'ValoUnsafeConfiguration',
  'ValoServerErrors',
  'ValoSlowRequests',
  'ValoDatabaseQueue',
  'ValoAccessDenials',
  'ValoBackupStale',
  'ValoReplicaStale',
  'ValoRestoreOverdue',
  'ValoRestoreSlow',
  'ValoAlertDelivery',
]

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
      'valo_backup_last_success_timestamp_seconds|' +
      'valo_recovery_last_success_timestamp_seconds|valo_recovery_duration_seconds|prometheus_notifications_alertmanagers_discovered",' +
      'job=~"valo-pilot|valo-recovery|prometheus|alertmanager"}',
  )
  const [probe, metrics, rules] = await Promise.all(
    ['8767/readyz', '9090/api/v1/query?query=' + query, '9090/api/v1/rules?type=alert'].map(path =>
      read(path).catch(() => null),
    ),
  )
  if (probe?.ready !== true) blocked.push('Local readiness probe failed')
  const values = metrics?.data?.result
  if (metrics?.status !== 'success' || !Array.isArray(values))
    blocked.push('Prometheus unavailable')
  else {
    function sample(job, name) {
      const rows = values.filter(row => row.metric.job === job && row.metric.__name__ === name)
      if (rows.length !== 1) return NaN
      const value = Number(rows[0].value[1])
      return Number.isFinite(value) ? value : NaN
    }
    for (const job of ['valo-pilot', 'valo-recovery', 'prometheus', 'alertmanager'])
      if (sample(job, 'up') !== 1) blocked.push('Scrape unavailable for ' + job)
    if (sample('valo-pilot', 'valo_hardened') !== 1 || sample('valo-pilot', 'valo_ready') !== 1)
      blocked.push('Hardened runtime missing or unready')
    if (!(sample('prometheus', 'prometheus_notifications_alertmanagers_discovered') >= 1))
      blocked.push('No Alertmanager discovered')
    for (const [name, limit] of [
      ['backup', 7200],
      ['replica', 7200],
      ['recovery', 35 * 86400],
    ]) {
      const age = now - sample('valo-recovery', 'valo_' + name + '_last_success_timestamp_seconds')
      if (!(age >= -60 && age <= limit)) blocked.push('Missing or stale ' + name + ' evidence')
    }
    const duration = sample('valo-recovery', 'valo_recovery_duration_seconds')
    if (!(duration > 0 && duration <= 7200))
      blocked.push('Restore duration missing or over two hours')
  }
  const group = rules?.data?.groups?.find(item => item.name === 'valo-pilot')
  if (rules?.status !== 'success' || !Array.isArray(group?.rules))
    blocked.push('Pilot alert rules unavailable')
  else
    for (const name of requiredAlerts) {
      const rule = group.rules.find(item => item.name === name)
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

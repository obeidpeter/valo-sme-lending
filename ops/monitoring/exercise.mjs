// An explicit, bounded Alertmanager exercise. A 200 response never proves delivery.
import { randomBytes } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'

const origin = 'http://127.0.0.1:9093/api/v2/'
const exercise = /^ValoPilotExercise[0-9a-f]{16}$/
const lifetime = 15 * 60 * 1000

// Alertmanager returns its normalised YAML with secrets elided. Recognise only
// the dedicated pilot routes. An unknown format must remain unverified.
function configSections(config) {
  if (typeof config !== 'string') return {}
  const [routes, receivers, extra] = config.split('\nreceivers:\n')
  if (!receivers || extra !== undefined) return {}
  return { routes, receivers }
}

export function oncallConfigured(config) {
  const { routes, receivers } = configSections(config)
  if (!receivers) return false
  const groups = routes.split('\n  - receiver: valo-oncall\n')
  const details = receivers.split(/^- name: /m).filter(item => item.startsWith('valo-oncall\n'))
  if (details.length !== 1 || groups.length !== 3) return false
  const lines = details[0].split('\n').map(line => line.trim())
  const checkRoute = (rule, alert, level) => {
    const matchers = rule
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.startsWith('- '))
    return (
      matchers.length === 3 &&
      matchers.includes('- service="valo-pilot"') &&
      matchers.includes('- alertname=~"' + alert + '"') &&
      matchers.includes('- severity' + level)
    )
  }
  return (
    checkRoute(groups[1], 'Valo[A-Za-z0-9]{1,64}', '=~"warning|critical"') &&
    checkRoute(groups[2], 'ValoPilotExercise[0-9a-f]{16}', '="exercise"') &&
    lines.includes('pagerduty_configs:') &&
    lines.includes('- send_resolved: true') &&
    lines.some(line => line.startsWith('routing_key_file: /')) &&
    lines.includes('url: https://events.pagerduty.com/v2/enqueue') &&
    lines.includes('follow_redirects: false')
  )
}

function localConfigured(config) {
  const { routes, receivers } = configSections(config)
  if (!receivers || !routes.includes('\n  receiver: local-events\n')) return false
  const lines = receivers.split('\n').map(line => line.trim())
  const entries = lines.filter(line => line.startsWith('- ') || line.endsWith('_configs:'))
  return entries.join('|') === '- name: local-events|webhook_configs:|- send_resolved: true'
}

export function message(record, mode, at, resolving) {
  const start = Date.parse(record.startedAt)
  if (
    !exercise.test(record.name) ||
    record.mode !== mode ||
    !['local', 'oncall'].includes(mode) ||
    !(at >= start && at < start + lifetime)
  )
    throw Error('Invalid or expired exercise')
  return {
    labels: {
      service: mode === 'local' ? 'valo-local' : 'valo-pilot',
      severity: 'exercise',
      alertname: record.name,
    },
    annotations: {
      summary: 'TEST ONLY. Acknowledge the Valo pilot exercise and confirm recovery.',
    },
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(resolving ? at : start + lifetime).toISOString(),
  }
}

async function request(path, data) {
  const response = await fetch(origin + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    method: data ? 'POST' : 'GET',
    ...(data && { headers: { 'content-type': 'application/json' }, body: JSON.stringify([data]) }),
  })
  if (response.status !== 200) throw Error()
  return data ? response.text() : response.json()
}

async function run() {
  process.umask(0o077)
  const [action, flag, file] = process.argv.slice(2)
  const mode = flag === '--send-oncall' ? 'oncall' : flag === '--local' ? 'local' : null
  if (process.argv.length !== 5 || !file || !mode || !['start', 'resolve'].includes(action))
    throw Error()
  const active = (await request('status')).config.original
  if (!(mode === 'oncall' ? oncallConfigured(active) : localConfigured(active))) throw Error()
  const at = Date.now()
  const record =
    action === 'start'
      ? {
          name: 'ValoPilotExercise' + randomBytes(8).toString('hex'),
          mode,
          startedAt: new Date(at).toISOString(),
        }
      : JSON.parse(await readFile(file, 'utf8'))
  const payload = message(record, mode, at, action === 'resolve')
  // Save the ID before contacting Alertmanager, even if its response is lost.
  if (action === 'start')
    await writeFile(file, JSON.stringify(record) + '\n', { mode: 0o600, flag: 'wx', flush: true })
  await request('alerts', payload)
  console.log(
    JSON.stringify({
      event: 'alertmanager_accepted',
      action,
      mode,
      name: record.name,
      at: new Date().toISOString(),
    }),
  )
}

if (import.meta.main) {
  try {
    await run()
  } catch {
    console.error(
      'Exercise failed. Check the active receiver, exercise age and private record. Verify any pending page.',
    )
    process.exitCode = 1
  }
}

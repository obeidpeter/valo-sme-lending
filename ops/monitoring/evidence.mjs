// Import only the completion timestamp of a drill signed by a trusted reviewer.
// Neither a local restore nor an Alertmanager response may mint this evidence.
import { createPublicKey, randomUUID, verify } from 'node:crypto'
import { constants } from 'node:fs'
import { chmod, open, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'

function requireCheck(ok) {
  if (!ok) throw Error('Invalid drill evidence')
}

function identifier(value) {
  requireCheck(typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,80}$/.test(value))
}

function moment(value) {
  const n = Date.parse(value)
  requireCheck(Number.isFinite(n) && new Date(n).toISOString() === value)
  return n
}

export function assess(raw, signature, key, kind, environment, now = Date.now()) {
  requireCheck(raw.length < 16384 && signature.length === 64 && key.asymmetricKeyType === 'ed25519')
  requireCheck(verify(null, raw, key, signature))
  const report = JSON.parse(raw.toString('utf8'))
  identifier(environment)
  requireCheck(report.schema === 1 && report.environment === environment && report.kind === kind)
  identifier(report.reference)
  const started = moment(report.startedAt)
  const completed = moment(report.completedAt)
  requireCheck(started < completed && completed <= now && now - completed <= 35 * 86400000)
  if (kind === 'oncall') {
    requireCheck(/^ValoPilotExercise[0-9a-f]{16}$/.test(report.exercise))
    identifier(report.responderRef)
    const delivered = moment(report.deliveredAt)
    const ack = moment(report.acknowledgedAt)
    const resolved = moment(report.resolvedAt)
    requireCheck(
      started <= delivered && delivered <= ack && ack < resolved && resolved <= completed,
    )
    requireCheck(report.channel === 'pagerduty' && report.receivedResolution === true)
  } else {
    requireCheck(kind === 'recovery')
    identifier(report.sourceSite)
    identifier(report.recoverySite)
    requireCheck(report.sourceSite.toLowerCase() !== report.recoverySite.toLowerCase())
    requireCheck(/^[a-f0-9]{64}$/.test(report.archiveSha256))
    requireCheck(typeof report.objectVersion === 'string' && report.objectVersion !== 'null')
    requireCheck(/^[a-zA-Z0-9._+-]{1,1024}$/.test(report.objectVersion))
    const snapshot = moment(report.snapshotAt)
    const retrieved = moment(report.retrievedAt)
    requireCheck(snapshot <= started && started <= retrieved && retrieved < completed)
    requireCheck(moment(report.retainedUntil) > completed && completed - started <= 7200000)
    for (const field of [
      'signatureVerified',
      'separateFailureDomain',
      'ledgerMatched',
      'runtimeChecked',
      'sessionsExcluded',
    ])
      requireCheck(report[field] === true)
  }
  return {
    metric: kind === 'oncall' ? 'oncall' : 'independent_recovery',
    timestamp: Math.floor(completed / 1000),
  }
}

async function boundedFile(path) {
  requireCheck(isAbsolute(path))
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const entry = await file.stat()
    requireCheck(entry.isFile() && !(entry.mode & 0o022) && entry.size <= 16384)
    return await file.readFile()
  } finally {
    await file.close()
  }
}

export async function publish(directory, evidence) {
  requireCheck(isAbsolute(directory) && (await realpath(directory)) === directory)
  const dir = await stat(directory)
  requireCheck(dir.uid === process.getuid() && !(dir.mode & 0o022))
  const { metric, timestamp } = evidence
  requireCheck(
    ['oncall', 'independent_recovery'].includes(metric) && Number.isSafeInteger(timestamp),
  )
  const target = join(directory, 'valo-' + metric + '.prom')
  const name = 'valo_' + metric + '_last_success_timestamp_seconds'
  const lock = target + '.lock'
  const tmp = join(directory, '.' + randomUUID())
  const guard = await open(lock, 'wx', 0o600)
  try {
    let previous
    try {
      previous = await readFile(target, 'utf8')
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    if (previous !== undefined) {
      const value = Number(previous.split(' ')[1])
      requireCheck(previous === name + ' ' + value + '\n' && timestamp > value)
    }
    await writeFile(tmp, name + ' ' + timestamp + '\n', { flag: 'wx', mode: 0o600, flush: true })
    await chmod(tmp, 0o640)
    await rename(tmp, target)
  } finally {
    await guard.close()
    await unlink(lock)
  }
}

if (import.meta.main) {
  try {
    process.umask(0o077)
    const [kind, record, signature] = process.argv.slice(2)
    requireCheck(process.argv.length === 5 && ['oncall', 'recovery'].includes(kind))
    const key =
      kind === 'oncall' ? process.env.ONCALL_REVIEW_KEY_FILE : process.env.DR_REVIEW_KEY_FILE
    const result = assess(
      await boundedFile(record),
      await boundedFile(signature),
      createPublicKey(await boundedFile(key)),
      kind,
      process.env.VALO_ENVIRONMENT,
    )
    await publish(process.env.DR_METRICS_DIRECTORY, result)
    console.log(JSON.stringify({ event: 'drill_evidence_verified', ...result }))
  } catch {
    console.error(
      'Drill evidence rejected. Verify the signed record, reviewer key, environment, timestamps and output permissions.',
    )
    process.exitCode = 1
  }
}

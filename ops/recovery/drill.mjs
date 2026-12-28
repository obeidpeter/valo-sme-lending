// Exercise a populated, disposable integration database. Do not run on pilot data.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkRuntime, openPool } from '../../backend/db.mjs'
import { copyBundle } from './recovery.mjs'

const url = new URL(process.env.TEST_DATABASE_URL)
assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname))
assert.ok(!process.env.DATABASE_URL && !process.env.MIGRATION_DATABASE_URL)
const original = openPool(url.href)
const target = 'valo_restore_' + randomUUID().replaceAll('-', '')
const dir = await mkdtemp(join(tmpdir(), 'valo-drill-'))
const file = name => join(dir, name)
const store = (name, data) => writeFile(file(name), data, { mode: 0o600 })
const env = {
  PATH: process.env.PATH,
  BACKUP_DATABASE_URL_FILE: file('source'),
  BACKUP_SIGNING_KEY_FILE: file('signing'),
  BACKUP_RECIPIENT_FILE: file('recipient'),
  BACKUP_DIRECTORY: dir,
  RESTORE_DATABASE_URL_FILE: file('maintenance'),
  RESTORE_VERIFY_KEY_FILE: file('verify'),
  RESTORE_IDENTITY_FILE: file('identity'),
  DR_METRICS_DIRECTORY: dir,
}
function run(args, ok = true) {
  const command = fileURLToPath(new URL('./recovery.mjs', import.meta.url))
  const output = spawnSync(process.execPath, [command, ...args], {
    env,
    encoding: 'utf8',
    timeout: 90000,
  })
  assert.equal(output.status, ok ? 0 : 1, output.stderr)
  if (!ok) {
    assert.equal(output.stdout, '')
    assert.match(output.stderr, /Pilot recovery failed during/)
    return
  }
  return JSON.parse(output.stdout)
}

async function replicaChecks(bundle) {
  // Exercise the copy mechanism in private temporary directories without needing
  // a remote mount or giving CI permission to mount a filesystem.
  const replica = await mkdtemp(file('replica-'))
  const hashes = {}
  const archives = file('archives')
  const source = join(archives, bundle)
  for (const name of await readdir(source)) {
    hashes[name] = createHash('sha256')
      .update(await readFile(join(source, name)))
      .digest('hex')
  }
  const copy = (destination, expected = hashes) =>
    copyBundle(dir, destination, bundle, 123, expected)
  await symlink(replica, file('alias'))
  await assert.rejects(copy(file('alias')))
  await assert.rejects(copy(file('absent')))
  await assert.rejects(copy(replica, { ...hashes, 'manifest.sig': 'wrong' }))
  assert.deepEqual(await readdir(replica), [])
  assert.ok(!(await readdir(dir)).includes('valo-replica.prom'))
  await copy(replica)
  const metric = 'valo_replica_last_success_timestamp_seconds 123\n'
  assert.equal(await readFile(file('valo-replica.prom'), 'utf8'), metric)
  await assert.rejects(copy(replica))
  assert.deepEqual((await readdir(join(replica, bundle))).sort(), Object.keys(hashes).sort())
  // The real command must reject an ordinary directory on the original disk.
  env.BACKUP_REPLICA_DIRECTORY = replica
  run(['backup'], false)
  delete env.BACKUP_REPLICA_DIRECTORY
  assert.equal((await readdir(archives)).length, 2)
  assert.deepEqual(await readdir(replica), [bundle])
  assert.equal(await readFile(file('valo-replica.prom'), 'utf8'), metric)
  return join(replica, bundle)
}

async function drill() {
  await store('source', url.href)
  const maintenance = new URL(url)
  maintenance.pathname = '/postgres'
  await store('maintenance', maintenance.href)
  const keys = generateKeyPairSync('ed25519')
  await store('signing', keys.privateKey.export({ type: 'pkcs8', format: 'pem' }))
  await store('verify', keys.publicKey.export({ type: 'spki', format: 'pem' }))
  execFileSync('age-keygen', ['-o', file('identity')], { stdio: 'ignore' })
  await store('recipient', execFileSync('age-keygen', ['-y', file('identity')]))

  const {
    rows: [source],
  } = await original.query('SELECT count(*) FROM pilot.servicing_events')
  assert.ok(
    Number(source.count) > 0,
    'Populate this disposable database with npm run test:backend first.',
  )
  await original.query(
    `INSERT INTO pilot.browser_sessions VALUES ($1,'pending','{}',now()+interval '1 minute')`,
    [randomBytes(32)],
  )
  const { bundle } = run(['backup'])
  const archive = file('archives/' + bundle)
  assert.deepEqual((await readdir(archive)).sort(), [
    'manifest.age',
    'manifest.sig',
    'pilot.dump.age',
  ])
  const backupMetric = await readFile(file('valo-backup.prom'), 'utf8')
  assert.match(backupMetric, /^valo_backup_last_success_timestamp_seconds [0-9]+\n$/)
  const command = ['restore', archive, target]
  // Neither corruption nor a failed backup may be mistaken for recovery.
  for (const part of ['manifest.sig', 'pilot.dump.age']) {
    const path = join(archive, part)
    const data = await readFile(path)
    if (part.endsWith('.age'))
      assert.ok(data.toString('ascii', 0, 22).startsWith('age-encryption.org/v1'))
    await writeFile(path, data.subarray(0, data.length - 1))
    run(command, false)
    await writeFile(path, data)
  }
  const missing = new URL(url)
  missing.pathname = '/' + target
  await store('source', missing.href)
  run(['backup'], false)
  assert.deepEqual(await readdir(file('archives')), [bundle])
  assert.equal(await readFile(file('valo-backup.prom'), 'utf8'), backupMetric)
  run(['restore', archive, 'postgres'], false)
  await store('source', url.href)
  const replica = await replicaChecks(bundle)
  const last = await readFile(file('valo-replica.prom'), 'utf8')
  env.VALO_S3_CONFIG = file('absent-s3-config')
  run(['backup'], false)
  delete env.VALO_S3_CONFIG
  assert.equal((await readdir(file('archives'))).length, 3)
  assert.equal(await readFile(file('valo-replica.prom'), 'utf8'), last)
  const transport = fileURLToPath(new URL('./offsite.py', import.meta.url))
  const zip = file(bundle + '.zip')
  const retrieve = await mkdtemp(file('retrieved-'))
  const offsite = args =>
    JSON.parse(
      execFileSync('python3', ['-IB', transport, ...args], {
        env: { PATH: env.PATH },
        encoding: 'utf8',
        timeout: 60000,
      }),
    )
  const record = offsite(['pack', replica, zip])
  assert.equal(record.bundle, bundle)
  assert.equal(
    offsite(['unpack', zip, record.sha256, retrieve]).event,
    'retrieved_for_verification',
  )
  const returned = join(retrieve, bundle)
  const unexpected = join(retrieve, 'wrong-name')
  await rename(returned, unexpected)
  run(['restore', unexpected, target], false)
  await rename(unexpected, returned)
  const link = file('linked-archive')
  await symlink(returned, link)
  run(['restore', link, target], false)
  assert.equal(run(['restore', returned, target]).event, 'restore_verified')
  run(command, false)
  assert.match(
    await readFile(file('valo-recovery.prom'), 'utf8'),
    /valo_recovery_last_success_timestamp_seconds [0-9]+/,
  )
  const copy = new URL(url)
  copy.pathname = '/' + target
  const db = openPool(copy.href)
  try {
    assert.deepEqual((await db.query('SELECT count(*) FROM pilot.servicing_events')).rows, [source])
    assert.equal((await db.query('SELECT FROM pilot.browser_sessions')).rowCount, 0)
    assert.equal(
      (
        await db.query(
          'SELECT FROM pg_database WHERE datname=current_database() AND datacl IS NULL',
        )
      ).rowCount,
      0,
    )
    // Reconnect as a fresh runtime login to exercise role switching and the release checks.
    copy.username = 'drill_' + randomUUID().replaceAll('-', '')
    copy.password = randomUUID()
    await db.query(`CREATE ROLE ${copy.username} LOGIN NOINHERIT PASSWORD '${copy.password}'`)
    const api = openPool(copy.href)
    try {
      await db.query(`GRANT valo_api TO ${copy.username}`)
      await db.query(`GRANT CONNECT ON DATABASE ${target} TO ${copy.username}`)
      await checkRuntime(api)
    } finally {
      await api.end()
      await db.query(`REVOKE CONNECT ON DATABASE ${target} FROM ${copy.username}`)
      await db.query(`DROP ROLE ${copy.username}`)
    }
  } finally {
    await db.end()
  }
  console.log(
    'Encrypted backup, replica, corruption, isolated restore, no-overwrite and runtime checks passed.',
  )
}

try {
  await drill()
} finally {
  await original.end()
  await rm(dir, { recursive: true, force: true })
}

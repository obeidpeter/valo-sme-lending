// No URLs or keys on the command line. Never echo database or tool diagnostics
// here, as they can contain credentials, names or whole rows of borrower data.
import { spawn, spawnSync } from 'node:child_process'
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  randomUUID,
  sign,
  verify,
} from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { openPool } from '../../backend/db.mjs'
import { migrationFiles } from '../../backend/schema.mjs'

const settings = process.env
const tools = { PATH: settings.PATH, LC_ALL: 'C' }
let stage = 'configuration'
function ensure(ok) {
  if (!ok) throw Error('Recovery precondition failed')
}

async function secret(path) {
  ensure(isAbsolute(path))
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const file = await handle.stat()
    ensure(file.isFile() && !(file.mode & 0o077) && file.size < 16384)
    return (await handle.readFile('utf8')).trim()
  } finally {
    await handle.close()
  }
}

function run(tool, args, input = '') {
  const child = spawnSync(tool, args, { env: tools, input, timeout: 30000 })
  ensure(child.status === 0)
  return child.stdout
}

async function checksum(path) {
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(path)) digest.update(chunk)
  return digest.digest('hex')
}

// Use the same TLS and URL checks as the API. Pass only explicitly selected
// libpq parameters. In particular, do not inherit PGOPTIONS or PGSERVICE.
async function postgres(connection, work) {
  const db = openPool(connection)
  const url = new URL(connection)
  const env = {
    ...tools,
    PGHOST: url.searchParams.get('host') || url.hostname.replace(/^\[|\]$/g, ''),
    PGPORT: url.port || '5432',
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    PGUSER: decodeURIComponent(url.username),
    PGSSLMODE: url.searchParams.get('sslmode') || 'disable',
    PGCONNECT_TIMEOUT: '5',
  }
  const dir = await mkdtemp(join(tmpdir(), 'valo-pg-'))
  try {
    ensure(env.PGHOST && env.PGUSER && /^[a-zA-Z0-9_-]+$/.test(env.PGDATABASE))
    if (env.PGSSLMODE === 'verify-full')
      env.PGSSLROOTCERT = settings.NODE_EXTRA_CA_CERTS || 'system'
    if (url.password) {
      const password = decodeURIComponent(url.password)
      ensure(!/[\r\n]/.test(password))
      env.PGPASSFILE = join(dir, 'pass')
      await writeFile(env.PGPASSFILE, '*:*:*:*:' + password.replace(/[:\\]/g, '\\$&') + '\n', {
        mode: 0o600,
      })
    }
    const client = await db.connect()
    try {
      await client.query('SET search_path=pg_catalog')
      await client.query("SET TIME ZONE 'UTC'")
      await client.query('SET row_security=off')
      await client.query("SET statement_timeout='10min'")
      await client.query("SET idle_in_transaction_session_timeout='1h'")
      await client.query("SET lock_timeout='15s'")
      const {
        rows: [result],
      } = await client.query(
        `SELECT current_database() AS name,current_setting('server_version_num')::int/10000 AS version`,
      )
      ensure(result.name === env.PGDATABASE && result.version === 17)
      return await work(client, env)
    } finally {
      client.release()
    }
  } finally {
    await db.end()
    await rm(dir, { recursive: true, force: true })
  }
}

function exit(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', code => (code === 0 ? resolve() : reject(Error('Tool failed'))))
  })
}

// A successful encryptor can still wrap a truncated dump. Require both exit
// statuses AND a complete pipe before calling either operation successful.
async function transfer(source, target, env, output = 'ignore') {
  const left = spawn(source[0], source.slice(1), {
    env: source[0] === 'age' ? tools : env,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  const right = spawn(target[0], target.slice(1), {
    env: target[0] === 'age' ? tools : env,
    stdio: ['pipe', output, 'ignore'],
  })
  const results = await Promise.allSettled([
    exit(left),
    exit(right),
    pipeline(left.stdout, right.stdin),
  ])
  ensure(results.every(result => result.status === 'fulfilled'))
}

async function releaseHistory() {
  return (await migrationFiles()).map(({ name, digest }) => ({ name, digest }))
}

// The exported snapshot keeps validation and pg_dump on the same side of any
// concurrent repayment. Hash per row first so only short digests need sorting.
async function inventory(client) {
  const { rows: history } = await client.query(
    'SELECT name,digest FROM pilot.migrations ORDER BY name',
  )
  ensure(JSON.stringify(history) === JSON.stringify(await releaseHistory()))
  const { rows: tables } = await client.query(
    `SELECT relname,relrowsecurity FROM pg_class WHERE relnamespace='pilot'::regnamespace AND relkind='r'
     AND relname<>'browser_sessions' ORDER BY relname COLLATE "C"`,
  )
  const records = []
  for (const { relname, relrowsecurity } of tables) {
    ensure(/^[a-z_][a-z0-9_]*$/.test(relname))
    const {
      rows: [row],
    } = await client.query({
      query_timeout: 610000,
      text: `SELECT count(*) AS count,encode(sha256(coalesce(string_agg(digest,''::bytea ORDER BY digest),''::bytea)),'hex') AS hash
       FROM (SELECT sha256(convert_to(to_jsonb(t)::text,'UTF8')) AS digest FROM pilot."${relname}" t) checks`,
    })
    records.push({ relname, relrowsecurity, ...row })
  }
  return { history, records }
}

async function publishMetrics(dir, file, values) {
  const temporary = join(dir, '.' + randomUUID())
  const data = Object.entries(values)
    .map(([name, value]) => name + ' ' + value + '\n')
    .join('')
  await writeFile(temporary, data, { mode: 0o600, flag: 'wx' })
  await chmod(temporary, 0o640)
  await rename(temporary, join(dir, file + '.prom'))
}

async function sync(path) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

// Publish only the three sealed files. The recovery key never visits this host.
// Staging and rename are on the destination filesystem, independent of local publication.
export async function copyBundle(state, destination, bundle, timestamp, expected) {
  ensure(isAbsolute(destination) && (await realpath(destination)) === destination)
  const dir = await stat(destination)
  ensure(dir.isDirectory() && dir.uid === process.getuid() && !(dir.mode & 0o077))
  ensure(/^valo-[a-zA-Z0-9.-]+$/.test(bundle))
  const staging = await mkdtemp(join(destination, '.partial-'))
  try {
    for (const name of ['pilot.dump.age', 'manifest.age', 'manifest.sig']) {
      const copy = join(staging, name)
      await copyFile(join(state, 'archives', bundle, name), copy, constants.COPYFILE_EXCL)
      await sync(copy)
      ensure((await checksum(copy)) === expected[name])
    }
    await sync(staging)
    await rename(staging, join(destination, bundle))
    await sync(destination)
    await publishMetrics(state, 'valo-replica', {
      valo_replica_last_success_timestamp_seconds: timestamp,
    })
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

async function backup() {
  const connection = await secret(settings.BACKUP_DATABASE_URL_FILE)
  const key = createPrivateKey(await secret(settings.BACKUP_SIGNING_KEY_FILE))
  const recipient = (await readFile(settings.BACKUP_RECIPIENT_FILE, 'utf8')).trim()
  ensure(key.asymmetricKeyType === 'ed25519' && /^age1[a-z0-9]{58}$/.test(recipient))
  const state = settings.BACKUP_DIRECTORY
  const archives = join(state, 'archives')
  await mkdir(archives, { recursive: true, mode: 0o700 })
  ensure(!((await stat(archives)).mode & 0o077))
  const partial = await mkdtemp(join(archives, '.partial-'))
  const archive = join(partial, 'pilot.dump.age')
  try {
    stage = 'consistent snapshot and encrypted dump'
    const manifest = await postgres(connection, async (client, env) => {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
      await client.query("SELECT pg_advisory_xact_lock_shared(hashtext('valo.pilot.migrations'))")
      const {
        rows: [{ snapshot, at }],
      } = await client.query('SELECT pg_export_snapshot() AS snapshot,now() AS at')
      const catalog = await inventory(client)
      const output = await open(archive, 'wx', 0o600)
      try {
        await transfer(
          [
            'pg_dump',
            '--no-password',
            '--format=custom',
            '--schema=pilot',
            '--exclude-table-data=pilot.browser_sessions',
            '--lock-wait-timeout=15s',
            '--snapshot=' + snapshot,
          ],
          ['age', '--encrypt', '--recipient', recipient],
          env,
          output.fd,
        )
        await output.sync()
      } finally {
        await output.close()
      }
      await client.query('COMMIT')
      const bundle = 'valo-' + at.toISOString().replaceAll(':', '-') + '-' + randomUUID()
      return { bundle, at, catalog, sha256: await checksum(archive) }
    })
    stage = 'signed manifest and publication'
    const encrypted = run('age', ['--encrypt', '--recipient', recipient], JSON.stringify(manifest))
    await writeFile(join(partial, 'manifest.age'), encrypted, { mode: 0o600, flush: true })
    const signature = sign(null, encrypted, key)
    await writeFile(join(partial, 'manifest.sig'), signature, {
      mode: 0o600,
      flush: true,
    })
    const bundle = manifest.bundle
    await sync(partial)
    await rename(partial, join(archives, bundle))
    await sync(archives)
    const timestamp = Math.floor(manifest.at.getTime() / 1000)
    await publishMetrics(state, 'valo-backup', {
      valo_backup_last_success_timestamp_seconds: timestamp,
    })
    const replica = settings.BACKUP_REPLICA_DIRECTORY
    const remote = settings.VALO_S3_CONFIG
    let receipt
    stage = 'replication configuration after successful local publication'
    ensure(replica === undefined || remote === undefined)
    if (remote !== undefined) {
      stage = 'locked off-site publication and version read-back'
      ensure(isAbsolute(remote))
      // Never pass database credentials, the age identity or the signing key to the uploader.
      const result = spawnSync(
        'python3',
        ['-IB', join(import.meta.dirname, 'offsite.py'), 'put', join(archives, bundle)],
        {
          env: { ...tools, VALO_S3_CONFIG: remote },
          timeout: 2400000,
          maxBuffer: 16384,
          encoding: 'utf8',
        },
      )
      ensure(result.status === 0)
      receipt = JSON.parse(result.stdout)
      ensure(
        receipt.event === 'locked_replica_verified' &&
          receipt.bundle === bundle &&
          /^[a-f0-9]{64}$/.test(receipt.sha256) &&
          receipt.versionId &&
          receipt.versionId !== 'null' &&
          Date.parse(receipt.retainUntil) > Date.now(),
      )
      const receipts = join(state, 'receipts')
      await mkdir(receipts, { recursive: true, mode: 0o700 })
      ensure((await realpath(receipts)) === receipts && !((await stat(receipts)).mode & 0o077))
      await writeFile(join(receipts, bundle + '.json'), JSON.stringify(receipt) + '\n', {
        flag: 'wx',
        mode: 0o600,
        flush: true,
      })
      await sync(receipts)
      await publishMetrics(state, 'valo-replica', {
        valo_replica_last_success_timestamp_seconds: timestamp,
        valo_immutable_replica_last_success_timestamp_seconds: timestamp,
      })
    }
    if (replica !== undefined) {
      stage = 'off-site replication after successful local publication'
      // Reject a missing mount, a fallback to a directory on the local disk or
      // a bind mount on the same device. The operator still verifies the remote identity.
      ensure(isAbsolute(replica))
      run('mountpoint', ['--quiet', '--', dirname(replica)])
      ensure((await stat(replica)).dev !== (await stat(archives)).dev)
      await copyBundle(state, replica, bundle, timestamp, {
        'pilot.dump.age': manifest.sha256,
        'manifest.age': createHash('sha256').update(encrypted).digest('hex'),
        'manifest.sig': createHash('sha256').update(signature).digest('hex'),
      })
    }
    console.log(
      JSON.stringify({
        event: 'backup_complete',
        bundle,
        at: manifest.at,
        replicated: replica !== undefined || !!receipt,
        receipt,
      }),
    )
  } finally {
    await rm(partial, { recursive: true, force: true })
  }
}

async function restore(bundle, name) {
  const started = Date.now()
  ensure(/^valo_restore_[a-z0-9_]{1,40}$/.test(name))
  const connection = await secret(settings.RESTORE_DATABASE_URL_FILE)
  const maintenance = new URL(connection)
  ensure(maintenance.pathname === '/postgres')
  const identity = settings.RESTORE_IDENTITY_FILE
  ensure((await secret(identity)).includes('AGE-SECRET-KEY-1'))
  const verificationKey = createPublicKey(await readFile(settings.RESTORE_VERIFY_KEY_FILE))
  const dir = await lstat(bundle)
  ensure(
    dir.isDirectory() && !(dir.mode & 0o022) && (dir.uid === process.getuid() || dir.uid === 0),
  )
  ensure((await readdir(bundle)).sort().join(',') === 'manifest.age,manifest.sig,pilot.dump.age')
  for (const name of ['manifest.age', 'manifest.sig', 'pilot.dump.age']) {
    const item = await lstat(join(bundle, name))
    ensure(
      item.isFile() && !(item.mode & 0o022) && (item.uid === process.getuid() || item.uid === 0),
    )
    if (name === 'manifest.age') ensure(item.size <= 1048576)
    if (name === 'manifest.sig') ensure(item.size === 64)
  }
  const archive = join(bundle, 'pilot.dump.age')
  stage = 'signature, archive integrity and release check'
  const sealed = await readFile(join(bundle, 'manifest.age'))
  const signature = await readFile(join(bundle, 'manifest.sig'))
  ensure(
    verificationKey.asymmetricKeyType === 'ed25519' &&
      verify(null, sealed, verificationKey, signature),
  )
  const manifest = JSON.parse(run('age', ['--decrypt', '--identity', identity], sealed).toString())
  // Old manifests predate the signed bundle ID. Keep them recoverable.
  if (manifest.bundle !== undefined) {
    ensure(manifest.bundle === basename(bundle))
    ensure(
      manifest.bundle.startsWith(
        'valo-' + new Date(manifest.at).toISOString().replaceAll(':', '-') + '-',
      ),
    )
  }
  ensure(manifest.sha256 === (await checksum(archive)))
  ensure(JSON.stringify(manifest.catalog.history) === JSON.stringify(await releaseHistory()))

  stage = 'new isolated database and roles'
  await postgres(connection, async client => {
    const role = await client.query(`SELECT FROM pg_roles WHERE rolname='valo_api'
      AND NOT (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication)`)
    ensure(role.rowCount === 1)
    // No IF NOT EXISTS, DROP, clean or reuse. Quarantine failed restores.
    await client.query(`CREATE DATABASE "${name}" WITH TEMPLATE template0 ALLOW_CONNECTIONS false`)
    await client.query(`REVOKE ALL ON DATABASE "${name}" FROM PUBLIC`)
    await client.query(`ALTER DATABASE "${name}" ALLOW_CONNECTIONS true`)
  })
  maintenance.pathname = '/' + name
  stage = 'single transaction restore'
  await postgres(maintenance.href, async (client, env) => {
    await transfer(
      ['age', '--decrypt', '--identity', identity, archive],
      [
        'pg_restore',
        '--no-password',
        '--no-owner',
        '--single-transaction',
        '--exit-on-error',
        '--dbname',
        name,
      ],
      env,
    )
    stage = 'schema, permissions, session exclusion and data verification'
    const catalog = await inventory(client)
    ensure(JSON.stringify(catalog) === JSON.stringify(manifest.catalog))
    const check = await client.query(
      `SELECT WHERE NOT EXISTS (SELECT FROM pilot.browser_sessions)
        AND has_table_privilege('valo_api','pilot.loans','SELECT')
        AND NOT has_table_privilege('valo_api','pilot.loans','DELETE')
        AND NOT has_table_privilege('valo_api','pilot.access_events','SELECT,INSERT,UPDATE,DELETE')
        AND NOT has_function_privilege('valo_api','pilot.revoke_sessions(uuid)','EXECUTE')
        AND NOT has_schema_privilege('valo_api','pilot','CREATE')
        AND NOT EXISTS (SELECT FROM pg_class WHERE relnamespace='pilot'::regnamespace
          AND pg_has_role('valo_api',relowner,'MEMBER'))`,
    )
    ensure(check.rowCount === 1)
  })
  const durationSeconds = (Date.now() - started) / 1000
  if (settings.DR_METRICS_DIRECTORY)
    await publishMetrics(settings.DR_METRICS_DIRECTORY, 'valo-recovery', {
      valo_recovery_last_success_timestamp_seconds: Math.floor(Date.now() / 1000),
      valo_recovery_duration_seconds: durationSeconds,
    })
  console.log(
    JSON.stringify({ event: 'restore_verified', database: name, at: manifest.at, durationSeconds }),
  )
}

if (import.meta.main) {
  try {
    process.umask(0o077)
    const [command, bundle, database] = process.argv.slice(2)
    if (command === 'backup' && process.argv.length === 3) await backup()
    else if (command === 'restore' && bundle && database && process.argv.length === 5)
      await restore(bundle, database)
    else throw Error('Unexpected options')
  } catch {
    console.error(
      'Pilot recovery failed during ' + stage + '. Keep any incomplete database isolated.',
    )
    process.exitCode = 1
  }
}

import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { openPool, transaction } from './db.mjs'

const folder = new URL('./migrations/', import.meta.url)

export async function migrate(pool) {
  const files = (await readdir(folder)).filter(name => /^\d{3}_[a-z0-9_]+\.sql$/.test(name)).sort()
  if (!files.length) throw Error('No migrations found.')
  await transaction(pool, async db => {
    await db.query("SELECT pg_advisory_xact_lock(hashtext('valo.pilot.migrations'))")
    await db.query('CREATE SCHEMA IF NOT EXISTS pilot')
    await db.query(
      'CREATE TABLE IF NOT EXISTS pilot.migrations (name text PRIMARY KEY, digest text NOT NULL, applied_at timestamptz DEFAULT now())',
    )
    const { rows } = await db.query('SELECT name, digest FROM pilot.migrations ORDER BY name')
    if (rows.length > files.length) throw Error('Missing applied migrations.')
    for (const [i, name] of files.entries()) {
      const sql = await readFile(new URL(name, folder), 'utf8')
      const digest = createHash('sha256').update(sql).digest('hex')
      if (i < rows.length) {
        if (rows[i].name !== name || rows[i].digest !== digest)
          throw Error(
            'Migration history differs. Restore the original migration before continuing.',
          )
        continue
      }
      await db.query(sql)
      await db.query('INSERT INTO pilot.migrations(name, digest) VALUES ($1, $2)', [name, digest])
    }
  })
}

if (import.meta.main) {
  const pool = openPool(process.env.MIGRATION_DATABASE_URL)
  try {
    await migrate(pool)
    console.log('Pilot database is up to date.')
  } finally {
    await pool.end()
  }
}

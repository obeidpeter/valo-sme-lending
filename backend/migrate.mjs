import { openPool, transaction } from './db.mjs'
import { checkHistory, migrationFiles } from './schema.mjs'

export async function migrate(pool) {
  const files = await migrationFiles()
  await transaction(pool, async db => {
    await db.query("SELECT pg_advisory_xact_lock(hashtext('valo.pilot.migrations'))")
    await db.query('CREATE SCHEMA IF NOT EXISTS pilot')
    await db.query(
      'CREATE TABLE IF NOT EXISTS pilot.migrations (name text PRIMARY KEY, digest text NOT NULL, applied_at timestamptz DEFAULT now())',
    )
    const applied = await checkHistory(db, files, true)
    for (const { name, sql, digest } of files.slice(applied)) {
      await db.query(sql)
      await db.query('INSERT INTO pilot.migrations(name, digest) VALUES ($1, $2)', [name, digest])
    }
  })
}

if (import.meta.main) {
  try {
    const pool = openPool(process.env.MIGRATION_DATABASE_URL)
    try {
      await migrate(pool)
      console.log('Pilot database is up to date.')
    } finally {
      await pool.end()
    }
  } catch {
    console.error('Migration failed. Check the owner connection, release and migration history.')
    process.exitCode = 1
  }
}

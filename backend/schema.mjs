import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'

const folder = new URL('./migrations/', import.meta.url)

export async function migrationFiles() {
  const names = (await readdir(folder)).filter(name => /^\d{3}_[a-z0-9_]+\.sql$/.test(name)).sort()
  if (!names.length) throw Error('No migrations found.')
  return Promise.all(
    names.map(async (name, index) => {
      if (Number(name.slice(0, 3)) !== index + 1)
        throw Error('Missing or duplicate migration number.')
      const sql = await readFile(new URL(name, folder), 'utf8')
      return { name, sql, digest: createHash('sha256').update(sql).digest('hex') }
    }),
  )
}

export async function checkHistory(db, files, allowPending = false) {
  const { rows } = await db.query('SELECT name, digest FROM pilot.migrations ORDER BY name')
  if (
    (!allowPending && rows.length !== files.length) ||
    rows.some(({ name, digest }, i) => files[i]?.name !== name || files[i].digest !== digest)
  )
    throw Error('Migration history differs. Check the release and applied migrations.')
  return rows.length
}

import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { Pool, type PoolClient } from 'pg'

export const fingerprint = (key: string) => createHash('sha256').update(key).digest('hex')
export function config(dedicated = false) {
  const key = process.env.TMS_API_KEY?.trim()
  const connectionString =
    (dedicated && process.env.DATABASE_URL_UNPOOLED) || process.env.DATABASE_URL
  if (!key || !connectionString) throw Error('Set TMS_API_KEY and DATABASE_URL')
  const tenant = fingerprint(key)
  const db = new Pool({
    connectionString: connectionString.replace('sslmode=require', 'sslmode=verify-full'),
    max: 6,
    connectionTimeoutMillis: 10000,
  })
  db.on('error', () => console.error('Idle database connection lost'))
  return { db, key, tenant }
}

export async function migrate(db: Pool) {
  const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8')
  await transaction(db, async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(75120)')
    await c.query(sql)
  })
}

export async function transaction<T>(db: Pool, fn: (c: PoolClient) => Promise<T>) {
  const c = await db.connect()
  try {
    await c.query('BEGIN')
    const result = await fn(c)
    await c.query('COMMIT')
    return result
  } catch (error) {
    await c.query('ROLLBACK')
    throw error
  } finally {
    c.release()
  }
}

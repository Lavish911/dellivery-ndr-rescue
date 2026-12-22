import type { Pool, PoolClient } from 'pg'
import { opener } from './opener.ts'
import type { Feed, Page, Report } from './tms.ts'

export async function savePage(c: PoolClient, tenant: string, feed: Feed, events: Report[]) {
  const rows = Array.from(new Map(events.map((e) => [e.ndr_id, e])).values()).map((x) => ({
    ...x,
    opening: opener(x),
  }))
  if (!rows.length) return
  // The NDR and its one opening message commit together.
  await c.query(
    `WITH batch AS (
      SELECT * FROM jsonb_to_recordset($2::jsonb) AS b(ndr_id text, awb text, brand text,
        reason text, attempt_no int, attempted_at timestamptz, language text, opening text, contact_tag text)
    ), saved AS (
      INSERT INTO ndr(tenant,ndr_id,awb,brand,reason,attempt_no,attempted_at,language,status,contact_tag)
        SELECT $1,ndr_id,awb,brand,reason,attempt_no,attempted_at,language,$3,contact_tag FROM batch
      ON CONFLICT (tenant,ndr_id) DO UPDATE SET status=excluded.status,
        language=excluded.language, reason=excluded.reason, brand=excluded.brand,
        contact_tag=coalesce(excluded.contact_tag,ndr.contact_tag)
      RETURNING tenant,ndr_id,status
    )
    INSERT INTO conversation(tenant,ndr_id,opening)
      SELECT tenant,ndr_id,opening FROM saved JOIN batch USING(ndr_id) WHERE status='open'
      ON CONFLICT (tenant,ndr_id) DO UPDATE SET opening=excluded.opening
        WHERE conversation.opened_at IS NULL AND conversation.version=0 AND conversation.phase='collecting'`,
    [tenant, JSON.stringify(rows), feed],
  )
}

type Reader = { page: (feed: Feed, n: number) => Promise<Page> }
export async function sync(db: Pool, tenant: string, client: Reader) {
  const c = await db.connect()
  let locked = false
  const counts = { openPages: 0, closedPages: 0, openRead: 0, closedRead: 0 }
  try {
    locked = (await c.query('SELECT pg_try_advisory_lock(766,hashtext($1)) AS ok', [tenant]))
      .rows[0].ok
    if (!locked) throw Error('Sync already running')
    const cursor = (await c.query('SELECT feed,page FROM sync_cursor WHERE tenant=$1', [tenant]))
      .rows[0]
    let feed: Feed = cursor?.feed ?? 'open'
    let page: number = cursor?.page ?? 1
    for (;;) {
      const batch = await client.page(feed, page)
      const finished = feed === 'closed' && batch.next_page === null
      counts[feed === 'open' ? 'openPages' : 'closedPages']++
      counts[feed === 'open' ? 'openRead' : 'closedRead'] += batch.data.length
      const nextFeed: Feed = batch.next_page === null ? (feed === 'open' ? 'closed' : 'open') : feed
      const nextPage = batch.next_page ?? 1
      await c.query('BEGIN')
      try {
        await savePage(c, tenant, feed, batch.data)
        await c.query(
          `INSERT INTO sync_cursor(tenant,feed,page,last_complete)
          VALUES($1,$2,$3,CASE WHEN $4 THEN now() END)
          ON CONFLICT (tenant) DO UPDATE SET feed=excluded.feed,page=excluded.page,
            updated_at=now(), last_complete=coalesce(excluded.last_complete,sync_cursor.last_complete)`,
          [tenant, nextFeed, nextPage, finished],
        )
        await c.query('COMMIT')
      } catch (e) {
        await c.query('ROLLBACK')
        throw e
      }
      if (finished) return counts
      page = nextPage
      feed = nextFeed
    }
  } finally {
    // Discard the dedicated connection if releasing a session lock fails.
    try {
      if (locked) await c.query('SELECT pg_advisory_unlock(766,hashtext($1))', [tenant])
      c.release()
    } catch {
      c.release(true)
    }
  }
}

export async function inbox(db: Pool, tenant: string) {
  const { rows } = await db.query(
    `SELECT id,awb,brand,reason,attempt_no,attempted_at,language,
      CASE WHEN s.contact_tag IS NOT NULL THEN '' ELSE opening END AS opening,
      CASE WHEN s.contact_tag IS NOT NULL THEN 'stopped' ELSE phase END AS phase
    FROM ndr n JOIN conversation USING(tenant,ndr_id)
    LEFT JOIN suppression s ON s.tenant=n.tenant AND s.contact_tag=coalesce(n.contact_tag,n.awb)
    WHERE n.tenant=$1 AND (status='open' OR phase IN ('scheduled','review','writing','stopped','updated','prepaid','returned','handoff','closed'))
    ORDER BY CASE WHEN s.contact_tag IS NULL AND phase IN ('collecting','confirming','writing') THEN 0 ELSE 1 END, attempted_at DESC,awb`,
    [tenant],
  )
  const cursor = await db.query('SELECT last_complete FROM sync_cursor WHERE tenant=$1', [tenant])
  return { items: rows, lastSync: cursor.rows[0]?.last_complete ?? null, mode: 'live' }
}

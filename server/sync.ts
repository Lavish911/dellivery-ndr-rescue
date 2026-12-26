import { reports } from '../shared/metrics.ts'
import { reminder, responseWindow } from './timers.ts'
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
export async function sync(db: Pool, tenant: string, client: Reader, maxPages = Infinity) {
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
    // The sandbox appends new failures to the tail. Keep the full scan's
    // checkpoint independent of these two early reads on bounded sweeps.
    const edges = new Map<number, Page>()
    if (Number.isFinite(maxPages)) {
      const first = await client.page('open', 1)
      edges.set(1, first)
      const tail = Math.ceil(first.total / 50)
      if (tail > 1) edges.set(tail, await client.page('open', tail))
      for (const [n, edge] of edges) {
        if (feed !== 'open' || page !== n) await savePage(c, tenant, 'open', edge.data)
      }
    }
    for (;;) {
      const batch =
        (feed === 'open' ? edges.get(page) : undefined) ?? (await client.page(feed, page))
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
      if (finished || counts.openPages + counts.closedPages >= maxPages) return counts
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
    `WITH cases AS (
     SELECT c.*,n.awb,n.brand,n.reason,n.attempt_no,n.attempted_at,coalesce(c.locale,n.language) AS language,n.status,n.imported_at,
       (s.contact_tag IS NOT NULL) AS opted
     FROM ndr n JOIN conversation c USING(tenant,ndr_id)
     LEFT JOIN suppression s ON s.tenant=n.tenant AND s.contact_tag=coalesce(n.contact_tag,n.awb)
     WHERE n.tenant=$1
    ), events AS (
     SELECT e.conversation_id,
       min(e.at) FILTER (WHERE kind IN ('started','inbound','reply')) AS first_contact,
       min(e.at) FILTER (WHERE kind='inbound') AS first_inbound,
       bool_or(kind='takeover') AS assisted,bool_or(kind='handoff') AS handed,
       bool_or(kind='close_politely') AS abuse,
       count(*) FILTER(WHERE kind IN ('reply','reminder'))::int AS sends,
       count(*) FILTER(WHERE kind='reply' AND actor='operator')::int AS manual
     FROM chat_event e JOIN cases c ON c.id=e.conversation_id GROUP BY e.conversation_id
    ), jobs AS (
     SELECT j.conversation_id,bool_or(j.status IN ('blocked','review')) AS failed,
       max(j.updated_at) FILTER(WHERE j.status='verified' AND j.action<>'opt-out') AS resolved,
       max(j.action) FILTER(WHERE j.status='verified' AND j.action<>'opt-out') AS outcome
     FROM write_job j JOIN cases c ON c.id=j.conversation_id GROUP BY j.conversation_id
    )
    SELECT c.id,awb,brand,reason,attempt_no,attempted_at,language,
      CASE WHEN opted THEN '' ELSE opening END AS opening,
      CASE WHEN opted THEN 'stopped' ELSE phase END AS phase,
      CASE WHEN owner LIKE 'op:%' THEN 'Desk '||upper(substr(owner,4,6)) ELSE owner END AS owner,
      coalesce(failed,false) AS failed,coalesce(opened_at,first_contact) AS opened,coalesce(replied_at,first_inbound) AS answered,
      resolved,outcome,opted,coalesce(assisted,false) AS assisted,coalesce(handed,false) AS handoff,
      coalesce(abuse,false) AS abuse,coalesce(manual,0) AS manual,
      coalesce(sends,0)+(coalesce(opened_at,first_contact) IS NOT NULL)::int AS outbound,
      (imported_at>attempted_at+interval '30 minutes') AS historical,
      (NOT opted AND status='open' AND owner='agent' AND phase='collecting'
        AND replied_at IS NULL AND opened_at IS NOT NULL AND
        coalesce(reminded_at,opened_at) <= now() - make_interval(mins=>CASE
           WHEN reminded_at IS NULL THEN $2::int ELSE $3::int END)) AS due,
      (status='open' OR phase IN ('scheduled','review','writing','stopped','updated','prepaid','returned','handoff','closed')) AS visible
    FROM cases c LEFT JOIN events e ON e.conversation_id=c.id LEFT JOIN jobs j ON j.conversation_id=c.id
    ORDER BY CASE WHEN NOT opted AND phase IN ('handoff','draft','consented','review') THEN 0 WHEN NOT opted AND phase IN ('collecting','confirming','writing') THEN 1 ELSE 2 END,attempted_at DESC,awb`,
    [tenant, reminder, responseWindow],
  )
  const cursor = await db.query('SELECT last_complete FROM sync_cursor WHERE tenant=$1', [tenant])
  const items = rows
    .filter((r) => r.visible)
    .map(
      ({
        id,
        awb,
        brand,
        reason,
        attempt_no,
        attempted_at,
        language,
        opening,
        phase,
        owner,
        failed,
        opened,
      }) => ({
        id,
        awb,
        brand,
        reason,
        attempt_no,
        attempted_at,
        language,
        opening,
        phase,
        owner,
        failed,
        contacted: !!opened,
      }),
    )
  const cohorts = reports(rows)
  return {
    items,
    metrics: cohorts.all.all,
    reports: cohorts,
    lastSync: cursor.rows[0]?.last_complete ?? null,
    mode: 'live',
  }
}

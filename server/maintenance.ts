import type { Runtime } from './journal.ts'
import { budget, tms } from './tms.ts'
import { sync } from './sync.ts'
import { sweep } from './timers.ts'
import { recover } from './worker.ts'

// A separate cursor records the start and completion of a background cycle.
// The atomic claim expires even if the function is killed. Real tenant IDs
// are hex fingerprints and cannot collide with this namespace.
export async function maintain(rt: Runtime, includeSessions = true) {
  const cursor = 'maintenance:' + rt.tenant
  const claim = await rt.db.query(
    `INSERT INTO sync_cursor(tenant) VALUES($1)
     ON CONFLICT(tenant) DO UPDATE SET updated_at=now()
     WHERE sync_cursor.updated_at <= now() - interval '4 minutes'
     RETURNING tenant`,
    [cursor],
  )
  if (!claim.rowCount) return { busy: true, failed: 0 }

  // Keep existing timers and pending jobs moving during a feed outage.
  const recovery = await recover(rt, undefined, 3, includeSessions).catch(() => ({
    processed: 0,
    failed: 1,
  }))
  const reader = tms(rt.key, budget(rt.db, rt.tenant), rt.request)
  const feed = await sync(rt.locks, rt.tenant, reader, 8).catch(() => null)
  const stats = await sweep(rt, includeSessions)
  const failed = stats.failed + recovery.failed + Number(!feed)
  if (!failed)
    await rt.db.query('UPDATE sync_cursor SET last_complete=now() WHERE tenant=$1', [cursor])
  return { ...stats, recovery, feed, failed }
}

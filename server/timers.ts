import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import {
  clock,
  event,
  loadChat,
  serialized,
  session,
  suppress,
  type Runtime,
  type Chat,
} from './journal.ts'
import { transaction } from './db.ts'
import { inspect } from './transport.ts'
import { phrase } from './messages.ts'
import { policy } from './brands.ts'
const minutes = (s: string | undefined, fallback: number) =>
  Number.isInteger(Number(s)) && Number(s) > 0 ? Number(s) : fallback
export const reminder = minutes(process.env.REMINDER_MINUTES, 30)
const transfer = Math.max(reminder + 1, minutes(process.env.HANDOFF_MINUTES, 90))
// A late reminder still gets a full response window. Both schedulers use the
// persisted reminder time, so a concurrent retry cannot skip straight to handoff.
export const responseWindow = transfer - reminder

export function armReminder(rt: Runtime, id: string) {
  rt.wake?.(id, reminder * 60, 'reminder')
}

export async function openChannel(c: PoolClient, chat: Chat, now: Date) {
  if (
    chat.opened_at ||
    chat.replied_at ||
    chat.stopped ||
    chat.owner !== 'agent' ||
    chat.status !== 'open' ||
    chat.phase !== 'collecting'
  )
    return
  await c.query('UPDATE conversation SET opened_at=$2 WHERE id=$1', [chat.id, now])
  await event(
    c,
    chat.id,
    randomUUID(),
    'system',
    'started',
    'Opening posted to chat · reminder armed',
  )
  return true
}

function due(chat: Chat, now: Date) {
  if (
    chat.replied_at ||
    chat.stopped ||
    chat.status !== 'open' ||
    chat.phase !== 'collecting' ||
    chat.owner !== 'agent'
  )
    return null
  if (!chat.opened_at) {
    const age = (now.getTime() - chat.attempted_at.getTime()) / 60000
    return chat.version === 0 && age >= 0 && age < transfer ? 'opening' : null
  }
  if (chat.reminded_at) return +now - +chat.reminded_at >= responseWindow * 60000 ? 'handoff' : null
  if (+now - +chat.opened_at >= reminder * 60000) return 'reminder'
  return null
}
export async function followUp(rt: Runtime, id: string) {
  return serialized(rt, id, async () => {
    const chat = await loadChat(rt.db, rt.tenant, id)
    if (!due(chat, clock(rt))) return 'skipped'
    const view = await inspect(rt, chat.awb)
    const result = await transaction(rt.db, async (c) => {
      const current = await loadChat(c, rt.tenant, id, true)
      const now = clock(rt),
        action = due(current, now),
        trace = randomUUID()
      if (!action) return 'skipped'
      if (view.opted_out) {
        await suppress(c, current, trace)
        return 'skipped'
      }
      if (view.status !== 'NDR' || view.next_attempt || view.payment_mode === 'PREPAID_PENDING') {
        await c.query("UPDATE conversation SET phase='review',version=version+1 WHERE id=$1", [id])
        await event(c, id, trace, 'system', 'review', 'Shipment changed before outreach')
        return 'skipped'
      }
      if (action === 'handoff' || !policy(current.brand).languages.includes(current.locale)) {
        await c.query(
          "UPDATE conversation SET owner='desk',phase='handoff',version=version+1 WHERE id=$1",
          [id],
        )
        await event(
          c,
          id,
          trace,
          'system',
          'handoff',
          action === 'handoff'
            ? 'No reply · assigned to delivery desk'
            : 'Language needs desk assistance',
        )
        return 'handoff'
      }
      if (action === 'opening') {
        await openChannel(c, current, now)
        return 'opening'
      }
      await c.query('UPDATE conversation SET reminded_at=$2 WHERE id=$1', [id, now])
      await event(c, id, trace, 'agent', 'reminder', phrase(current.locale, 'reminder'))
      return 'reminder'
    })
    if (result === 'opening') armReminder(rt, id)
    if (result === 'reminder') rt.wake?.(id, responseWindow * 60, 'handoff')
    return result
  })
}

// Queue deliveries carry only an internal UUID. Resolve the correct key from
// storage, and ignore deleted or expired evaluation sessions.
export async function wakeChat(rt: Runtime, id: string) {
  const {
    rows: [row],
  } = await rt.db.query(
    `SELECT c.tenant,e.handle FROM conversation c LEFT JOIN eval_session e
       ON e.conversation_id=c.id AND e.expires_at>now() WHERE c.id=$1`,
    [id],
  )
  if (!row) return 'skipped'
  if (row.tenant === rt.tenant) return followUp(rt, id)
  if (!row.handle) return 'skipped'
  return followUp((await session(rt, row.handle)).rt, id)
}

export async function sweep(rt: Runtime, includeSessions = true) {
  const { rows } = await rt.db.query(
    `SELECT c.id,c.tenant,e.handle FROM conversation c
 JOIN ndr n USING(tenant,ndr_id) LEFT JOIN eval_session e ON e.conversation_id=c.id
 WHERE (c.tenant=$1 OR ($5 AND e.expires_at>now())) AND n.status='open'
 AND c.owner='agent' AND c.phase='collecting' AND c.replied_at IS NULL
 AND (coalesce(c.reminded_at,c.opened_at) <= $2::timestamptz - make_interval(mins=>CASE WHEN c.reminded_at IS NULL THEN $3::int ELSE $4::int-$3::int END)
   OR (c.opened_at IS NULL AND c.version=0 AND c.tenant=$1 AND n.attempted_at <= $2
       AND n.attempted_at > $2::timestamptz - make_interval(mins=>$4::int)))
 AND NOT EXISTS(SELECT 1 FROM suppression s WHERE s.tenant=n.tenant AND s.contact_tag=coalesce(n.contact_tag,n.awb))
 ORDER BY (c.opened_at IS NULL),coalesce(c.opened_at,n.attempted_at),c.id LIMIT 12`,
    [rt.tenant, clock(rt), reminder, transfer, includeSessions],
  )
  const stats = { opening: 0, reminder: 0, handoff: 0, skipped: 0, failed: 0 }
  for (const r of rows) {
    try {
      const target = r.tenant === rt.tenant ? rt : (await session(rt, r.handle)).rt
      const result = await followUp(target, r.id)
      if (result === 'reminder' || result === 'handoff' || result === 'opening') stats[result]++
      else stats.skipped++
    } catch {
      stats.failed++
    }
  }
  return stats
}

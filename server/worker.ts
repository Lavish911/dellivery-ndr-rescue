import { transaction } from './db.ts'
import {
  clock,
  event,
  loadChat,
  serialized,
  session,
  suppress,
  type Job,
  type Runtime,
} from './journal.ts'
import { backoff, exchange, matches, permanent } from './transport.ts'
import { valid } from './scheduling.ts'
import { say } from './replies.ts'

export async function pending(rt: Runtime, id: string) {
  const { rows } = await rt.db.query<Job>(
    `SELECT j.* FROM write_job j JOIN conversation c ON j.conversation_id=c.id
   WHERE c.tenant=$1 AND c.id=$2 AND j.status IN ('pending','review')
   ORDER BY (action='opt-out') DESC,updated_at LIMIT 1`,
    [rt.tenant, id],
  )
  return rows[0]
}

export async function finish(
  rt: Runtime,
  j: Job,
  status: 'verified' | 'review' | 'blocked',
  detail: string,
  optedOut = false,
) {
  return transaction(rt.db, async (c) => {
    const chat = await loadChat(c, rt.tenant, j.conversation_id, true)
    await c.query('UPDATE write_job SET status=$2,updated_at=clock_timestamp() WHERE id=$1', [
      j.id,
      status,
    ])
    await event(c, chat.id, j.trace, 'tms', status, detail)
    if (optedOut && !chat.stopped) await suppress(c, chat, j.trace)
    if (j.action === 'opt-out' || chat.stopped || optedOut) return []
    const done = status === 'verified'
    const message = say(chat.locale, done ? 'done' : 'pending', j.payload)
    await c.query('UPDATE conversation SET phase=$2 WHERE id=$1', [
      chat.id,
      done ? 'scheduled' : 'review',
    ])
    if (done)
      await c.query("UPDATE ndr SET status='closed' WHERE tenant=$1 AND ndr_id=$2", [
        chat.tenant,
        chat.ndr_id,
      ])
    if (chat.phase === 'review' && !done) return []
    await event(c, chat.id, j.trace, 'agent', 'reply', message)
    return [{ text: message }]
  })
}

// Called under the shipment lock, both inline and after restart. Every POST is
// preceded by a durable attempt record and a fresh read. Replay never mints a key.
export async function drive(rt: Runtime, job: Job) {
  const id = job.conversation_id
  const audit = (kind: string, detail: string) =>
    transaction(rt.db, (c) => event(c, id, job.trace, 'system', kind, detail))
  const original = await loadChat(rt.db, rt.tenant, id)
  if (job.attempts) await audit('resume', 'Resuming stored operation after interruption')
  let readFailures = 0
  for (;;) {
    const { view, status } = await exchange(rt, original.awb)
    if (!view) {
      await audit(
        'read_failed',
        status ? 'Shipment check HTTP ' + status : 'Shipment check unavailable',
      )
      if (permanent(status) || ++readFailures >= 4)
        return finish(rt, job, 'review', 'Could not verify shipment state')
      await backoff(readFailures - 1)
      continue
    }
    if ((job.attempts > 0 || job.action === 'opt-out') && matches(view, job, true)) {
      await audit('reconciled', 'Verified existing change against the TMS shipment timeline')
      return finish(
        rt,
        job,
        'verified',
        job.action === 'opt-out'
          ? 'TMS opt-out verified'
          : 'Booking recovered · ' + job.payload.date + ' · ' + job.payload.slot,
      )
    }
    if (job.action === 'reattempt') {
      if (view.opted_out) return finish(rt, job, 'blocked', 'TMS shows an existing opt-out', true)
      if (view.status !== 'NDR' || view.next_attempt)
        return finish(rt, job, 'blocked', 'Conflicting shipment state. Desk review required.')
      const chat = await loadChat(rt.db, rt.tenant, id)
      if (
        chat.stopped ||
        chat.owner !== 'agent' ||
        chat.status !== 'open' ||
        chat.version !== job.version ||
        !valid(job.payload, clock(rt))
      )
        return finish(rt, job, 'blocked', 'Proposal expired, changed or no longer eligible')
    }
    if (job.attempts >= 4)
      return finish(rt, job, 'review', 'Retry limit reached. Recheck before taking any action.')
    // PostgreSQL jsonb provides a stable canonical payload for every repeat.
    const n = job.attempts + 1
    await transaction(rt.db, async (c) => {
      await c.query(
        "UPDATE write_job SET attempts=$2,status='pending',updated_at=clock_timestamp() WHERE id=$1",
        [job.id, n],
      )
      await event(
        c,
        id,
        job.trace,
        'system',
        n === 1 ? 'dispatch' : 'retry',
        job.action + ' · attempt ' + n + ' · shipment checked',
      )
    })
    job.attempts = n
    const result = await exchange(rt, original.awb, job)
    if (result.view && matches(result.view, job, false)) {
      return finish(
        rt,
        job,
        'verified',
        job.action === 'opt-out'
          ? 'TMS opt-out verified'
          : 'TMS scheduled · ' + job.payload.date + ' · ' + job.payload.slot,
      )
    }
    if (permanent(result.status))
      return finish(rt, job, 'blocked', 'TMS rejected request · HTTP ' + result.status)
    await audit(
      'uncertain',
      result.status
        ? 'Unverified write · HTTP ' + result.status
        : 'Write response lost. Checking shipment.',
    )
    await backoff(n - 1)
  }
}

export async function recover(rt: Runtime, conversationId?: string) {
  const { rows } = await rt.db.query(
    `SELECT DISTINCT c.id,c.tenant,e.handle FROM write_job j
    JOIN conversation c ON c.id=j.conversation_id LEFT JOIN eval_session e ON c.id=e.conversation_id
    WHERE j.status='pending' AND (c.tenant=$1 OR e.expires_at>now())
      AND ($2::uuid IS NULL OR c.id=$2) LIMIT 50`,
    [rt.tenant, conversationId ?? null],
  )
  let recovered = 0,
    failed = 0
  for (const row of rows) {
    try {
      const target = row.tenant === rt.tenant ? rt : (await session(rt, row.handle)).rt
      await serialized(target, row.id, async () => {
        const job = await pending(target, row.id)
        if (job?.status === 'pending') {
          await drive(target, job)
          recovered++
        }
      })
    } catch {
      failed++
    }
  }
  return { processed: recovered, failed }
}

import { randomUUID } from 'node:crypto'
import { fingerprint, transaction } from './db.ts'
import {
  bind,
  clock,
  enqueue,
  event,
  loadChat,
  RequestError,
  serialized,
  suppress,
  type Runtime,
} from './journal.ts'
import { drive, pending } from './worker.ts'
import { budget, tms } from './tms.ts'
import { inspect } from './transport.ts'
import { savePage } from './sync.ts'
import { parse, valid, complete, choices, type Proposal } from './scheduling.ts'
import { say, type Reply } from './replies.ts'

export async function start(rt: Runtime, awb: string, key: string) {
  const tenant = fingerprint(key)
  const target = { ...rt, key, tenant }
  const report = await tms(key, budget(rt.db, tenant), rt.request).lookup(awb)
  if (!report) throw new RequestError(404, 'No matching open NDR')
  const view = await inspect(target, awb)
  if (view.status !== 'NDR' || view.next_attempt)
    throw new RequestError(409, 'Shipment already handled')
  const id = await transaction(rt.db, async (c) => {
    await savePage(c, tenant, 'open', [report])
    return (
      await c.query('SELECT id FROM conversation WHERE tenant=$1 AND ndr_id=$2', [
        tenant,
        report.ndr_id,
      ])
    ).rows[0].id as string
  })
  return serialized(target, id, () =>
    transaction(rt.db, async (c) => {
      const chat = await loadChat(c, tenant, id, true)
      if (chat.status !== 'open') throw new RequestError(409, 'Shipment closed')
      const handle = await bind(c, target, id)
      if (view.opted_out && !chat.stopped) await suppress(c, chat, randomUUID())
      const silent = view.opted_out || chat.stopped || chat.phase === 'stopped'
      if (!silent)
        await event(c, id, randomUUID(), 'system', 'started', 'Evaluator opened conversation')
      return { conversation_id: handle, messages: silent ? [] : [{ text: chat.opening }] }
    }),
  )
}

type Decision = { messages?: { text: string }[]; run?: boolean; receipt?: string }
export async function turn(rt: Runtime, id: string, text: string, expectedVersion?: number) {
  return serialized(rt, id, async () => {
    const trace = randomUUID()
    const decision = await transaction<Decision>(rt.db, async (c) => {
      const chat = await loadChat(c, rt.tenant, id, true)
      const now = clock(rt)
      const parsed = parse(text, chat.locale, now)
      const { intent, locale, summary } = parsed
      if (chat.stopped || chat.phase === 'stopped') return { run: true }
      if (intent !== 'stop' && expectedVersion !== undefined && expectedVersion !== chat.version)
        throw new RequestError(409, 'Conversation changed. Review the latest proposal.')
      const log = (actor: string, kind: string, detail: string) =>
        event(c, id, trace, actor, kind, detail)
      await log('customer', 'inbound', summary)
      if (locale !== chat.locale) await log('system', 'language', 'Language · ' + locale)
      if (intent === 'stop') {
        await suppress(c, chat, trace)
        await enqueue(c, chat, trace, 'opt-out')
        const receipt = say(locale, 'stop')
        await log('agent', 'reply', receipt)
        return { run: true, receipt }
      }
      if (chat.owner !== 'agent') return { messages: [] }
      if (chat.phase === 'writing') return { run: true }
      if (chat.phase === 'scheduled') {
        await log('system', 'duplicate', 'Shipment already scheduled. No new write.')
        return { messages: [{ text: say(locale, 'done', chat.proposal) }] }
      }
      if (chat.phase === 'review') return { messages: [{ text: say(locale, 'pending') }] }
      if (chat.status !== 'open') throw new RequestError(409, 'Shipment closed')
      const save = async (phase: string, proposal: Proposal, kind: Reply, description: string) => {
        await c.query(
          'UPDATE conversation SET version=version+1,phase=$2,proposal=$3,locale=$4 WHERE id=$1',
          [id, phase, proposal, locale],
        )
        await log('system', kind === 'confirm' ? 'proposal' : 'validation', description)
        const response = say(locale, kind, proposal, now)
        await log('agent', 'reply', response)
        return { messages: [{ text: response }] }
      }
      if (intent === 'accept' && chat.phase === 'confirming') {
        if (!valid(chat.proposal, now))
          return save('collecting', {}, 'stale', 'Expired proposal invalidated')
        await c.query("UPDATE conversation SET phase='writing',locale=$2 WHERE id=$1", [id, locale])
        await log(
          'system',
          'confirmed',
          'Confirmed version ' +
            chat.version +
            ' · ' +
            chat.proposal.date +
            ' · ' +
            chat.proposal.slot,
        )
        await enqueue(c, chat, trace, 'reattempt')
        return { run: true }
      }
      if (intent === 'policy' || intent === 'invalid' || intent === 'decline') {
        const reply = intent === 'decline' ? 'declined' : intent
        return save('collecting', {}, reply, 'Previous proposal cleared · ' + summary)
      }
      if (intent === 'schedule')
        return save(
          'collecting',
          {},
          'ask',
          'Detected a re-attempt request. Waiting for a date and slot.',
        )
      if (intent === 'unknown') {
        return save('collecting', {}, 'other', 'No clear schedule. Confirmation disabled.')
      }
      const p = { ...chat.proposal, ...parsed.candidate }
      if (!complete(p))
        return save(
          'collecting',
          p,
          p.date ? 'slot' : p.slot ? 'day' : 'ask',
          'Waiting for missing scheduling fields',
        )
      if (!valid(p, now)) return save('collecting', {}, 'invalid', 'Invalid slot or date')
      return save(
        'confirming',
        p,
        'confirm',
        'Proposal ' + (chat.version + 1) + ' · ' + p.date + ' · ' + p.slot,
      )
    })
    if (decision.run) {
      const job = await pending(rt, id)
      const result = job && job.status === 'pending' ? await drive(rt, job) : []
      return { messages: decision.receipt ? [{ text: decision.receipt }] : result }
    }
    return { messages: decision.messages ?? [] }
  })
}

export async function thread(rt: Runtime, id: string) {
  return transaction(rt.db, async (c) => {
    const chat = await loadChat(c, rt.tenant, id, true)
    const { rows: entries } = await c.query(
      `SELECT seq,actor,kind,detail,at,left(trace::text,8) AS ref
    FROM chat_event WHERE conversation_id=$1 ORDER BY seq`,
      [id],
    )
    return {
      version: chat.version,
      importedAt: chat.imported_at,
      preparedAt: chat.created_at,
      phase: chat.stopped ? 'stopped' : chat.phase,
      proposal: chat.proposal,
      locale: chat.locale,
      events: entries,
      available: choices(clock(rt)),
    }
  })
}

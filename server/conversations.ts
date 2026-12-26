import { randomUUID, createHash } from 'node:crypto'
import { assigned, ownerName, identity, expired } from './desk.ts'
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
import { drive, pending, finalPhase, outcome } from './worker.ts'
import { budget, tms } from './tms.ts'
import { inspect } from './transport.ts'
import { savePage } from './sync.ts'
import { valid, complete, choices, type Proposal } from './scheduling.ts'
import { say } from './replies.ts'
import { permitted, policy } from './brands.ts'
import { interpret } from './classify.ts'
import { phrase } from './messages.ts'
import { readAddress, unpack, protect, confirmation, missing, addressSchema } from './address.ts'
import { serviceability } from './transport.ts'
import { opener } from './opener.ts'
import { armReminder, openChannel } from './timers.ts'
import type { Chat } from './journal.ts'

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
  let opened = false
  const result = await serialized(target, id, () =>
    transaction(rt.db, async (c) => {
      const chat = await loadChat(c, tenant, id, true)
      if (chat.status !== 'open') throw new RequestError(409, 'Shipment closed')
      const handle = await bind(c, target, id)
      if (view.opted_out && !chat.stopped) await suppress(c, chat, randomUUID())
      const silent =
        view.opted_out ||
        chat.stopped ||
        chat.owner !== 'agent' ||
        ['stopped', 'closed', 'updated', 'prepaid', 'review'].includes(chat.phase)
      if (!silent) opened = !!(await openChannel(c, chat, clock(rt)))
      return { conversation_id: handle, messages: silent ? [] : [{ text: chat.opening }] }
    }),
  )
  if (opened) armReminder(target, id)
  return result
}

type Decision = { messages?: { text: string }[]; run?: boolean; receipt?: string }

async function prepareAddress(rt: Runtime, chat: Chat, text: string, locale: Chat['locale']) {
  const { data, invalid } = readAddress(text, unpack(chat.id, chat.proposal))
  const problem = invalid
    ? 'invalidPin'
    : data.pincode
      ? await serviceability(rt, data.pincode)
      : null
  if (problem && problem !== 'ok') {
    delete data.pincode
    return { proposal: protect(chat.id, data), reply: phrase(locale, problem), kind: problem }
  }
  if (data.line1 && data.landmark && data.pincode && !data.city) {
    const current = await inspect(rt, chat.awb).catch(() => null)
    data.city = current?.address?.city
  }
  const ask = missing(data, locale)
  if (ask) return { proposal: protect(chat.id, data), reply: ask, kind: 'missing' }
  const validated = addressSchema.parse(data)
  return {
    proposal: protect(chat.id, validated),
    reply: confirmation(validated, locale),
    kind: 'proposal',
  }
}

// Only the browser that supplied the details can reuse the encrypted draft.
// Evaluator turns are already protected by a separate private session handle.
function draftToken(proposal: Proposal) {
  return proposal.sealed ? createHash('sha256').update(proposal.sealed).digest('hex') : undefined
}
export async function turn(
  rt: Runtime,
  id: string,
  text: string,
  expectedVersion?: number,
  token?: string,
) {
  return serialized(rt, id, async () => {
    const trace = randomUUID(),
      now = clock(rt)
    const original = await loadChat(rt.db, rt.tenant, id)
    const canResume =
      expectedVersion === undefined ||
      !original.proposal.sealed ||
      token === draftToken(original.proposal)
    if (!canResume) original.proposal = {}
    const parsed = interpret(text, original, now)
    const { decision: intent, locale } = parsed
    const active = ['collecting', 'confirming', 'draft', 'consented'].includes(original.phase)
    const prepared =
      intent === 'address' &&
      active &&
      (original.owner === 'agent' || assigned(original)) &&
      !original.stopped &&
      (expectedVersion === undefined || expectedVersion === original.version) &&
      permitted(original.brand, locale, 'address')
        ? await prepareAddress(rt, original, text, locale)
        : undefined
    const decision = await transaction<Decision>(rt.db, async (c) => {
      const chat = await loadChat(c, rt.tenant, id, true)
      if (chat.stopped || chat.phase === 'stopped') return { run: true }
      if (intent !== 'stop' && expectedVersion !== undefined && expectedVersion !== chat.version)
        throw new RequestError(409, 'Conversation changed. Review the latest proposal.')
      const log = (actor: string, kind: string, detail: string) =>
        event(c, id, trace, actor, kind, detail)
      const summary =
        intent === 'accept'
          ? 'Yes'
          : intent === 'schedule'
            ? parsed.summary
            : intent === 'address'
              ? 'Address details withheld'
              : intent === 'stop'
                ? 'STOP'
                : intent === 'return'
                  ? 'Return requested'
                  : intent === 'prepaid'
                    ? 'Online payment requested'
                    : intent === 'decline'
                      ? 'Change requested'
                      : intent === 'language'
                        ? 'Language · ' + locale
                        : 'Private message · ' + intent
      const local: Record<string, string> | undefined =
        locale === 'hi'
          ? {
              address: 'पते का विवरण छिपाया गया',
              accept: 'हाँ',
              prepaid: 'ऑनलाइन भुगतान का अनुरोध',
              return: 'वापसी का अनुरोध',
              decline: 'बदलाव का अनुरोध',
            }
          : locale === 'ta'
            ? {
                address: 'முகவரி மறைக்கப்பட்டது',
                accept: 'ஆம்',
                prepaid: 'ஆன்லைன் கட்டணம்',
                return: 'திருப்பி அனுப்ப கோரிக்கை',
                decline: 'மாற்றக் கோரிக்கை',
              }
            : undefined
      await log('customer', 'inbound', local?.[intent] ?? summary)
      await c.query('UPDATE conversation SET replied_at=coalesce(replied_at,$2) WHERE id=$1', [
        id,
        now,
      ])
      if (locale !== chat.locale) await log('system', 'language', 'Language · ' + locale)
      if (intent === 'stop') {
        await suppress(c, chat, trace)
        await enqueue(c, chat, trace, 'opt-out')
        const receipt = say(locale, 'stop')
        await log('agent', 'reply', receipt)
        return { run: true, receipt }
      }
      const human = assigned(chat)
      if (chat.phase === 'closed' || (chat.owner !== 'agent' && !human)) return { messages: [] }
      if (human && (!active || expired(chat, now))) return { messages: [] }
      if (chat.phase === 'writing') return { run: true }
      const previous = chat.proposal.kind ?? 'reattempt'
      if (chat.phase === finalPhase[previous]) {
        await log('system', 'duplicate', 'Action already verified. No new write.')
        return { messages: [{ text: outcome({ ...chat, locale }, previous) }] }
      }
      if (chat.phase === 'review') return { messages: [{ text: say(locale, 'pending') }] }
      if (chat.status !== 'open') throw new RequestError(409, 'Shipment closed')
      const save = async (
        phase: string,
        p: Proposal,
        reply: string,
        kind: string,
        detail?: string,
      ) => {
        if (human) {
          const draft = phase === 'confirming'
          const safe = draft && p.kind === 'address' ? phrase(locale, 'address') + ' •••' : reply
          await c.query(
            `UPDATE conversation SET phase=$2,proposal=$3,locale=$4,suggestion=$5,version=version+1 WHERE id=$1`,
            [id, draft ? 'draft' : 'collecting', p, locale, draft ? safe : null],
          )
          await log(
            'system',
            draft ? 'suggested' : 'awaiting_desk',
            draft ? safe : 'Customer message · automatic replies paused',
          )
          return { messages: [] }
        }
        await c.query(
          `UPDATE conversation SET version=version+1,phase=$2,proposal=$3,locale=$4,
        owner=CASE WHEN $2='handoff' THEN 'desk' ELSE owner END,misses=$5 WHERE id=$1`,
          [id, phase, p, locale, kind === 'redirect' ? chat.misses + 1 : 0],
        )
        await log('system', kind, detail ?? kind)
        const masked =
          phase === 'confirming' && p.kind === 'address'
            ? phrase(locale, 'address') + ' •••'
            : reply
        await log('agent', 'reply', masked)
        return { messages: [{ text: reply }] }
      }
      const handoff = (why: string) =>
        save('handoff', {}, phrase(locale, 'handoff'), 'handoff', why)
      if (intent === 'abuse')
        return save(
          'closed',
          {},
          phrase(locale, 'abuse'),
          'close_politely',
          'Closed without a return',
        )
      if (intent === 'policy')
        return save(
          'collecting',
          {},
          phrase(locale, 'policy'),
          'no_promise',
          'Compensation request declined',
        )
      if (intent === 'human' || !policy(chat.brand).languages.includes(locale))
        return handoff('Desk requested or unsupported language')
      if (intent === 'language') {
        return save(
          'collecting',
          {},
          opener({ ...chat, language: locale, attempt_no: 0, attempted_at: '', status: undefined }),
          'language_selected',
        )
      }
      const allowed = (a: NonNullable<Proposal['kind']>) => permitted(chat.brand, locale, a)
      if (!canResume && intent === 'accept')
        throw new RequestError(409, 'Please enter your address again.')
      if (intent === 'accept' && previous === 'address' && chat.phase === 'collecting') {
        const ask = missing(unpack(id, chat.proposal), locale)
        return save(
          'collecting',
          chat.proposal,
          ask ?? phrase(locale, 'changed'),
          'missing',
          'Address not yet confirmed',
        )
      }
      if (intent === 'accept' && chat.phase === 'confirming') {
        if (!allowed(previous)) return handoff('Action disabled by brand')
        if (previous === 'reattempt' && !valid(chat.proposal, now))
          return save(
            'collecting',
            {},
            say(locale, 'stale'),
            'validation',
            'Expired proposal invalidated',
          )
        if (human) {
          await c.query(
            "UPDATE conversation SET phase='consented',version=version+1,locale=$2 WHERE id=$1",
            [id, locale],
          )
          await log(
            'system',
            'confirmed',
            'Customer confirmed ' + previous + ' · waiting for operator approval',
          )
          return { messages: [] }
        }
        await c.query("UPDATE conversation SET phase='writing',locale=$2 WHERE id=$1", [id, locale])
        await log('system', 'confirmed', 'Confirmed ' + previous + ' · version ' + chat.version)
        await enqueue(c, chat, trace, previous)
        return { run: true }
      }
      if (intent === 'decline')
        return save('collecting', {}, phrase(locale, 'changed'), 'declined', 'Proposal withdrawn')
      if (intent === 'prepaid' || intent === 'return' || intent === 'unrecognized') {
        const kind = intent === 'prepaid' ? 'payment-mode' : 'rto'
        if (!allowed(kind)) return handoff('Action disabled by brand')
        return save(
          'confirming',
          { kind },
          phrase(
            locale,
            intent === 'prepaid'
              ? 'pay'
              : intent === 'unrecognized' && previous !== 'rto'
                ? 'unrecognized'
                : 'rto',
          ),
          'proposal',
          kind + ' · awaiting consent',
        )
      }
      if (intent === 'address') {
        if (!prepared) return handoff('Address change unavailable')
        if (prepared.kind === 'proposal')
          await log('system', 'serviceable', 'Pincode verified by TMS')
        return save(
          prepared.kind === 'proposal' ? 'confirming' : 'collecting',
          prepared.proposal,
          prepared.reply,
          prepared.kind,
          'Address · ' + prepared.kind,
        )
      }
      if (intent === 'redirect') {
        if (chat.misses >= 2) return handoff('Repeated unclear requests')
        return save(
          'collecting',
          {},
          phrase(locale, 'redirect'),
          'redirect',
          'Redirected to delivery',
        )
      }
      if (!allowed('reattempt')) return handoff('Action disabled by brand')
      if (parsed.intent === 'invalid')
        return save(
          'collecting',
          {},
          say(locale, 'invalid', {}, now),
          'validation',
          'Invalid or ambiguous date',
        )
      const p = { ...(previous === 'reattempt' ? chat.proposal : {}), ...parsed.candidate }
      if (intent === 'accept' || parsed.intent === 'schedule' || !complete(p))
        return save(
          'collecting',
          p,
          say(locale, p.date ? 'slot' : p.slot ? 'day' : 'ask'),
          'validation',
          'Waiting for a delivery window',
        )
      if (!valid(p, now))
        return save(
          'collecting',
          {},
          say(locale, 'invalid', {}, now),
          'validation',
          'Slot unavailable',
        )
      return save(
        'confirming',
        p,
        say(locale, 'confirm', p, now),
        'proposal',
        'Proposal ' + (chat.version + 1) + ' · ' + p.date + ' · ' + p.slot,
      )
    })
    if (decision.run) {
      const job = await pending(rt, id)
      const result = job && job.status === 'pending' ? await drive(rt, job) : []
      return { messages: decision.receipt ? [{ text: decision.receipt }] : result }
    }
    const result = { messages: decision.messages ?? [] }
    if (expectedVersion !== undefined && intent === 'address' && prepared) {
      return { ...result, draftToken: draftToken(prepared.proposal) }
    }
    if (
      expectedVersion !== undefined &&
      canResume &&
      intent === 'accept' &&
      original.phase === 'collecting' &&
      original.proposal.sealed
    )
      return { ...result, draftToken: draftToken(original.proposal) }
    return result
  })
}

export async function thread(
  rt: Runtime,
  id: string,
  open = false,
  operator?: string,
  token?: string,
) {
  let opened = false
  const result = await transaction(rt.db, async (c) => {
    const chat = await loadChat(c, rt.tenant, id, true)
    if (open && chat.status === 'open' && !chat.stopped && chat.phase === 'collecting')
      opened = !!(await openChannel(c, chat, clock(rt)))
    const { rows: entries } = await c.query(
      `SELECT seq,actor,kind,detail,at,left(trace::text,8) AS ref
    FROM chat_event WHERE conversation_id=$1 ORDER BY seq`,
      [id],
    )
    // Keep the actionable conversation separate. Related attempts include
    // masked journal entries only, never another customer's private preview.
    const { rows: related } = await c.query(
      `SELECT n.attempt_no,n.attempted_at,n.imported_at,n.reason,n.status,
              coalesce(other.phase,n.status) AS phase,
              coalesce((SELECT json_agg(json_build_object(
                  'kind',e.kind,'actor',e.actor,'detail',e.detail,'at',e.at,'seq',e.seq::text)
                  ORDER BY e.seq DESC) FROM chat_event e WHERE e.conversation_id=other.id),'[]') AS events
       FROM ndr n LEFT JOIN conversation other USING(tenant,ndr_id)
       WHERE n.tenant=$1 AND n.awb=$2 AND n.ndr_id<>$3
       ORDER BY n.attempted_at DESC,n.attempt_no DESC`,
      [rt.tenant, chat.awb, chat.ndr_id],
    )
    return {
      version: chat.version,
      owner: ownerName(chat.owner),
      mine: !!operator && identity(operator) === chat.owner && !expired(chat, clock(rt)),
      reclaimable: assigned(chat) && expired(chat, clock(rt)),
      suggestion: chat.suggestion,
      preview:
        chat.phase === 'confirming' && chat.proposal.sealed && token === draftToken(chat.proposal)
          ? confirmation(addressSchema.parse(unpack(id, chat.proposal)), chat.locale)
          : undefined,
      importedAt: chat.imported_at,
      preparedAt: chat.created_at,
      phase: chat.stopped ? 'stopped' : chat.phase,
      proposal: { kind: chat.proposal.kind, date: chat.proposal.date, slot: chat.proposal.slot },
      locale: chat.locale,
      events: entries,
      related,
      available: choices(clock(rt)),
    }
  })
  if (opened) armReminder(rt, id)
  return result
}

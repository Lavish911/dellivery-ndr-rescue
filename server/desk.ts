import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { transaction, fingerprint } from './db.ts'
import {
  clock,
  enqueue,
  event,
  loadChat,
  serialized,
  RequestError,
  type Runtime,
  type Chat,
} from './journal.ts'
import { drive, pending, finish } from './worker.ts'
import { inspect, matches } from './transport.ts'
import { phrase } from './messages.ts'
import { say } from './replies.ts'
import { permitted, policy } from './brands.ts'
import { valid } from './scheduling.ts'
import { reveal } from './address.ts'

export const command = z
  .object({
    id: z.uuid(),
    version: z.number().int().nonnegative(),
    operator: z.uuid(),
    action: z.enum([
      'claim',
      'release',
      'close',
      'ask',
      'address',
      'payment',
      'return',
      'send',
      'apply',
      'reconcile',
    ]),
  })
  .strict()
export const identity = (token: string) => 'op:' + fingerprint(token)
export const ownerName = (owner: string) =>
  owner.startsWith('op:') ? 'Desk ' + owner.slice(3, 9).toUpperCase() : owner
export const assigned = (chat: Chat) => chat.owner.startsWith('op:')
export const expired = (chat: Chat, now: Date) =>
  !!chat.assigned_at && +now - +chat.assigned_at >= 20 * 60000
const conflict = (detail: string): never => {
  throw new RequestError(409, detail)
}
export async function operate(rt: Runtime, input: z.infer<typeof command>) {
  const { id, version, action, operator } = input
  const me = identity(operator),
    now = clock(rt),
    trace = randomUUID()
  return serialized(rt, id, async () => {
    const chat = await loadChat(rt.db, rt.tenant, id)
    if (chat.version !== version || chat.stopped || chat.phase === 'stopped')
      return conflict('Check the latest shipment state.')
    if (action === 'reconcile') {
      const job = await pending(rt, id)
      if (!job || !['writing', 'review'].includes(chat.phase))
        return conflict('No pending operation.')
      if (job.status === 'pending') await drive(rt, job)
      else {
        const view = await inspect(rt, chat.awb)
        if (!matches(view, job, true)) return conflict('Still unverified. No new write made.')
        await finish(rt, job, 'verified', 'Verified against TMS timeline by ' + ownerName(me))
      }
      return
    }
    const dispatch = await transaction(rt.db, async (c) => {
      const current = await loadChat(c, rt.tenant, id, true)
      if (
        current.stopped ||
        current.status !== 'open' ||
        current.version !== version ||
        !['handoff', 'collecting', 'confirming', 'draft', 'consented'].includes(current.phase)
      )
        return conflict('Case is locked or closed.')
      const log = (kind: string, detail: string) => event(c, id, trace, 'operator', kind, detail)
      if (action === 'claim') {
        if (assigned(current) && !expired(current, now))
          return conflict('Another operator has this case.')
        await c.query(
          `UPDATE conversation SET owner=$2,assigned_at=$3,version=version+1,phase='collecting',proposal='{}',suggestion=null WHERE id=$1`,
          [id, me, now],
        )
        await log(
          'takeover',
          ownerName(me) +
            ' took over from ' +
            ownerName(current.owner) +
            '. Previous consent cleared.',
        )
        return false
      }
      if (current.owner !== me || expired(current, now))
        return conflict('Take over this case first.')
      const lang = current.locale
      if (action === 'close' || action === 'release') {
        const release = action === 'release'
        await c.query(
          `UPDATE conversation SET owner=$2,phase=$3,version=version+1,assigned_at=null,proposal='{}',suggestion=null,misses=0 WHERE id=$1`,
          [id, release ? 'agent' : 'desk', release ? 'collecting' : 'closed'],
        )
        await log(
          release ? 'released' : 'desk_closed',
          ownerName(me) +
            (release
              ? ' returned control to the agent'
              : ' closed the chat without a shipment change'),
        )
        return false
      }
      const kind = current.proposal.kind ?? 'reattempt'
      if (!policy(current.brand).languages.includes(lang))
        return conflict('Language unavailable for this brand.')
      if (action === 'apply') {
        if (
          current.phase !== 'consented' ||
          !permitted(current.brand, lang, kind) ||
          (kind === 'reattempt' && !valid(current.proposal, now))
        )
          return conflict('Missing, invalid or expired consent.')
        if (kind === 'address') reveal(id, current.proposal)
        await log('authorized', ownerName(me) + ' approved confirmed ' + kind)
        await enqueue(c, current, trace, kind)
        await c.query("UPDATE conversation SET phase='writing',suggestion=null WHERE id=$1", [id])
        return true
      }
      let phase = 'collecting',
        proposal = {},
        text = ''
      if (action === 'send') {
        if (
          current.phase !== 'draft' ||
          !current.suggestion ||
          !permitted(current.brand, lang, kind)
        )
          return conflict('No valid draft.')
        phase = 'confirming'
        proposal = current.proposal
        text = current.suggestion
      } else if (action === 'payment' || action === 'return') {
        const target = action === 'payment' ? 'payment-mode' : 'rto'
        if (!permitted(current.brand, lang, target)) return conflict('Action disabled by brand.')
        phase = 'confirming'
        proposal = { kind: target }
        text = phrase(lang, action === 'payment' ? 'pay' : 'rto')
      } else {
        if (!permitted(current.brand, lang, action === 'ask' ? 'reattempt' : 'address'))
          return conflict('Action disabled by brand.')
        if (action === 'address') proposal = { kind: 'address' }
        text =
          action === 'ask'
            ? say(lang, 'ask')
            : phrase(lang, 'missing') +
              ' — ' +
              (['line1', 'landmark', 'city', 'pincode'] as const)
                .map((k) => phrase(lang, k))
                .join(', ')
      }
      await c.query(
        `UPDATE conversation SET assigned_at=$2,phase=$3,proposal=$4,version=version+1,suggestion=null,opened_at=coalesce(opened_at,$2) WHERE id=$1`,
        [id, now, phase, proposal],
      )
      await log('reply', text)
      return false
    })
    if (dispatch) {
      const job = await pending(rt, id)
      if (job?.status === 'pending') await drive(rt, job)
    }
  })
}

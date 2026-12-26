import type { Pool, PoolClient } from 'pg'
import { randomUUID, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { fingerprint } from './db.ts'
import type { Action, Proposal, Locale } from './scheduling.ts'

export class RequestError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export type Runtime = {
  db: Pool
  locks: Pool
  key: string
  tenant: string
  request?: typeof fetch
  now?: () => Date
  wake?: (id: string, delaySeconds: number, stage: 'reminder' | 'handoff') => void
}
export type Chat = {
  id: string
  tenant: string
  ndr_id: string
  awb: string
  phase: string
  locale: Locale
  version: number
  proposal: Proposal
  contact: string
  stopped: boolean
  owner: string
  assigned_at: Date | null
  suggestion: string | null
  status: string
  opening: string
  reason: string
  brand: string
  misses: number
  opened_at: Date | null
  replied_at: Date | null
  reminded_at: Date | null
  imported_at: Date
  attempted_at: Date
  created_at: Date
}
export type Job = {
  authorized_by: string
  id: string
  conversation_id: string
  version: number
  trace: string
  action: Action | 'opt-out'
  payload: Proposal & { note?: string; reason?: string; mode?: string }
  attempts: number
  status: string
}
export const clock = (rt: Runtime) => rt.now?.() ?? new Date()
export function event(
  c: PoolClient,
  chat: string,
  trace: string,
  actor: string,
  kind: string,
  detail: string,
) {
  return c.query(
    'INSERT INTO chat_event(conversation_id,trace,actor,kind,detail) VALUES($1,$2,$3,$4,$5)',
    [chat, trace, actor, kind, detail],
  )
}
export async function loadChat(
  db: Pool | PoolClient,
  tenant: string,
  id: string,
  lock = false,
): Promise<Chat> {
  const {
    rows: [chat],
  } = await db.query(
    `SELECT c.id,n.tenant,n.ndr_id,n.awb,c.phase,c.proposal,c.version,c.owner,c.opening,n.status,n.reason,n.imported_at,c.created_at,
    n.brand,n.attempted_at,c.opened_at,c.replied_at,c.reminded_at,c.misses,c.assigned_at,c.suggestion,
    coalesce(c.locale,n.language,'en') AS locale,coalesce(n.contact_tag,n.awb) AS contact,
    EXISTS(SELECT 1 FROM suppression s WHERE s.tenant=n.tenant AND s.contact_tag=coalesce(n.contact_tag,n.awb)) AS stopped
    FROM conversation c JOIN ndr n USING(tenant,ndr_id)
    WHERE c.id=$1 AND n.tenant=$2` + (lock ? ' FOR UPDATE OF c' : ''),
    [id, tenant],
  )
  if (!chat) throw new RequestError(404, 'Conversation not found')
  if (!['en', 'hi', 'ta', 'hinglish'].includes(chat.locale)) chat.locale = 'en'
  return chat
}

// Hold a dedicated, unpooled session, never a DB transaction, over remote I/O.
// Same customer and shipment use the same locks across server instances.
export async function serialized<T>(rt: Runtime, id: string, work: () => Promise<T>) {
  const chat = await loadChat(rt.db, rt.tenant, id)
  const conn = await rt.locks.connect()
  try {
    await conn.query('SELECT pg_advisory_lock(767,hashtext($1))', [rt.tenant + ':' + chat.contact])
    await conn.query('SELECT pg_advisory_lock(768,hashtext($1))', [rt.tenant + ':' + chat.awb])
    return await work()
  } finally {
    try {
      await conn.query('SELECT pg_advisory_unlock_all()')
      conn.release()
    } catch {
      conn.release(true)
    }
  }
}

export async function suppress(c: PoolClient, chat: Chat, trace: string) {
  await c.query(
    'INSERT INTO suppression(tenant,contact_tag) VALUES($1,$2) ON CONFLICT DO NOTHING',
    [chat.tenant, chat.contact],
  )
  await c.query(
    `UPDATE conversation c SET phase='stopped',version=version+1,proposal='{}'
    FROM ndr n WHERE (n.tenant,n.ndr_id)=(c.tenant,c.ndr_id)
    AND n.tenant=$1 AND coalesce(n.contact_tag,n.awb)=$2 AND c.phase<>'stopped'`,
    [chat.tenant, chat.contact],
  )
  await event(c, chat.id, trace, 'system', 'suppressed', 'Contact suppressed across shipments')
}

export async function enqueue(c: PoolClient, chat: Chat, trace: string, action: Job['action']) {
  const id = randomUUID()
  const payload =
    action === 'opt-out'
      ? {}
      : action === 'address'
        ? { sealed: chat.proposal.sealed }
        : action === 'payment-mode'
          ? { mode: 'prepaid' }
          : action === 'rto'
            ? { reason: 'Customer confirmed return ' + id.slice(0, 12) }
            : {
                date: chat.proposal.date,
                slot: chat.proposal.slot,
                note: 'Confirmed in chat ' + id.slice(0, 12),
              }
  await c.query(
    `INSERT INTO write_job(id,conversation_id,version,trace,action,payload,status,authorized_by)
  VALUES($1,$2,$3,$4,$5,$6,'pending',$7)`,
    [id, chat.id, chat.version, trace, action, payload, chat.owner],
  )
  await event(c, chat.id, trace, 'system', 'queued', action + ' saved before dispatch')
  return id
}

// A short-lived capability for the evaluator. Bind ciphertext to both tenant and chat.
function master() {
  const key = process.env.NDR_DATA_KEY?.trim()
  if (!key || !/^[0-9a-f]{64}$/i.test(key))
    throw new RequestError(503, 'Evaluation storage unavailable')
  return Buffer.from(key, 'hex')
}
export function seal(value: string, context: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', master(), iv)
  cipher.setAAD(Buffer.from(context))
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
}
export function unseal(sealed: string, context: string) {
  const bytes = Buffer.from(sealed, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', master(), bytes.subarray(0, 12))
  cipher.setAAD(Buffer.from(context))
  cipher.setAuthTag(bytes.subarray(12, 28))
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8')
}
export async function bind(c: PoolClient, rt: Runtime, id: string) {
  const sealed = seal(rt.key, rt.tenant + id)
  await c.query('DELETE FROM eval_session WHERE expires_at <= now()')
  const {
    rows: [s],
  } = await c.query(
    `INSERT INTO eval_session(conversation_id,sealed_key,expires_at)
    VALUES($1,$2,now()+interval '24 hours')
    ON CONFLICT(conversation_id) DO UPDATE SET sealed_key=excluded.sealed_key,expires_at=excluded.expires_at
    RETURNING handle`,
    [id, sealed],
  )
  return s.handle as string
}
export async function session(rt: Runtime, handle: string) {
  const {
    rows: [r],
  } = await rt.db.query(
    `SELECT c.id,c.tenant,e.sealed_key FROM eval_session e JOIN conversation c ON e.conversation_id=c.id
  WHERE e.handle=$1 AND e.expires_at>now()`,
    [handle],
  )
  if (!r) throw new RequestError(404, 'Conversation not found or expired')
  const key = unseal(r.sealed_key, r.tenant + r.id)
  if (fingerprint(key) !== r.tenant) throw new RequestError(409, 'Tenant mismatch')
  return { rt: { ...rt, tenant: r.tenant, key }, id: r.id as string }
}

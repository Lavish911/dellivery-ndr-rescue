import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { migrate, fingerprint } from '../server/db.ts'
import { start, thread, turn } from '../server/conversations.ts'
import { session, type Runtime } from '../server/journal.ts'
import { followUp } from '../server/timers.ts'
import type { Locale } from '../server/scheduling.ts'

export type Input = { reason_code: string; brand: string; language: Locale; city: string }
export function laboratory() {
  const connectionString = process.env.TEST_DATABASE_URL
  if (!connectionString || connectionString === process.env.DATABASE_URL)
    throw Error('Use a separate TEST_DATABASE_URL')
  const db = new Pool({ connectionString, max: 8 }),
    locks = new Pool({ connectionString, max: 8 })
  const tenants: string[] = []
  async function cleanup() {
    try {
      await db.query('DELETE FROM sync_cursor WHERE tenant=ANY($1::text[])', [
        tenants.map((t) => 'maintenance:' + t),
      ])
      for (const table of [
        'conversation',
        'ndr',
        'suppression',
        'pause_until',
        'request_slot',
        'sync_cursor',
      ]) {
        await db.query('DELETE FROM ' + table + ' WHERE tenant=ANY($1::text[])', [tenants])
      }
    } finally {
      await Promise.all([db.end(), locks.end()])
    }
  }
  async function open(
    { reason_code, brand, language, city }: Input,
    mode: 'normal' | 'lost' | 'pinOffline' = 'normal',
  ) {
    const key = randomUUID(),
      tenant = fingerprint(key),
      awb = 'SYNTHETIC'
    tenants.push(tenant)
    const timeline: { event: string; detail: string; at: string }[] = []
    const view = {
      awb,
      status: 'NDR',
      opted_out: false,
      address: { city },
      payment_mode: 'COD',
      next_attempt: null as null | object,
      timeline,
    }
    const writes: { action: string; body: Record<string, string>; key: string }[] = []
    const pins: string[] = []
    let now = new Date('2026-12-21T04:00:00.000Z')
    const request: typeof fetch = async (input, init) => {
      const url = new URL(String(input))
      const auth = new Headers(init?.headers)
      if (auth.get('Authorization') !== 'Bearer ' + key) throw Error('Invalid tenant')
      if (url.pathname.endsWith('/ndr'))
        return Response.json({
          total: 1,
          page: 1,
          next_page: null,
          data: [
            {
              awb,
              ndr_id: 'TEST',
              attempt_no: 1,
              attempted_at: now.toISOString(),
              brand,
              reason_code,
              customer: { preferred_language: language, phone: '9000000000' },
              status: 'open',
            },
          ],
        })
      if (url.pathname.includes('/pincodes/')) {
        const pincode = url.pathname.split('/').at(-1)!
        pins.push(pincode)
        if (mode === 'pinOffline') return new Response(null, { status: 403 })
        return Response.json({
          pincode,
          valid: /^[1-9]\d{5}$/.test(pincode),
          serviceable: pincode !== '999999',
        })
      }
      if (init?.method === 'POST') {
        const action = url.pathname.split('/').at(-1)!
        const body = JSON.parse(String(init.body))
        writes.push({ action, body, key: auth.get('Idempotency-Key') ?? '' })
        let event = ''
        switch (action) {
          case 'address':
            view.address = body
            event = 'ADDRESS_UPDATED'
            break
          case 'reattempt':
            view.next_attempt = body
            event = view.status = 'REATTEMPT_SCHEDULED'
            break
          case 'rto':
            event = view.status = 'RTO_CONFIRMED'
            break
          case 'payment-mode':
            view.payment_mode = 'PREPAID_PENDING'
            event = 'PAYMENT_LINK_SENT'
            break
          case 'opt-out':
            view.opted_out = true
            event = 'CUSTOMER_OPTED_OUT'
            break
          default:
            throw Error('Unexpected action')
        }
        timeline.push({ event, detail: body.note ?? body.reason ?? '', at: now.toISOString() })
        if (mode === 'lost') throw Error('Write committed before timeout')
      }
      return Response.json(view)
    }
    const rt: Runtime = { db, locks, tenant, key, request, now: () => now }
    const { conversation_id, messages } = await start(rt, awb, key)
    const { id } = await session(rt, conversation_id)
    return {
      rt,
      id,
      writes,
      pins,
      view,
      opening: messages[0].text,
      send: async (text: string, version?: number) =>
        (await turn(rt, id, text, version)).messages.map((x) => x.text),
      read: () => thread(rt, id),
      advance: (minutes: number) => {
        now = new Date(now.getTime() + minutes * 60000)
      },
      tick: () => followUp(rt, id),
    }
  }
  return { db, open, cleanup, setup: () => migrate(db) }
}

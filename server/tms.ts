import { setTimeout as sleep } from 'node:timers/promises'
import type { Pool } from 'pg'
import { z } from 'zod'
import { transaction } from './db.ts'
import { createHmac } from 'node:crypto'

export const base = 'https://d2fx6o52qv8n2b.cloudfront.net/v1/'
export type Feed = 'open' | 'closed'
const event = (key: string) =>
  z
    .object({
      ndr_id: z.string().min(1),
      awb: z.string().min(1),
      brand: z.string(),
      reason_code: z.string(),
      attempt_no: z.number().int(),
      attempted_at: z.iso.datetime({ offset: true }),
      customer: z.object({
        preferred_language: z.string().nullish(),
        phone: z.union([z.string(), z.number()]).nullish(),
      }),
      status: z.enum(['open', 'closed']).optional(),
    })
    .transform((x) => ({
      ndr_id: x.ndr_id,
      awb: x.awb,
      brand: x.brand,
      reason: x.reason_code,
      attempt_no: x.attempt_no,
      attempted_at: x.attempted_at,
      language: x.customer.preferred_language ?? null,
      contact_tag: x.customer.phone
        ? createHmac('sha256', key)
            .update(String(x.customer.phone).replace(/\D/g, '').slice(-10) || x.awb)
            .digest('hex')
        : null,
      status: x.status,
    }))
const pageSchema = (key: string) =>
  z.object({
    page: z.number().int().positive(),
    next_page: z.number().int().positive().nullable(),
    data: z.array(event(key)),
    total: z.number().int().nonnegative(),
  })
type Projected = z.output<ReturnType<typeof event>>
export type Report = Omit<Projected, 'contact_tag'> & { contact_tag?: string | null }
export type Page = Omit<z.output<ReturnType<typeof pageSchema>>, 'data'> & { data: Report[] }
export class TmsError extends Error {}

export interface Budget {
  take(background: boolean): Promise<void>
  pause(ms: number): Promise<void>
}

// Serialize reservations across every process using the same sandbox key.
export function budget(db: Pool, tenant: string): Budget {
  return {
    async take(background) {
      for (;;) {
        const wait = await transaction(db, async (c) => {
          await c.query('SELECT pg_advisory_xact_lock(765, hashtext($1))', [tenant])
          await c.query(
            `DELETE FROM request_slot WHERE tenant=$1
            AND reserved_at <= clock_timestamp() - interval '61 seconds'`,
            [tenant],
          )
          const {
            rows: [r],
          } = await c.query(
            `
            SELECT count(*)::int AS total, count(*) FILTER(WHERE background)::int AS bg,
              extract(epoch FROM min(reserved_at) + interval '61 seconds' - clock_timestamp()) * 1000 AS first_ms,
              (SELECT extract(epoch FROM resume_at - clock_timestamp()) * 1000
               FROM pause_until WHERE tenant=$1) AS pause_ms
            FROM request_slot WHERE tenant=$1`,
            [tenant],
          )
          if (Number(r.pause_ms) > 0) return Number(r.pause_ms)
          if (r.total >= 30 || (background && r.bg >= 20)) return Math.max(10, Number(r.first_ms))
          await c.query('INSERT INTO request_slot (tenant,background) VALUES ($1,$2)', [
            tenant,
            background,
          ])
          return 0
        })
        if (!wait) return
        await sleep(Math.ceil(wait))
      }
    },
    async pause(ms) {
      await db.query(
        `INSERT INTO pause_until VALUES ($1,clock_timestamp() + $2 * interval '1 millisecond')
        ON CONFLICT (tenant) DO UPDATE SET resume_at=greatest(pause_until.resume_at,excluded.resume_at)`,
        [tenant, ms],
      )
    },
  }
}

export function retryAfter(value: string | null) {
  if (!value) return 61000
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now()
  return Number.isFinite(ms) ? Math.max(ms, 100) : 61000
}

export function tms(key: string, limit: Budget, request = fetch, delay = sleep) {
  let retries = 0
  const schema = pageSchema(key)
  async function read(query: URLSearchParams, background: boolean): Promise<Page> {
    for (let attempt = 0; ; attempt++) {
      await limit.take(background)
      const response = await request(base + 'ndr?' + query, {
        headers: { Authorization: 'Bearer ' + key },
        signal: AbortSignal.timeout(12000),
        redirect: 'error',
      }).catch(() => null)
      if (response?.ok) {
        const data = await response.json().catch(() => undefined)
        if (data !== undefined) {
          const result = schema.safeParse(data)
          if (!result.success) throw new TmsError('Unexpected feed schema')
          return result.data
        }
      } else if (response) {
        await response.body?.cancel().catch(() => {})
        if (response.status === 429)
          await limit.pause(retryAfter(response.headers.get('retry-after')))
        else if (response.status < 500) throw new TmsError('TMS HTTP ' + response.status)
      }
      if (attempt >= 4) throw new TmsError('TMS retries exhausted')
      retries++
      await delay(300 * 2 ** attempt + Math.floor(Math.random() * 200))
    }
  }
  return {
    get retries() {
      return retries
    },
    async page(feed: Feed, page: number) {
      const p = await read(
        new URLSearchParams({ status: feed, page: String(page), per_page: '50' }),
        true,
      )
      if (p.page !== page || (p.next_page !== null && p.next_page <= page)) {
        throw new TmsError('Unexpected pagination')
      }
      return p
    },
    async lookup(awb: string) {
      const p = await read(new URLSearchParams({ awb }), false)
      return (
        p.data
          .filter((x) => x.awb === awb && x.status === 'open')
          .sort((a, b) => Date.parse(b.attempted_at) - Date.parse(a.attempted_at))[0] ?? null
      )
    },
  }
}

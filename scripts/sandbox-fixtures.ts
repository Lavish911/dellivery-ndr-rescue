import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { base } from '../server/tms.ts'
import { z } from 'zod'

export const key = process.env.TMS_API_KEY?.trim()
if (!key) throw Error('A private sandbox key is required')
export async function sandbox(path: string, body?: object) {
  const id = randomUUID()
  for (let i = 0; i < 5; i++) {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        'Idempotency-Key': id,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    })
    if (response.ok) return response.json()
    if (response.status === 429)
      await sleep(1000 * Number(response.headers.get('retry-after') || 61))
    else if (response.status >= 500) await sleep(500 * 2 ** i)
    else throw Error('Sandbox fixture HTTP ' + response.status)
  }
  throw Error('Sandbox fixture retry limit')
}
// An isolated tenant can still exercise real reads and writes when the
// sandbox's synthetic shipment generator is down. Never use a demo key.
const used = new Set<string>()
export async function fixture(language = 'en', reason_code = 'FUTURE_DELIVERY_REQUESTED') {
  if (process.env.USE_SEEDED_NDR === 'true') {
    for (let page = 1; page <= 12; page++) {
      const batch = await sandbox('ndr?status=open&per_page=50&page=' + page)
      for (const row of batch.data) {
        if (
          row.reason_code !== reason_code ||
          row.customer.preferred_language !== language ||
          used.has(row.awb)
        )
          continue
        const view = await sandbox('shipments/' + encodeURIComponent(row.awb))
        if (
          view.status !== 'NDR' ||
          view.opted_out ||
          view.next_attempt ||
          view.payment_mode !== 'COD' ||
          view.timeline.some((e: { event: string }) => e.event === 'ADDRESS_UPDATED')
        )
          continue
        used.add(row.awb)
        return z.string().parse(row.awb)
      }
      if (!batch.next_page) break
    }
    throw Error('No matching isolated seed shipment')
  }
  return z.object({ awb: z.string() }).parse(
    await sandbox('sandbox/ndr', {
      reason_code,
      language,
      customer_name: 'Test Customer',
    }),
  ).awb
}
export async function shipment(awb: string) {
  return z
    .object({
      status: z.string(),
      opted_out: z.boolean(),
      next_attempt: z.object({ date: z.string(), slot: z.string() }).nullable(),
      timeline: z.array(z.object({ event: z.string() })),
    })
    .parse(await sandbox('shipments/' + encodeURIComponent(awb)))
}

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
export async function fixture(language = 'en') {
  return z
    .object({ awb: z.string() })
    .parse(
      await sandbox('sandbox/ndr', {
        reason_code: 'FUTURE_DELIVERY_REQUESTED',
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

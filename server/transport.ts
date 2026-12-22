import { z } from 'zod'
import { setTimeout as sleep } from 'node:timers/promises'
import { budget, base, retryAfter } from './tms.ts'
import type { Runtime, Job } from './journal.ts'
import { RequestError } from './journal.ts'
import { reveal } from './address.ts'

const shape = z.object({
  awb: z.string(),
  status: z.string(),
  opted_out: z.boolean(),
  payment_mode: z.string().nullish(),
  address: z
    .object({
      city: z.string().optional(),
      landmark: z.string().nullish(),
      line1: z.string().optional(),
      pincode: z.coerce.string().optional(),
    })
    .nullish(),
  next_attempt: z.object({ date: z.string(), slot: z.string() }).nullish(),
  timeline: z
    .array(z.object({ event: z.string(), at: z.string(), detail: z.string().nullish() }))
    .optional(),
})
type View = z.output<typeof shape>
export function matches(view: View, job: Job, fromRead: boolean) {
  if (job.action === 'opt-out') return view.opted_out
  const happened = (event: string, detail?: string) =>
    !fromRead ||
    !!view.timeline?.some((e) => e.event === event && (!detail || e.detail?.includes(detail)))
  if (job.action === 'rto')
    return view.status === 'RTO_CONFIRMED' && happened('RTO_CONFIRMED', job.payload.reason)
  if (job.action === 'payment-mode')
    return (
      ['PREPAID_PENDING', 'PREPAID'].includes(view.payment_mode ?? '') &&
      happened('PAYMENT_LINK_SENT')
    )
  if (job.action === 'address') {
    const a = reveal(job.conversation_id, job.payload)
    return (
      !!view.address &&
      view.address.line1 === a.line1 &&
      view.address.landmark === a.landmark &&
      view.address.pincode === a.pincode &&
      view.address.city === a.city &&
      happened('ADDRESS_UPDATED')
    )
  }
  const { date, slot, note } = job.payload
  if (
    view.status !== 'REATTEMPT_SCHEDULED' ||
    view.next_attempt?.date !== date ||
    view.next_attempt?.slot !== slot
  )
    return false
  // A matching slot alone could have been booked by an operator.
  return (
    !fromRead ||
    !!view.timeline?.some(
      (e) => e.event === 'REATTEMPT_SCHEDULED' && e.detail?.includes(String(note)),
    )
  )
}

export type Result = { view?: View; status: number }
export async function exchange(rt: Runtime, awb: string, job?: Job): Promise<Result> {
  const limit = budget(rt.db, rt.tenant)
  await limit.take(false)
  const url = base + 'shipments/' + encodeURIComponent(awb) + (job ? '/' + job.action : '')
  const headers: Record<string, string> = { Authorization: 'Bearer ' + rt.key }
  if (job) {
    headers['Idempotency-Key'] = job.id
    headers['Content-Type'] = 'application/json'
  }
  const response = await (rt.request ?? fetch)(url, {
    method: job ? 'POST' : 'GET',
    redirect: 'error',
    headers,
    signal: AbortSignal.timeout(10000),
    body: job
      ? JSON.stringify(
          job.action === 'address' ? reveal(job.conversation_id, job.payload) : job.payload,
        )
      : undefined,
  }).catch(() => null)
  if (!response) return { status: 0 }
  const status = response.status
  if (response.status === 429) await limit.pause(retryAfter(response.headers.get('retry-after')))
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    return { status }
  }
  const parsed = shape.safeParse(await response.json().catch(() => null))
  if (!parsed.success || parsed.data.awb !== awb || (!job && !parsed.data.timeline))
    return { status: 0 }
  return { view: parsed.data, status }
}
export const permanent = (status: number) =>
  status >= 400 && status < 500 && ![408, 429].includes(status)
export const backoff = (i: number) => sleep(250 * 2 ** i + Math.floor(Math.random() * 150))
export async function serviceability(rt: Runtime, pin: string) {
  if (!/^[1-9]\d{5}$/.test(pin)) return 'invalidPin'
  const limit = budget(rt.db, rt.tenant)
  for (let i = 0; i < 4; i++) {
    if (i) await backoff(i - 1)
    await limit.take(false)
    const response = await (rt.request ?? fetch)(base + 'pincodes/' + pin, {
      headers: { Authorization: 'Bearer ' + rt.key },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    }).catch(() => null)
    if (!response) continue
    if (response.status === 429) await limit.pause(retryAfter(response.headers.get('retry-after')))
    if (permanent(response.status)) return 'unavailable'
    if (!response.ok) continue
    const checked = z
      .object({ pincode: z.coerce.string(), valid: z.boolean(), serviceable: z.boolean() })
      .safeParse(await response.json().catch(() => null))
    if (checked.success && checked.data.pincode === pin)
      return !checked.data.valid ? 'invalidPin' : checked.data.serviceable ? 'ok' : 'unserved'
  }
  return 'unavailable'
}
export async function inspect(rt: Runtime, awb: string) {
  for (let i = 0; i < 4; i++) {
    if (i) await backoff(i - 1)
    const { view, status } = await exchange(rt, awb)
    if (view) return view
    if (permanent(status))
      throw new RequestError(status === 401 || status === 403 ? 401 : 404, 'Shipment unavailable')
  }
  throw new RequestError(503, 'Transport system unavailable')
}

import { z } from 'zod'
import { setTimeout as sleep } from 'node:timers/promises'
import { budget, base, retryAfter } from './tms.ts'
import type { Runtime, Job } from './journal.ts'
import { RequestError } from './journal.ts'

const shape = z.object({
  awb: z.string(),
  status: z.string(),
  opted_out: z.boolean(),
  next_attempt: z.object({ date: z.string(), slot: z.string() }).nullish(),
  timeline: z
    .array(z.object({ event: z.string(), at: z.string(), detail: z.string().nullish() }))
    .optional(),
})
type View = z.output<typeof shape>
export function matches(view: View, job: Job, fromRead: boolean) {
  if (job.action === 'opt-out') return view.opted_out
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
    body: job ? JSON.stringify(job.payload) : undefined,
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

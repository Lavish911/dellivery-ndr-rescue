import test from 'node:test'
import assert from 'node:assert/strict'
import { tms, type Budget } from '../server/tms.ts'
import { opener } from '../server/opener.ts'
import { reasons } from '../shared/reasons.ts'
import { setTimeout as sleep } from 'node:timers/promises'

const sample = {
  ndr_id: 'sample',
  awb: 'demo',
  attempt_no: 1,
  reason_code: 'ADDRESS_ISSUE',
  brand: 'Test shop',
  customer: { name: 'PII_TEST_NAME', phone: 'PII_TEST_PHONE', preferred_language: 'ta' },
  courier_remark: 'PII_TEST_REMARK',
  address: { line1: 'PII_TEST_ADDRESS' },
  attempted_at: '2026-12-21T00:00:00.000Z',
  status: 'open',
}
function page(next_page: number | null = null) {
  return Response.json({ page: 1, next_page, total: 1, data: [sample] })
}
function fake(...responses: (Response | Error)[]) {
  const calls: string[] = []
  const reservations: boolean[] = []
  const pauses: number[] = []
  const limit: Budget = {
    async take(background) {
      reservations.push(background)
    },
    async pause(ms) {
      pauses.push(ms)
    },
  }
  const client = tms(
    'test-only',
    limit,
    async (input, init) => {
      calls.push(String(input))
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-only')
      const next = responses.shift()
      if (next instanceof Error) throw next
      assert(next)
      return next
    },
    (() => Promise.resolve()) as typeof sleep,
  )
  return { client, calls, reservations, pauses }
}

test('every retry needs a slot, throttling pauses the tenant and PII is stripped', async () => {
  const { client, calls, reservations, pauses } = fake(
    Error('offline'),
    new Response(null, { status: 500 }),
    new Response(null, { status: 429, headers: { 'Retry-After': '4' } }),
    page(2),
  )
  const p = await client.page('open', 1)
  assert.equal(p.next_page, 2)
  assert.equal(client.retries, 3)
  assert.deepEqual(reservations, [true, true, true, true])
  assert.deepEqual(pauses, [4000])
  assert.equal(new Set(calls).size, 1)
  assert.match(calls[0], /status=open&page=1&per_page=50/)
  assert.doesNotMatch(JSON.stringify(p), /PII_TEST|test-only/)
})
test('bad credentials fail without retry', async () => {
  const { client, calls } = fake(new Response(null, { status: 401 }))
  await assert.rejects(client.page('open', 1), /401/)
  assert.equal(calls.length, 1)
})
test('persistent faults stop after five attempts', async () => {
  const { client, calls } = fake(
    ...Array.from({ length: 5 }, () => new Response(null, { status: 503 })),
  )
  await assert.rejects(client.page('open', 1), /exhausted/)
  assert.equal(calls.length, 5)
})
test('pagination and shape errors cannot silently complete an import', async () => {
  await assert.rejects(fake(page(1)).client.page('open', 1), /pagination/)
  await assert.rejects(fake(Response.json({ data: [] })).client.page('open', 1), /schema/)
})
test('AWB requests use foreground quota and reject a different or closed shipment', async () => {
  const { client, calls, reservations } = fake(
    page(),
    page(),
    Response.json({ page: 1, next_page: null, total: 1, data: [{ ...sample, status: 'closed' }] }),
  )
  assert.equal((await client.lookup('demo'))?.ndr_id, 'sample')
  assert.equal(await client.lookup('other&x'), null)
  assert.equal(await client.lookup('demo'), null)
  assert.match(calls[1], /awb=other%26x/)
  assert.deepEqual(reservations, [false, false, false])
})
test('all five openers differ in each language and missing preferences get a choice', async () => {
  const [r] = (await fake(page()).client.page('open', 1)).data
  for (const language of ['en', 'hinglish', 'hi', 'ta', null]) {
    const messages = Object.keys(reasons).map((reason) => opener({ ...r, language, reason }))
    assert.equal(new Set(messages).size, 5)
    for (const text of messages) {
      if (language === 'hi') assert.match(text, /[\u0900-\u097f]/)
      if (language === 'ta') assert.match(text, /[\u0b80-\u0bff]/)
      if (language === null) assert.match(text, /English · हिंदी · Hinglish · தமிழ்/)
      assert.doesNotMatch(text, /PII_TEST/)
    }
  }
})

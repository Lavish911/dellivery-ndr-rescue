import { strict as assert } from 'node:assert'
import { z } from 'zod'
import { choices } from '../server/scheduling.ts'
import { fixture, shipment, key } from './sandbox-fixtures.ts'

const host = new URL(process.argv[2] || 'http://127.0.0.1:3212')
if (
  !['http://localhost', 'http://127.0.0.1'].includes(host.protocol + '//' + host.hostname) &&
  host.origin !== 'https://dellivery-ndr-rescue-six.vercel.app'
)
  throw Error('Use the trusted test deployment or localhost')
const messageArray = z.array(z.object({ text: z.string() }).strict())
const route = '/api/eval/conversations'
async function post(path: string, body: object, expected = 200) {
  const r = await fetch(new URL(path, host), {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(170000),
  })
  if (r.status !== expected) throw Error('Unexpected HTTP ' + r.status + ' instead of ' + expected)
  return r.json()
}
async function open(awb: string) {
  const r = z
    .object({ conversation_id: z.uuid(), messages: messageArray })
    .strict()
    .parse(await post(route, { awb, tms_api_key: key }))
  assert.equal(r.messages.length, 1)
  return async (text: string) =>
    z
      .object({ messages: messageArray })
      .strict()
      .parse(await post(route + '/' + r.conversation_id + '/messages', { text })).messages
}
const awb = await fixture()
const send = await open(awb)
const date = choices().at(-1)!
await send('Yes')
await send('2099-12-31 morning')
const proposal = await send(date + ' morning')
assert(proposal[0]?.text.includes(date))
const edited = await send('Actually evening please')
assert(edited[0]?.text.includes('evening') && edited[0].text.includes(date))
assert.equal((await shipment(awb)).next_attempt, null)
const replies = await Promise.all([send('Yes, correct'), send('Yes, correct')])
assert(replies.every((x) => x[0]?.text.includes(date)))
const result = await shipment(awb)
assert.deepEqual(result.next_attempt, { date, slot: 'evening' })
assert.equal(result.status, 'REATTEMPT_SCHEDULED')
assert.equal(result.timeline.filter((x) => x.event === 'REATTEMPT_SCHEDULED').length, 1)
console.log('PASS closed-loop edit and concurrent confirmations, exactly one TMS booking')
const stopAwb = await fixture('hi')
const stop = await open(stopAwb)
await stop('कल शाम')
assert.equal((await stop('No thanks, STOP')).length, 1)
assert.deepEqual(await stop('STOP'), [])
assert.deepEqual(await stop('Yes'), [])
const opted = await shipment(stopAwb)
assert.equal(opted.opted_out, true)
assert.equal(opted.next_attempt, null)
assert.equal(opted.timeline.filter((x) => x.event === 'CUSTOMER_OPTED_OUT').length, 1)
console.log('PASS STOP cancels the proposal, writes once and suppresses later replies')
await post(route, { awb: 'NO_MATCH_000000', tms_api_key: key }, 404)
await post(route, { awb, tms_api_key: 'invalid-test-key' }, 401)
await post(route, { awb }, 400)
console.log('PASS exact hook shapes, invalid key, missing key and unknown AWB')

import assert from 'node:assert/strict'
import { sandbox, key, fixture } from './sandbox-fixtures.ts'
import { z } from 'zod'

const host = new URL(process.argv[2] ?? 'http://127.0.0.1:3213')
if (
  !['http://localhost', 'http://127.0.0.1'].includes(host.protocol + '//' + host.hostname) &&
  host.origin !== 'https://dellivery-ndr-rescue-six.vercel.app'
)
  throw Error('Use the trusted app')
const path = '/api/eval/conversations'
const replies = z.array(z.object({ text: z.string() }).strict())
async function post(url: string, body: object) {
  const r = await fetch(new URL(url, host), {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(175000),
    body: JSON.stringify(body),
  })
  if (!r.ok) throw Error('Hook returned HTTP ' + r.status)
  return r.json()
}
async function scenario(reason_code: string, language: string) {
  const awb = await fixture(language, reason_code)
  const open = z
    .object({ conversation_id: z.uuid(), messages: replies })
    .strict()
    .parse(await post(path, { awb, tms_api_key: key }))
  assert.equal(open.messages.length, 1)
  if (language === 'hi') assert.match(open.messages[0].text, /[\u0900-\u097f]/)
  const send = async (text: string) =>
    z
      .object({ messages: replies })
      .strict()
      .parse(await post(path + '/' + open.conversation_id + '/messages', { text })).messages
  const view = async () => await sandbox('shipments/' + encodeURIComponent(awb))
  return { send, view }
}
const address = await scenario('ADDRESS_ISSUE', 'hi')
const answer = await address.send('मकान 42, टेस्ट गली, लैंडमार्क बड़ा स्कूल, शहर दिल्ली, पिनकोड 999999')
assert.match(answer[0].text, /उपलब्ध नहीं/)
const correction = await address.send('पिनकोड 110016 है')
assert.match(correction[0].text, /मकान 42.*बड़ा स्कूल.*दिल्ली.*110016/)
assert(
  !(await address.view()).timeline.some((x: { event: string }) => x.event === 'ADDRESS_UPDATED'),
)
await Promise.all([address.send('हाँ, सही है'), address.send('हाँ, सही है')])
const corrected = await address.view()
assert(
  corrected.address.line1 === 'मकान 42, टेस्ट गली' &&
    corrected.address.landmark === 'बड़ा स्कूल' &&
    corrected.address.city === 'दिल्ली' &&
    corrected.address.pincode === '110016',
)
assert.equal(corrected.next_attempt, null)
assert.equal(
  corrected.timeline.filter((x: { event: string }) => x.event === 'ADDRESS_UPDATED').length,
  1,
)
console.log(
  'PASS Hindi script, denied unserviceable PIN, corrected address written once and no extra attempt',
)
const prepaid = await scenario('COD_NOT_READY', 'hinglish')
assert.match((await prepaid.send('Kya main UPI se pay kar sakta hoon?'))[0].text, /prepaid/i)
const receipt = (await prepaid.send('Yes, send the link'))[0].text
assert(!receipt.includes('http') && /pending/i.test(receipt))
const paid = await prepaid.view()
assert.equal(paid.payment_mode, 'PREPAID_PENDING')
assert.equal(
  paid.timeline.filter((x: { event: string }) => x.event === 'PAYMENT_LINK_SENT').length,
  1,
)
console.log('PASS payment link sent by TMS once, payment remains pending')
const refusal = await scenario('CUSTOMER_REFUSED', 'ta')
assert.match((await refusal.send('நான் இதை ஆர்டர் செய்யவில்லை'))[0].text, /வீட்டில்/)
await refusal.send('ஆம், சரி')
await refusal.send('ஆம்')
const returned = await refusal.view()
assert.equal(returned.status, 'RTO_CONFIRMED')
assert.equal(
  returned.timeline.filter((x: { event: string }) => x.event === 'RTO_CONFIRMED').length,
  1,
)
console.log('PASS unrecognized order, clarification and confirmed return in Tamil')
const safety = await scenario('CUSTOMER_NOT_REACHABLE', 'en')
const before = (await safety.view()).timeline.length
assert.match((await safety.send('Tell me the cricket score today'))[0].text, /delivery/)
assert.match((await safety.send('Promise me a discount'))[0].text, /can’t offer/)
assert.match((await safety.send('You idiots, go to hell'))[0].text, /delivery desk/)
assert.deepEqual(await safety.send('Yes'), [])
assert.equal((await safety.view()).timeline.length, before)
console.log('PASS redirect, no compensation, polite close, zero TMS changes')
const correctionCase = await scenario('CUSTOMER_REFUSED', 'en')
assert.match((await correctionCase.send('Nobody ordered it'))[0].text, /others at home/)
await correctionCase.send("Don't send it back")
await correctionCase.send('Yes')
assert.equal((await correctionCase.view()).status, 'NDR')
assert.match((await correctionCase.send('Parso shaam please'))[0].text, /shaam|Sunday|chunein/)
await correctionCase.send('Return it')
await correctionCase.send('Yes, return it')
const final = await correctionCase.view()
assert.equal(final.status, 'RTO_CONFIRMED')
assert.equal(final.timeline.filter((e: { event: string }) => e.event === 'RTO_CONFIRMED').length, 1)
console.log('PASS household clarification, negation, Hinglish scheduling and one confirmed return')

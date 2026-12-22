import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { laboratory, type Input } from './pilot.ts'
import { turn } from '../server/conversations.ts'
import { permitted, policy } from '../server/brands.ts'
import { sweep } from '../server/timers.ts'
import { phrase } from '../server/messages.ts'
import { opener } from '../server/opener.ts'
import { settings } from '../server/brands.ts'

const base: Input = {
  brand: 'Example',
  reason_code: 'ADDRESS_ISSUE',
  language: 'en',
  city: 'Lucknow',
}
const options = { skip: !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL required' }
test('a different browser cannot read or authorize a private address draft', options, async () => {
  const c = await lab.open(base)
  const a = await turn(c.rt, c.id, 'Unit 44, Demo Lane, near Mock Plaza, pin 110016', 0)
  assert('draftToken' in a && a.draftToken)
  const v = (await c.read()).version
  await assert.rejects(turn(c.rt, c.id, 'Yes', v), /address again/)
  const changed = await turn(c.rt, c.id, 'pin 800012', v)
  assert.doesNotMatch(changed.messages[0].text, /Mock Plaza|Unit 44/)
  assert.equal(c.writes.length, 0)
})
let lab: ReturnType<typeof laboratory>
before(async () => {
  if (!options.skip) {
    process.env.NDR_DATA_KEY = randomBytes(32).toString('hex')
    lab = laboratory()
    await lab.setup()
  }
})
after(async () => {
  await lab?.cleanup()
})

test('all ten pilot brands inherit safety and the example brand restricts actions and languages', () => {
  assert.equal(policy('Unknown').tone, 'neutral')
  assert.notEqual(policy('Plum').tone, policy('boAt').tone)
  assert(!permitted('Example Limited', 'en', 'payment-mode'))
  assert(!permitted('Example Limited', 'ta', 'rto'))
  assert(permitted('Example Limited', 'ta', 'opt-out'))
  const report = {
    ...base,
    brand: 'Example Limited',
    reason: 'COD_NOT_READY',
    awb: 'A',
    attempt_no: 1,
    attempted_at: '',
    ndr_id: 'N',
    status: undefined,
  }
  assert.doesNotMatch(opener(report), /online/)
})

test(
  'address repair preserves fields, verifies PIN and recovers a lost response without logging an address',
  options,
  async () => {
    const c = await lab.open(base, 'lost')
    const one = await c.send('Unit 88, Sample Street, near River Library, city Patna, pin 999999')
    assert.equal(one[0], phrase('en', 'unserved'))
    await c.send('yes')
    assert.equal(c.writes.length, 0)
    const corrected = await c.send('The correct pincode is 800012')
    assert.match(corrected[0], /Unit 88.*River Library.*Patna.*800012/)
    await c.send('Yes')
    await c.send('Yes')
    assert.equal(c.writes.length, 1)
    assert.equal(c.view.timeline[0].event, 'ADDRESS_UPDATED')
    assert.equal(c.writes[0].body.pincode, '800012')
    assert.equal(c.pins.filter((x) => x === '800012').length, 2)
    const history = await c.read()
    assert.equal(history.phase, 'updated')
    assert(history.events.some((e) => e.kind === 'reconciled'))
    const raw = await lab.db.query(
      'SELECT c.proposal,j.payload FROM conversation c JOIN write_job j ON j.conversation_id=c.id WHERE c.id=$1',
      [c.id],
    )
    assert.doesNotMatch(JSON.stringify([history, raw.rows]), /Sample Street|River Library|800012/)
  },
)

test('a failed serviceability request never becomes a valid address', options, async () => {
  const c = await lab.open(base, 'pinOffline')
  const [msg] = await c.send('Plot 33, ABC Road, near Metro Station, pin 110016')
  assert.equal(msg, phrase('en', 'unavailable'))
  await c.send('yes')
  assert.equal(c.writes.length, 0)
})
test(
  'Hindi address and corrected landmark require consent on the current version',
  options,
  async () => {
    const c = await lab.open({ ...base, language: 'hi' })
    const [ask] = await c.send('मकान १२, नई गली, पिनकोड २२६०१०')
    assert.match(ask, /पहचान/)
    const [confirm] = await c.send('लैंडमार्क लाल मंदिर')
    assert.match(confirm, /लाल मंदिर/)
    const v = (await c.read()).version
    const [next] = await c.send('लैंडमार्क सरकारी स्कूल')
    assert.match(next, /सरकारी स्कूल/)
    await assert.rejects(c.send('हाँ', v), /changed/)
    await c.send('हाँ')
    assert.equal(c.writes.length, 1)
    assert.equal(c.writes[0].body.landmark, 'सरकारी स्कूल')
  },
)
test(
  'prepaid and RTO reconcile a missing response and require a fresh confirmation',
  options,
  async () => {
    for (const action of ['payment-mode', 'rto']) {
      const c = await lab.open({ ...base, reason_code: 'COD_NOT_READY' }, 'lost')
      await c.send('कल शाम')
      await c.send(action === 'rto' ? 'Return the package' : 'Please switch to prepaid')
      assert.equal(c.writes.length, 0)
      await Promise.all([c.send('Yes'), c.send('Yes')])
      assert.equal(c.writes.length, 1)
      assert.equal(c.writes[0].action, action)
      assert((await c.read()).events.some((e) => e.kind === 'reconciled'))
    }
  },
)
test(
  'silence produces one reminder and a durable handoff, opt-out wins after handoff',
  options,
  async () => {
    const c = await lab.open(base)
    c.advance(29)
    assert.equal(await c.tick(), 'skipped')
    c.advance(2)
    await Promise.all([sweep(c.rt), c.tick()])
    assert.equal((await c.read()).events.filter((e) => e.kind === 'reminder').length, 1)
    c.advance(60)
    assert.equal(await c.tick(), 'handoff')
    assert.deepEqual(await c.send('Tomorrow afternoon'), [])
    assert.equal((await c.read()).phase, 'handoff')
    await c.send('STOP')
    assert.equal(c.view.opted_out, true)
    assert.deepEqual(await c.send('Yes'), [])
  },
)
test('manual owner, previous reply and suppression each interrupt the timer', options, async () => {
  for (const scenario of ['reply', 'owner', 'stop']) {
    const c = await lab.open(base)
    if (scenario === 'owner')
      await lab.db.query("UPDATE conversation SET owner='desk' WHERE id=$1", [c.id])
    else await c.send(scenario === 'reply' ? 'Tomorrow' : 'STOP')
    c.advance(40)
    assert.equal(await c.tick(), 'skipped')
    assert(!(await c.read()).events.some((e) => e.kind === 'reminder'))
  }
})
test(
  'unsupported language and disabled action require desk help. Brand changes block execution',
  options,
  async () => {
    for (const text of ['தமிழ்', 'Pay online']) {
      const c = await lab.open({ ...base, brand: 'Example Limited' })
      await c.send(text)
      assert.equal((await c.read()).phase, 'handoff')
      assert.equal(c.writes.length, 0)
    }
    const c = await lab.open({ ...base, brand: 'Temporary' })
    await c.send('Tomorrow morning')
    settings.brands.Temporary = { allowed: [] }
    try {
      await c.send('yes')
      assert.equal(c.writes.length, 0)
    } finally {
      delete settings.brands.Temporary
    }
  },
)
test(
  'ambiguous and abusive replies invalidate a proposal without starting a return',
  options,
  async () => {
    for (const text of [
      'What is the weather today?',
      'I want a refund',
      'No, do not cancel',
      'You are an idiot',
      'Do not return my parcel',
    ]) {
      const c = await lab.open({ ...base, reason_code: 'CUSTOMER_REFUSED' })
      await c.send('I did not order this')
      await c.send(text)
      await c.send('Yes')
      assert.equal(c.writes.length, 0, text)
    }
  },
)
test(
  'a missed delivery in Hinglish can mention home without reporting an address issue',
  options,
  async () => {
    const c = await lab.open({ ...base, reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.send('Aaj ghar par nahi tha, kal subah aa jana')
    assert.equal(c.writes.length, 0)
    const [reply] = await c.send('Main ghar par nahi tha, kal subah aa jana')
    assert.match(reply, /subah/)
    await c.send('Haan')
    assert.equal(c.writes[0].action, 'reattempt')
  },
)

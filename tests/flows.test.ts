import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { laboratory, type Input } from './pilot.ts'
import { turn } from '../server/conversations.ts'
import { permitted, policy } from '../server/brands.ts'
import { sweep, wakeChat } from '../server/timers.ts'
import { maintain } from '../server/maintenance.ts'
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
test(
  'a delayed worker reminds once and leaves a full reply window before handoff',
  options,
  async () => {
    const c = await lab.open(base)
    const jobs: [number, string][] = []
    c.rt.wake = (_, seconds, stage) => jobs.push([seconds, stage])
    c.advance(240)
    await Promise.all([sweep(c.rt, false), wakeChat(c.rt, c.id), c.tick()])
    assert.deepEqual(jobs, [[3600, 'handoff']])
    c.advance(59)
    assert.equal(await c.tick(), 'skipped')
    c.advance(1)
    await Promise.all([sweep(c.rt, false), wakeChat(c.rt, c.id)])
    const events = (await c.read()).events.map((e) => e.kind)
    assert.deepEqual(events, ['started', 'reminder', 'handoff'])
    assert.equal(c.writes.length, 0)
  },
)
test(
  'targeted wake resolves the right session and skips replies and revoked sessions',
  options,
  async () => {
    const c = await lab.open(base)
    const other = await lab.open(base)
    c.advance(35)
    assert.equal(await wakeChat({ ...c.rt, tenant: other.rt.tenant }, c.id), 'reminder')
    await c.send('Stop the messages')
    c.advance(100)
    assert.equal(await wakeChat(c.rt, c.id), 'skipped')
    await lab.db.query('DELETE FROM eval_session WHERE conversation_id=$1', [c.id])
    assert.equal(await wakeChat(other.rt, c.id), 'skipped')
    assert.equal((await other.read()).events.length, 1)
  },
)
test(
  'action-specific consent is limited to the pending proposal and recovers lost writes',
  options,
  async () => {
    for (const [request, answer, action] of [
      ['Nobody ordered it', 'Yes, return it', 'rto'],
      ['Pay online', 'Yes, send the link', 'payment-mode'],
      ['परसों शाम', 'हाँ समय पक्का करें', 'reattempt'],
      ['ஆன்லைனில் செலுத்த', 'ஆம் இணைப்பை அனுப்புங்கள்', 'payment-mode'],
      ['Wapas bhejo', 'Haan wapas bhej do', 'rto'],
    ]) {
      const c = await lab.open(base, 'lost')
      const [proposal] = await c.send(request)
      if (request === 'Nobody ordered it') assert.match(proposal, /others at home/)
      assert.equal(c.writes.length, 0)
      await Promise.all([c.send(answer), c.send(answer)])
      assert.deepEqual(
        c.writes.map((w) => w.action),
        [action],
      )
    }
    for (const text of [
      'Yes, send the link',
      'Yes, book it',
      'Yes, return it if I get a refund',
      'Yes, cancel that slot',
    ]) {
      const c = await lab.open(base)
      await c.send('Return it')
      await c.send(text)
      assert.equal(c.writes.length, 0)
    }
  },
)
test('Hinglish timing survives English politeness', options, async () => {
  const c = await lab.open(base)
  assert.match((await c.send('Kal shaam ko please'))[0], /shaam/)
  assert.equal((await c.read()).locale, 'hinglish')
})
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
    await Promise.all([sweep(c.rt, false), c.tick()])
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
  'two scheduler triggers claim one cycle and open only a fresh eligible shipment',
  options,
  async () => {
    const c = await lab.open(base)
    const feed = async (input: Parameters<typeof fetch>[0]) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/ndr')) {
        const data =
          url.searchParams.get('status') === 'closed'
            ? []
            : ['fresh', 'old', 'opted', 'scheduled'].map((awb) => ({
                awb,
                ndr_id: awb,
                attempt_no: 1,
                brand: 'Example',
                reason_code: 'COD_NOT_READY',
                attempted_at: new Date(
                  c.rt.now!().getTime() - (awb === 'old' ? 86400000 : 60000),
                ).toISOString(),
                customer: { preferred_language: 'hi' },
                status: 'open',
              }))
        return Response.json({ page: 1, total: data.length, next_page: null, data })
      }
      const awb = url.pathname.split('/').at(-1)!
      return Response.json({
        ...c.view,
        awb,
        opted_out: awb === 'opted',
        status: awb === 'scheduled' ? 'REATTEMPT_SCHEDULED' : 'NDR',
      })
    }
    const rt = { ...c.rt, request: feed }
    const results = await Promise.all([maintain(rt, false), maintain(rt, false)])
    assert.equal(results.filter((r) => 'busy' in r).length, 1)
    assert(results.every((r) => !r.failed))
    const events = async () =>
      (
        await lab.db.query(
          "SELECT ndr_id,phase,opened_at FROM conversation WHERE tenant=$1 AND ndr_id<>'TEST' ORDER BY ndr_id",
          [rt.tenant],
        )
      ).rows
    const rows = await events()
    assert.deepEqual(
      rows.map((r) => [r.ndr_id, r.phase, !!r.opened_at]),
      [
        ['fresh', 'collecting', true],
        ['old', 'collecting', false],
        ['opted', 'stopped', false],
        ['scheduled', 'review', false],
      ],
    )
    await sweep(rt, false)
    assert.deepEqual(await events(), rows)
    assert.equal(c.writes.length, 0)
  },
)

test(
  'background cycle verifies an interrupted write from TMS evidence with no new POST',
  options,
  async () => {
    const c = await lab.open({ ...base, reason_code: 'FUTURE_DELIVERY_REQUESTED' })
    await c.send('Tomorrow evening')
    await c.send('Yes')
    // Recreate the durable state just before the worker persisted the committed response.
    await lab.db.query("UPDATE write_job SET status='pending' WHERE conversation_id=$1", [c.id])
    await lab.db.query("UPDATE conversation SET phase='writing' WHERE id=$1", [c.id])
    const result = await maintain(c.rt, false)
    assert('recovery' in result && result.recovery?.processed === 1)
    assert.equal((await c.read()).phase, 'scheduled')
    assert.equal(c.writes.length, 1)
  },
)

test(
  'fresh paraphrases and corrections never authorize a rejected slot or a negated return',
  options,
  async () => {
    for (const text of [
      'Tomorrow morning does not work',
      'kal shaam nahi',
      'कल शाम नहीं',
      'நாளை காலை முடியாது',
      "I don't want to cancel",
      "Don't send it back",
      'Do not send the parcel back',
      'Please don’t reschedule Monday evening',
      'I want to keep it',
      'Yes but cancel that slot',
      'wapas mat bhejo',
      'वापस नहीं भेजना',
      'திருப்பி அனுப்ப வேண்டாம்',
    ]) {
      const c = await lab.open({ ...base, reason_code: 'CUSTOMER_NOT_REACHABLE' })
      await c.send('tmrw mrng')
      assert.equal((await c.read()).phase, 'confirming')
      await c.send(text)
      await c.send('yes')
      assert.equal(c.writes.length, 0, text)
    }
  },
)

test(
  'opt-out overrides edits and subsequent consent in mixed language messages',
  options,
  async () => {
    for (const text of [
      'STOP, tomorrow evening',
      'Please stop all messages',
      'No thanks, STOP',
      'Stop the messages',
      'Please stop these notifications',
      'Do not contact me again',
    ]) {
      const c = await lab.open(base)
      await c.send('कल शाम')
      await c.send(text)
      assert.deepEqual(await c.send('जी हाँ'), [])
      assert.deepEqual(
        c.writes.map((w) => w.action),
        ['opt-out'],
      )
    }
  },
)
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

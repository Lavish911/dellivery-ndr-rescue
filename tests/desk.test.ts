import assert from 'node:assert/strict'
import { test, before, after } from 'node:test'
import { randomUUID, randomBytes } from 'node:crypto'
import { laboratory } from './pilot.ts'
import { command, operate } from '../server/desk.ts'
import { inbox, sync } from '../server/sync.ts'
import { thread } from '../server/conversations.ts'
import { costs, metrics, reports, pct, defaults, type RecordRow } from '../shared/metrics.ts'
import { savePage } from '../server/sync.ts'
import { transaction } from '../server/db.ts'
const dbTest = { skip: !process.env.TEST_DATABASE_URL }
test('a bounded poll sees a newly appended report on page 40 immediately', dbTest, async () => {
  const c = await lab.open(sample)
  const calls: number[] = []
  await sync(
    lab.db,
    c.rt.tenant,
    {
      async page(status, n) {
        calls.push(n)
        return {
          page: n,
          next_page: n < 40 ? n + 1 : null,
          total: 2000,
          data: [
            {
              awb: 'EDGE' + n,
              ndr_id: 'N' + n,
              brand: 'Example',
              reason: 'COD_NOT_READY',
              status,
              language: 'hi',
              attempt_no: 1,
              attempted_at: '2026-12-21T04:00:00Z',
            },
          ],
        }
      },
    },
    1,
  )
  assert.deepEqual(calls, [1, 40])
  const list = await inbox(lab.db, c.rt.tenant)
  assert(list.items.some((x) => x.awb === 'EDGE40'))
  assert.equal(list.lastSync, null)
})
let lab: ReturnType<typeof laboratory>
before(async () => {
  if (!dbTest.skip) {
    process.env.NDR_DATA_KEY = randomBytes(32).toString('hex')
    lab = laboratory()
    await lab.setup()
  }
})
after(async () => {
  await lab?.cleanup()
})
const sample = {
  reason_code: 'CUSTOMER_NOT_REACHABLE',
  language: 'en' as const,
  city: 'Pune',
  brand: 'Example',
}
const a = randomUUID(),
  b = randomUUID()
type Case = Awaited<ReturnType<typeof lab.open>>
async function act(c: Case, action: string, operator = a) {
  const version = (await c.read()).version
  return operate(c.rt, command.parse({ action, operator, id: c.id, version }))
}

test(
  'two claims serialize, operator alone can send, STOP cancels control and reminders',
  dbTest,
  async () => {
    const c = await lab.open(sample)
    const results = await Promise.allSettled([act(c, 'claim', a), act(c, 'claim', b)])
    assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1)
    const winner = results[0].status === 'fulfilled' ? a : b
    const loser = winner === a ? b : a
    await assert.rejects(act(c, 'ask', loser))
    assert((await thread(c.rt, c.id, false, winner)).mine)
    c.advance(31)
    assert.equal(await c.tick(), 'skipped')
    await act(c, 'claim', loser)
    await assert.rejects(act(c, 'ask', winner))
    await act(c, 'ask', loser)
    assert.equal((await c.send('STOP')).length, 1)
    await assert.rejects(act(c, 'ask', loser))
    assert.deepEqual(await c.send('Yes'), [])
    assert.equal(c.writes.length, 1)
  },
)
test(
  'takeover invalidates a bot proposal and release requires new confirmation',
  dbTest,
  async () => {
    const c = await lab.open(sample)
    await c.send('tomorrow afternoon')
    const stale = (await c.read()).version
    await act(c, 'claim')
    await assert.rejects(c.send('Yes', stale))
    assert.deepEqual(await c.send('Yes'), [])
    await act(c, 'release')
    await c.send('Yes')
    assert.equal(c.writes.length, 0)
    assert.equal((await c.read()).owner, 'agent')
  },
)
test(
  'all four assisted actions require customer consent and reconcile a committed response loss',
  dbTest,
  async () => {
    for (const [message, action] of [
      ['tomorrow evening', 'reattempt'],
      ['Pay online', 'payment-mode'],
      ['Return my parcel', 'rto'],
      ['Unit 72, Orange Lane, near Test Garden, pin 411021', 'address'],
    ]) {
      const c = await lab.open(sample, 'lost')
      await act(c, 'claim')
      assert.deepEqual(await c.send(message), [])
      assert.equal((await c.read()).phase, 'draft')
      await assert.rejects(act(c, 'apply'))
      await act(c, 'send')
      await assert.rejects(act(c, 'apply'))
      assert.deepEqual(await c.send('Yes'), [])
      assert.equal((await c.read()).phase, 'consented')
      await assert.rejects(act(c, 'apply', b))
      await act(c, 'apply')
      await assert.rejects(act(c, 'apply'))
      assert.equal(c.writes.length, 1)
      assert.equal(c.writes[0].action, action)
      const saved = await c.read()
      assert(saved.events.some((e) => e.kind === 'reconciled'))
      assert(!saved.events.some((e) => e.actor === 'agent' && e.kind === 'reply'))
      assert.doesNotMatch(JSON.stringify(saved), /Orange Lane|Test Garden/)
      const result = await inbox(c.rt.db, c.rt.tenant)
      assert.equal(result.metrics.resolved, 1)
      assert.equal(result.metrics.rescued, action === 'rto' ? 0 : 1)
      assert.equal(result.metrics.assisted, 1)
      assert.equal(result.metrics.manual, 2)
    }
  },
)
test(
  'changed customer intent invalidates approval and unresolved results prevent another dispatch',
  dbTest,
  async () => {
    const c = await lab.open(sample)
    await act(c, 'claim')
    await act(c, 'payment')
    await c.send('yes')
    await c.send('No')
    await assert.rejects(act(c, 'apply'))
    await act(c, 'close')
    assert.equal(c.writes.length, 0)
    const other = await lab.open(sample)
    await other.rt.db.query("UPDATE conversation SET phase='review' WHERE id=$1", [other.id])
    await assert.rejects(act(other, 'claim'))
    await assert.rejects(act(other, 'reconcile'))
  },
)
test(
  'checkpointed polling imports a missed event without duplicating its opener',
  dbTest,
  async () => {
    const c = await lab.open(sample)
    const feed = {
      async page(status: 'open' | 'closed', n: number) {
        return {
          page: n,
          next_page: status === 'open' && n === 1 ? 2 : null,
          total: 2,
          data:
            status === 'open'
              ? [
                  {
                    attempted_at: '2026-12-21T04:00:00Z',
                    attempt_no: 1,
                    brand: 'Test',
                    reason: 'COD_NOT_READY',
                    language: 'en',
                    status,
                    ndr_id: 'missed' + n,
                    awb: 'missed' + n,
                  },
                ]
              : [],
        }
      },
    }
    await sync(lab.db, c.rt.tenant, feed, 1)
    await sync(lab.db, c.rt.tenant, feed, 2)
    await sync(lab.db, c.rt.tenant, feed)
    assert.equal((await inbox(lab.db, c.rt.tenant)).items.length, 3)
  },
)
test(
  'shipment history joins only the same tenant and AWB without mixing active turns',
  dbTest,
  async () => {
    const c = await lab.open(sample)
    const foreign = await lab.open(sample)
    await foreign.send('Pay online')
    await c.send('Tomorrow morning')
    const second = await transaction(c.rt.db, async (db) => {
      await savePage(
        db,
        c.rt.tenant,
        'open',
        ['SYNTHETIC', 'other'].map((awb) => ({
          awb,
          ndr_id: 'later-' + awb,
          attempt_no: 2,
          attempted_at: '2026-12-22T06:00:00Z',
          reason: 'ADDRESS_ISSUE',
          language: 'en',
          brand: 'Example',
          status: 'open' as const,
        })),
      )
      return (
        await db.query("SELECT id FROM conversation WHERE tenant=$1 AND ndr_id='later-SYNTHETIC'", [
          c.rt.tenant,
        ])
      ).rows[0].id
    })
    const view = await thread(c.rt, second)
    assert.equal(view.events.length, 0)
    assert.equal(view.related.length, 1)
    assert.equal(view.related[0].attempt_no, 1)
    assert.match(JSON.stringify(view.related), /morning/)
    assert.doesNotMatch(JSON.stringify(view.related), /prepaid|Online payment/)
  },
)
test('shipment cohorts deduplicate, supersede rescues and include unsuccessful spend', () => {
  const base: RecordRow = {
    awb: 'A',
    attempted_at: '2026-12-21T00:00Z',
    opened: '2026-12-21T00:15Z',
    answered: '2026-12-21T00:20Z',
    resolved: '2026-12-21T01:00Z',
    outcome: 'address',
    outbound: 3,
    manual: 1,
    assisted: true,
    opted: false,
    abuse: false,
    handoff: false,
    historical: false,
  }
  const m = metrics(
    [
      base,
      { ...base, outcome: 'rto', resolved: '2026-12-21T03:00Z' },
      { ...base, awb: 'B' },
      { ...base, awb: 'C', answered: null, resolved: null, outcome: null },
    ],
    Date.parse('2026-12-21T05:00Z'),
  )
  assert.deepEqual(
    [
      m.total,
      m.contacted,
      m.reached,
      m.timely,
      m.resolved,
      m.rescued,
      m.returns,
      m.median,
      m.p90,
      m.oldest,
    ],
    [3, 3, 2, 3, 2, 1, 1, 120, 168, 300],
  )
  assert.equal(pct(m.rescued, m.total), '33.33%')
  const byPeriod = reports(
    [
      { ...base, attempted_at: '2026-12-20T18:29Z', historical: true },
      { ...base, outcome: 'rto', resolved: '2026-12-21T03:00Z' },
      { ...base, awb: 'B', attempted_at: '2026-12-20T18:30Z' },
      { ...base, awb: 'C', attempted_at: '2026-11-01T08:00Z', due: true },
    ],
    Date.parse('2026-12-21T04:00Z'),
  )
  assert.equal(byPeriod.today.all.total, 1)
  assert.equal(byPeriod.today.fresh.rescued, 1)
  assert.equal(byPeriod.week.historical.returns, 1)
  assert.equal(byPeriod.month.all.total, 2)
  assert.equal(byPeriod.all.all.due, 1)
  assert.equal(byPeriod.all.all.total, 3)
  assert.equal(pct(1, 10), '10%')
  assert.equal(costs(metrics([]), defaults).per, null)
  assert.deepEqual(costs(m, { model: 1, channel: 1, voice: 2, infrastructure: 5, labor: 3 }), {
    per: 20,
    spend: 20,
    labor: 9,
    withLabor: 29,
  })
})

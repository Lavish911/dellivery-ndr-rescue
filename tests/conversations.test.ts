import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { Pool } from 'pg'
import { migrate, fingerprint } from '../server/db.ts'
import { start, thread, turn } from '../server/conversations.ts'
import { session, type Runtime } from '../server/journal.ts'
import { route } from '../server/routes.ts'
import { createServer } from 'node:http'
const connectionString = process.env.TEST_DATABASE_URL
const db = new Pool({ connectionString }),
  locks = new Pool({ connectionString })
const tenants: string[] = []
const options = { skip: !connectionString && 'TEST_DATABASE_URL required' }
before(async () => {
  process.env.NDR_DATA_KEY = randomBytes(32).toString('hex')
  if (connectionString) await migrate(db)
})
after(async () => {
  if (connectionString)
    for (const table of [
      'conversation',
      'ndr',
      'sync_cursor',
      'request_slot',
      'pause_until',
      'suppression',
    ]) {
      await db.query('DELETE FROM ' + table + ' WHERE tenant=ANY($1::text[])', [tenants])
    }
  await Promise.all([db.end(), locks.end()])
})

function fake(mode = 'ok') {
  const key = randomUUID(),
    tenant = fingerprint(key)
  tenants.push(tenant)
  const sent: { path: string; id: string; payload: string }[] = []
  let next: { date: string; slot: string; note: string } | null = null
  let opted = false
  let now = new Date('2026-12-21T08:30:00Z')
  let offline = false
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    const h = new Headers(init?.headers)
    assert.equal(h.get('authorization'), 'Bearer ' + key)
    if (url.pathname.endsWith('/ndr')) {
      const awb = url.searchParams.get('awb')
      return Response.json({
        data: [
          {
            awb,
            ndr_id: 'test-' + awb,
            reason_code: 'FUTURE_DELIVERY_REQUESTED',
            brand: 'Test Shop',
            attempt_no: 1,
            attempted_at: '2026-12-20T14:00:00.000Z',
            status: 'open',
            customer: { preferred_language: 'en', phone: '9988776655', name: 'PrivateCustomer' },
          },
        ],
        total: 1,
        next_page: null,
        page: 1,
      })
    }
    const awb = url.pathname.split('/')[3]
    if (offline) return new Response(null, { status: 503 })
    if (init?.method === 'POST') {
      const payload = String(init.body)
      sent.push({ path: url.pathname, id: h.get('Idempotency-Key')!, payload })
      if (mode === 'before' && sent.length === 1) return new Response(null, { status: 500 })
      if (mode === 'permanent') return new Response(null, { status: 422 })
      if (url.pathname.endsWith('/opt-out')) opted = true
      else next = JSON.parse(payload)
      if (mode === 'lost') throw Error('Socket closed after commit')
      if (mode === 'conflict' && next) {
        next.note = 'Different booking by the desk'
        throw Error('Connection lost')
      }
      if (mode === 'unavailable') {
        offline = true
        throw Error('No response')
      }
    }
    return Response.json({
      awb,
      status: next ? 'REATTEMPT_SCHEDULED' : 'NDR',
      opted_out: opted,
      next_attempt: next,
      timeline: next
        ? [
            {
              event: 'REATTEMPT_SCHEDULED',
              at: now.toISOString(),
              detail: next.date + ' ' + next.slot + ': ' + next.note,
            },
          ]
        : [],
    })
  }
  const rt: Runtime = { db, locks, key, tenant, request, now: () => now }
  async function open(awb = 'DEMO') {
    const res = await start(rt, awb, key)
    const { id } = await session(rt, res.conversation_id)
    return {
      id,
      res,
      send: (text: string, v?: number) => turn(rt, id, text, v),
      read: () => thread(rt, id),
    }
  }
  return {
    rt,
    open,
    sent,
    advance: () => {
      now = new Date('2026-12-22T03:00:00Z')
    },
  }
}

test(
  'a lost POST response is reconciled and simultaneous confirmations have one effect',
  options,
  async () => {
    const x = fake('lost'),
      c = await x.open()
    await c.send('Yes')
    await c.send('Tomorrow')
    await c.send('afternoon')
    const stale = (await c.read()).version
    await c.send('Actually evening please')
    await assert.rejects(c.send('Yes', stale), /changed/)
    assert.equal(x.sent.length, 0)
    const [a, b] = await Promise.all([c.send('Yes'), c.send('Yes')])
    assert.match(a.messages[0].text, /evening/)
    assert.equal(b.messages[0].text, a.messages[0].text)
    assert.equal(x.sent.length, 1)
    assert.equal((await c.read()).phase, 'scheduled')
    assert((await c.read()).events.some((e) => e.kind === 'reconciled'))
  },
)
test('an identical slot without the job reference needs review', options, async () => {
  const x = fake('conflict')
  const c = await x.open()
  await c.send('Tomorrow morning')
  await c.send('Yes')
  await c.send('Yes')
  assert.equal(x.sent.length, 1)
  const audit = await c.read()
  assert.equal(audit.phase, 'review')
  assert(audit.events.some((e) => e.kind === 'blocked'))
  assert(!audit.events.some((e) => e.kind === 'verified'))
})
test('a rejected remote opt-out cannot undo local suppression', options, async () => {
  const x = fake('permanent')
  const c = await x.open()
  assert.equal((await c.send('STOP')).messages.length, 1)
  assert.deepEqual((await c.send('Tomorrow morning')).messages, [])
  assert.deepEqual((await x.open('SECOND')).res.messages, [])
  assert.equal((await c.read()).phase, 'stopped')
  assert.equal(x.sent.length, 1)
})
test('pre-commit failure reuses the exact key and payload', options, async () => {
  const x = fake('before'),
    c = await x.open()
  await c.send('kal shaam')
  await c.send('haan')
  assert.equal(x.sent.length, 2)
  assert.ok(x.sent[0].id)
  assert.deepEqual(x.sent[0], x.sent[1])
})
test(
  'decline, bare yes, expired or invalid slot and policy demands never authorize a write',
  options,
  async () => {
    const x = fake(),
      c = await x.open()
    for (const t of [
      'yes',
      'tomorrow morning',
      'no',
      'yes',
      'today afternoon',
      'yes if you give a discount',
      'yes',
      'next week afternoon',
      'yes',
      'today evening',
    ])
      await c.send(t)
    x.advance()
    await c.send('yes')
    assert.equal(x.sent.length, 0)
    assert.equal((await c.read()).phase, 'collecting')
  },
)
test(
  'opt-out suppresses other shipments for the same customer and expires capabilities',
  options,
  async () => {
    const x = fake(),
      a = await x.open(),
      b = await x.open('SECOND')
    await a.send('tomorrow morning')
    assert.equal((await a.send('STOP')).messages.length, 1)
    assert.deepEqual((await a.send('stop')).messages, [])
    assert.deepEqual((await b.send('yes')).messages, [])
    assert.equal((await b.read()).phase, 'stopped')
    assert.equal(x.sent.length, 1)
    assert.match(x.sent[0].path, /opt-out$/)
    const scoped = await x.open('THIRD')
    assert.deepEqual(scoped.res.messages, [])
    await db.query("UPDATE eval_session SET expires_at=now()-interval '1 minute' WHERE handle=$1", [
      a.res.conversation_id,
    ])
    await assert.rejects(session(x.rt, a.res.conversation_id), /expired/)
  },
)
test('tenant isolation, encrypted key storage and masked transcript', options, async () => {
  const x = fake(),
    y = fake(),
    a = await x.open(),
    b = await y.open()
  assert.notEqual(a.id, b.id)
  await assert.rejects(thread(y.rt, a.id), /not found/)
  await a.send('PrivateCustomer 9988776655 hello@example.com 17 Private Street 111222')
  const { rows } = await db.query('SELECT sealed_key FROM eval_session WHERE conversation_id=$1', [
    a.id,
  ])
  assert(!JSON.stringify(rows).includes(x.rt.key))
  assert.doesNotMatch(
    JSON.stringify(await a.read()),
    /9988776655|PrivateCustomer|example.com|111222|Private Street/,
  )
})
test('uncertain result stays in review and cannot start a new booking', options, async () => {
  const x = fake('unavailable'),
    c = await x.open()
  await c.send('tomorrow afternoon')
  const result = await c.send('yes')
  assert.match(result.messages[0].text, /could not verify/i)
  await c.send('tomorrow morning')
  await c.send('yes')
  assert.equal((await c.read()).phase, 'review')
  assert.equal(x.sent.length, 1)
})
test('evaluator routes require the flag and honor both POST response shapes', options, async () => {
  const x = fake()
  const server = createServer(
    (req, res) =>
      void route(req.url?.endsWith('messages') ? 'message' : 'start', () => x.rt)(req, res),
  )
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert(address && typeof address === 'object')
  const base = 'http://127.0.0.1:' + address.port + '/api/eval/conversations'
  const post = (suffix: string, body: object) =>
    fetch(base + suffix, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    })
  try {
    process.env.ENABLE_EVAL = 'false'
    assert.equal((await post('', {})).status, 404)
    process.env.ENABLE_EVAL = 'true'
    assert.equal((await post('', { awb: 'bad' })).status, 400)
    const res = await post('', { awb: 'DEMO', tms_api_key: x.rt.key })
    const j = await res.json()
    assert.deepEqual(Object.keys(j).sort(), ['conversation_id', 'messages'])
    assert.deepEqual(Object.keys(j.messages[0]), ['text'])
    const reply = await (
      await post('/' + j.conversation_id + '/messages', { text: 'Tomorrow evening' })
    ).json()
    assert.deepEqual(Object.keys(reply), ['messages'])
    assert.match(reply.messages[0].text, /2026-12-22/)
  } finally {
    server.close()
  }
})

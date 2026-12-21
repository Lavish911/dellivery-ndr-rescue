import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { migrate } from '../server/db.ts'
import { inbox, sync } from '../server/sync.ts'
import { budget, type Feed, type Report } from '../server/tms.ts'

const connectionString = process.env.TEST_DATABASE_URL
const db = new Pool({ connectionString })
const group = randomUUID()
const options = { skip: !connectionString && 'TEST_DATABASE_URL is required for integration tests' }
before(async () => {
  if (connectionString) await migrate(db)
})
after(async () => {
  if (connectionString) {
    for (const name of ['conversation', 'ndr', 'sync_cursor', 'request_slot', 'pause_until']) {
      await db.query('DELETE FROM ' + name + ' WHERE tenant LIKE $1', [group + '%'])
    }
  }
  await db.end()
})
function row(i: number): Report {
  return {
    ndr_id: 'N' + i,
    awb: 'S' + i,
    brand: 'Fixture shop',
    attempted_at: '2026-12-21T01:00:00Z',
    attempt_no: 2,
    language: 'en',
    reason: 'CUSTOMER_NOT_REACHABLE',
    status: undefined,
  }
}
const feed = {
  async page(status: Feed, n: number) {
    const open = status === 'open'
    return {
      page: n,
      next_page: open && n < 40 ? n + 1 : null,
      total: open ? 2000 : 0,
      data: open ? Array.from({ length: 50 }, (_, i) => row((n - 1) * 50 + i)) : [],
    }
  },
}

test('40 pages, a replay and a second tenant preserve conversation identity', options, async () => {
  const tenant = group + 'one'
  const first = await sync(db, tenant, feed)
  assert.deepEqual(first, { openRead: 2000, openPages: 40, closedRead: 0, closedPages: 1 })
  const data = await inbox(db, tenant)
  assert.equal(data.items.length, 2000)
  assert.equal(new Set(data.items.map((r) => r.awb)).size, 2000)
  await sync(db, tenant, feed)
  assert.deepEqual((await inbox(db, tenant)).items, data.items)
  assert.equal((await inbox(db, group + 'two')).items.length, 0)
})
test(
  'resume at failed page, collapse duplicates, reconcile externally closed events',
  options,
  async () => {
    const tenant = group + 'resume'
    const calls: number[] = []
    await assert.rejects(
      sync(db, tenant, {
        async page(status, n) {
          if (n === 2) throw Error('injected outage')
          return feed.page(status, n)
        },
      }),
      /outage/,
    )
    assert.equal((await inbox(db, tenant)).items.length, 50)
    assert.equal((await inbox(db, tenant)).lastSync, null)
    await sync(db, tenant, {
      async page(status, n) {
        calls.push(n)
        return {
          page: n,
          next_page: null,
          total: 1,
          data: status === 'open' ? [row(50), row(50)] : [row(0)],
        }
      },
    })
    assert.deepEqual(calls, [2, 1])
    const result = await inbox(db, tenant)
    assert(result.lastSync)
    assert.equal(result.items.length, 50)
    assert(!result.items.some((r) => r.awb === 'S0'))
    assert.equal(result.items.filter((r) => r.awb === 'S50').length, 1)
  },
)
test('a concurrent sync cannot race the checkpoint', options, async () => {
  const tenant = group + 'lock'
  const c = await db.connect()
  try {
    await c.query('SELECT pg_advisory_lock(766,hashtext($1))', [tenant])
    await assert.rejects(sync(db, tenant, feed), /already running/)
  } finally {
    c.release(true)
  }
})
test('concurrent request budgets share slots and leave foreground capacity', options, async () => {
  const tenant = group + 'quota'
  const a = budget(db, tenant),
    b = budget(db, tenant)
  await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).take(true)))
  await b.take(false)
  await db.query(
    "UPDATE request_slot SET reserved_at=clock_timestamp()-interval '60.8 seconds' WHERE tenant=$1",
    [tenant],
  )
  const started = Date.now()
  await a.take(true)
  assert(Date.now() - started >= 100)
  const n = await db.query('SELECT count(*)::int AS n FROM request_slot WHERE tenant=$1', [tenant])
  assert.equal(n.rows[0].n, 1)
  await a.pause(200)
  const t = Date.now()
  await b.take(false)
  assert(Date.now() - t >= 100)
})

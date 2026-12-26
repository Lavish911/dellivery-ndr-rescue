import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { config, migrate, transaction } from '../server/db.ts'
import { tms, budget } from '../server/tms.ts'
import { savePage } from '../server/sync.ts'
import { sweep } from '../server/timers.ts'
import { thread } from '../server/conversations.ts'
import { fixture, shipment } from './sandbox-fixtures.ts'

// Run in a dedicated test database with an isolated TMS key.
const url = process.env.TEST_DATABASE_URL
if (
  !url ||
  url === process.env.DATABASE_URL ||
  process.env.REMINDER_MINUTES !== '1' ||
  process.env.HANDOFF_MINUTES !== '2'
)
  throw Error('Use a test DB and 1/2 minute test timers')
process.env.DATABASE_URL = url
delete process.env.DATABASE_URL_UNPOOLED
const rt = { ...config(), locks: config(true).db }
try {
  await migrate(rt.db)
  const awb = await fixture('hi')
  const report = await tms(rt.key, budget(rt.db, rt.tenant)).lookup(awb)
  assert(report)
  const id = await transaction(rt.db, async (c) => {
    await savePage(c, rt.tenant, 'open', [report])
    return (
      await c.query('SELECT id FROM conversation WHERE tenant=$1 AND ndr_id=$2', [
        rt.tenant,
        report.ndr_id,
      ])
    ).rows[0].id
  })
  const count = async (kind: string) =>
    (await thread(rt, id)).events.filter((e) => e.kind === kind).length
  if (process.env.USE_SEEDED_NDR === 'true') await thread(rt, id, true)
  await sweep(rt, false)
  assert.equal(await count('started'), 1)
  assert.equal(await count('reminder'), 0)
  console.log('PASS one sandbox opener before the timer')
  await sleep(61000)
  await Promise.all([sweep(rt, false), sweep(rt, false)])
  assert.equal(await count('reminder'), 1)
  console.log('PASS one reminder after one real minute under competing workers')
  await sleep(61000)
  await sweep(rt, false)
  assert.equal(await count('handoff'), 1)
  assert.equal(await count('reminder'), 1)
  assert.equal((await shipment(awb)).next_attempt, null)
  console.log('PASS desk handoff after two real minutes, no booking')
} finally {
  await Promise.all([rt.db.end(), rt.locks.end()])
}

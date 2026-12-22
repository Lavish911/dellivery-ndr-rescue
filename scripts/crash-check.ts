import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { config } from '../server/db.ts'
import { start, turn, thread } from '../server/conversations.ts'
import { session } from '../server/journal.ts'
import { choices } from '../server/scheduling.ts'
import { fixture, shipment } from './sandbox-fixtures.ts'

// Local test only. No HTTP or environment switch can turn on failure injection in the app.
const rt = { ...config(), locks: config(true).db }
try {
  if (process.argv[2] === 'child') {
    const { rt: target, id } = await session(rt, process.env.TEST_HANDLE!)
    target.request = async (input, init) => {
      const r = await fetch(input, init)
      if (init?.method === 'POST' && r.ok) process.exit(73)
      return r
    }
    await turn(target, id, 'Yes')
    throw Error('Expected process exit at the write boundary')
  } else {
    const awb = await fixture()
    const { conversation_id } = await start(rt, awb, rt.key)
    const { id } = await session(rt, conversation_id)
    const date = choices().at(-1)!
    await turn(rt, id, date + ' afternoon')
    const child = spawnSync(process.execPath, ['scripts/crash-check.ts', 'child'], {
      env: { ...process.env, TEST_HANDLE: conversation_id },
      timeout: 160000,
    })
    assert.equal(child.status, 73, 'Expected a committed POST followed by process exit')
    assert.equal((await thread(rt, id)).phase, 'writing')
    const before = await shipment(awb)
    assert.deepEqual(before.next_attempt, { date, slot: 'afternoon' })
    console.log('PASS sandbox committed, worker exited before saving the response')
    // Only recover this fixture, even when other tenants have pending work.
    const restart = spawnSync(process.execPath, ['server/recover.ts', id], {
      env: process.env,
      timeout: 160000,
    })
    assert.equal(restart.status, 0, 'Worker restart failed')
    assert.equal((await thread(rt, id)).phase, 'scheduled', 'Worker must recover before replay')
    await turn(rt, id, 'Yes, correct')
    const after = await shipment(awb)
    assert.equal(after.timeline.filter((e) => e.event === 'REATTEMPT_SCHEDULED').length, 1)
    const saved = await thread(rt, id)
    const kinds = saved.events.map((e) => e.kind)
    assert.equal(saved.phase, 'scheduled')
    assert(kinds.includes('reconciled') && kinds.includes('duplicate'))
    assert.equal(kinds.filter((e) => e === 'dispatch').length, 1)
    assert.equal(kinds.filter((e) => e === 'retry').length, 0)
    console.log('PASS restart and replay, exactly one TMS booking')
    console.log('Masked audit sequence', kinds.join(' -> '))
  }
} finally {
  await Promise.all([rt.db.end(), rt.locks.end()])
}

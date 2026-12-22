import type { IncomingMessage, ServerResponse } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { runtime } from '../server/routes.ts'
import { sweep } from '../server/timers.ts'
import { sync } from '../server/sync.ts'
import { budget, tms } from '../server/tms.ts'

export default async function tick(req: IncomingMessage, res: ServerResponse) {
  const expected = Buffer.from('Bearer ' + (process.env.FOLLOWUP_SECRET?.trim() ?? ''))
  const received = Buffer.from(req.headers.authorization ?? '')
  res.setHeader('Cache-Control', 'no-store')
  if (
    req.method !== 'POST' ||
    expected.length < 39 ||
    received.length !== expected.length ||
    !timingSafeEqual(received, expected)
  ) {
    res.writeHead(404).end()
    return
  }
  try {
    const rt = runtime()
    const stats = await sweep(rt)
    const feed = await sync(rt.locks, rt.tenant, tms(rt.key, budget(rt.db, rt.tenant)), 8)
    res
      .writeHead(stats.failed ? 503 : 200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ ...stats, feed }))
  } catch {
    res.writeHead(503).end()
  }
}

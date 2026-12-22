import type { IncomingMessage, ServerResponse } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { runtime } from '../server/routes.ts'
import { maintain } from '../server/maintenance.ts'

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
    const stats = await maintain(runtime())
    res
      .writeHead(stats.failed ? 503 : 200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify(stats))
  } catch {
    res.writeHead(503).end()
  }
}

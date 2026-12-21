import type { IncomingMessage, ServerResponse } from 'node:http'
import { config } from './db.ts'
import { inbox } from './sync.ts'

let runtime: ReturnType<typeof config> | undefined
export function runtimeConfig() {
  return (runtime ??= config())
}
export function readEndpoint(kind: 'health' | 'inbox') {
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET')
      res.writeHead(405).end()
      return
    }
    try {
      const { db, tenant } = runtimeConfig()
      if (kind === 'health') {
        await db.query('SELECT 1 FROM sync_cursor LIMIT 1')
        res.end(JSON.stringify({ ok: true }))
      } else {
        res.end(JSON.stringify(await inbox(db, tenant)))
      }
    } catch {
      res.writeHead(503).end(JSON.stringify({ error: 'Desk temporarily unavailable' }))
    }
  }
}

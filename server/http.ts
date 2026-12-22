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
        const {
          rows: [state],
        } = await db.query(
          `SELECT (SELECT max(seq) FROM chat_event e JOIN conversation c ON c.id=e.conversation_id WHERE c.tenant=$1) AS seq,
        (SELECT updated_at FROM sync_cursor WHERE tenant=$1) AS scan,
        (SELECT max(imported_at) FROM ndr WHERE tenant=$1) AS latest`,
          [tenant],
        )
        const revision = [
          state.seq,
          state.scan?.getTime(),
          state.latest?.getTime(),
          Math.floor(Date.now() / 60000),
        ].join('-')
        if (new URL(req.url ?? '/', 'http://localhost').searchParams.get('rev') === revision) {
          res.writeHead(204).end()
        } else res.end(JSON.stringify({ ...(await inbox(db, tenant)), revision }))
      }
    } catch {
      res.writeHead(503).end(JSON.stringify({ error: 'Desk temporarily unavailable' }))
    }
  }
}

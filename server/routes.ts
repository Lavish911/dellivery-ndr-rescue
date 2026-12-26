import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import { config } from './db.ts'
import { runtimeConfig } from './http.ts'
import { session, RequestError, type Runtime } from './journal.ts'
import { start, thread, turn } from './conversations.ts'
import { TmsError } from './tms.ts'
import { command, operate } from './desk.ts'
import { waitUntil } from '@vercel/functions'
import { send } from '@vercel/queue'

let locks: Runtime['locks'] | undefined
export function runtime(): Runtime {
  return {
    ...runtimeConfig(),
    locks: (locks ??= config(true).db),
    wake:
      process.env.VERCEL_ENV === 'production'
        ? (id, delaySeconds, stage) => {
            waitUntil(
              send(
                'ndr-timers',
                { id },
                {
                  delaySeconds,
                  idempotencyKey: stage + '-' + id,
                },
              ).catch(() => console.error('Timer enqueue failed. Scheduled sweep will retry.')),
            )
          }
        : undefined,
  }
}
type Request = IncomingMessage & {
  body?: unknown
  query?: Record<string, unknown>
  params?: Record<string, string>
}
const uuid = z.uuid()
const msg = z.string().trim().min(1).max(2000)
const begin = z
  .object({
    awb: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_-]{1,80}$/),
    tms_api_key: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_.-]{1,512}$/),
  })
  .strict()
const reply = z.object({ text: msg }).strict()
const chat = z
  .object({
    id: uuid,
    text: msg,
    version: z.number().int().nonnegative(),
    draftToken: z.string().length(64).optional(),
  })
  .strict()

async function input(req: Request) {
  if (!req.headers['content-type']?.toLowerCase().startsWith('application/json'))
    throw new RequestError(415, 'JSON required')
  if (Number(req.headers['content-length']) > 16384)
    throw new RequestError(413, 'Request too large')
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body) : req.body
  const chunks: Buffer[] = []
  let size = 0
  for await (const b of req) {
    size += b.length
    if (size > 16384) throw new RequestError(413, 'Request too large')
    chunks.push(b)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export function route(name: 'start' | 'message' | 'chat', factory = runtime) {
  return async (req: Request, res: ServerResponse) => {
    function send(status: number, value: unknown) {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(JSON.stringify(value))
    }
    try {
      if (name !== 'chat' && process.env.ENABLE_EVAL?.trim() !== 'true')
        return send(404, { error: 'Unavailable' })
      const rt = factory()
      const url = new URL(req.url ?? '/', 'http://localhost')
      if (name === 'chat' && req.method === 'GET')
        return send(200, await thread(rt, uuid.parse(url.searchParams.get('id'))))
      if (req.method !== 'POST') return send(405, { error: 'POST required' })
      const body = await input(req)
      if (name === 'start') {
        const { awb, tms_api_key } = begin.parse(body)
        return send(200, await start(rt, awb, tms_api_key))
      }
      if (name === 'message') {
        const { text } = reply.parse(body)
        const handle = uuid.parse(
          req.params?.id ??
            req.query?.id ??
            url.pathname.match(/conversations\/([^/]+)\/messages/)?.[1],
        )
        const scoped = await session(rt, handle)
        return send(200, await turn(scoped.rt, scoped.id, text))
      }
      const operation = command.safeParse(body)
      if (operation.success) {
        await operate(rt, operation.data)
        return send(200, await thread(rt, operation.data.id, false, operation.data.operator))
      }
      const opening = z
        .object({
          id: uuid,
          open: z.boolean(),
          operator: uuid.optional(),
          draftToken: z.string().length(64).optional(),
        })
        .strict()
        .safeParse(body)
      if (opening.success)
        return send(
          200,
          await thread(
            rt,
            opening.data.id,
            opening.data.open,
            opening.data.operator,
            opening.data.draftToken,
          ),
        )
      const { id, text, version, draftToken } = chat.parse(body)
      const response = await turn(rt, id, text, version, draftToken)
      const current = await thread(rt, id)
      // Show private address confirmation only to the submitting chat. Never persist it in a transcript.
      const token = 'draftToken' in response ? response.draftToken : undefined
      const last = current.events.at(-1)
      if (
        last?.kind === 'reply' &&
        current.phase === 'confirming' &&
        current.proposal.kind === 'address' &&
        response.messages[0] &&
        current.version === version + 1
      )
        return send(200, { ...current, draftToken: token, preview: response.messages[0].text })
      return send(200, { ...current, draftToken: token })
    } catch (e) {
      if (e instanceof RequestError) return send(e.status, { error: e.message })
      if (e instanceof z.ZodError || e instanceof SyntaxError)
        return send(400, { error: 'Invalid request' })
      if (e instanceof TmsError && /HTTP 40[13]/.test(e.message))
        return send(401, { error: 'Sandbox authentication failed' })
      return send(503, { error: 'Temporarily unavailable. Please retry.' })
    }
  }
}

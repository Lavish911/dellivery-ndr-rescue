import express from 'express'
import { config, migrate } from './db.ts'
import { readEndpoint, runtimeConfig } from './http.ts'
import { sync } from './sync.ts'
import { budget, tms } from './tms.ts'
import { route, runtime } from './routes.ts'
import { recover } from './worker.ts'
import { sweep } from './timers.ts'

const app = express()
app.disable('x-powered-by')
const { db } = runtimeConfig()
await migrate(db)
app.get('/api/inbox', readEndpoint('inbox'))
app.get('/api/health', readEndpoint('health'))
app.all('/api/eval/conversations', route('start'))
app.all('/api/eval/conversations/:id/messages', route('message'))
app.all('/api/chat', route('chat'))
app.use(express.static('dist'))
async function followUps() {
  try {
    await recover(runtime(), undefined, 3)
    await sweep(runtime())
  } catch {
    console.error('Follow-up cycle postponed')
  } finally {
    setTimeout(followUps, 60000).unref()
  }
}
void followUps()
const port = Number(process.env.PORT || '3000')
app.listen(port, process.env.HOST || '127.0.0.1', () => console.log('Desk listening on port', port))

const seconds = Number(process.env.POLL_SECONDS || 0)
if (seconds > 0) {
  const worker = config(true)
  async function scan() {
    const { key, tenant, db } = worker
    try {
      console.log('Sync complete', await sync(db, tenant, tms(key, budget(db, tenant))))
    } catch {
      console.error('Sync failed. Will resume from the saved page.')
    } finally {
      setTimeout(scan, Math.max(300, seconds) * 1000)
    }
  }
  void scan()
}

import { config } from './db.ts'
import { recover } from './worker.ts'
const rt = { ...config(), locks: config(true).db }
try {
  const stats = await recover(rt, process.argv[2])
  console.log(stats)
  if (stats.failed) process.exitCode = 1
} catch {
  console.error('Recovery unavailable')
  process.exitCode = 1
} finally {
  await Promise.all([rt.db.end(), rt.locks.end()])
}

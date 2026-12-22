import { waitUntil } from '@vercel/functions'
import { runtime } from '../server/routes.ts'
import { maintain } from '../server/maintenance.ts'
import { readEndpoint } from '../server/http.ts'

const read = readEndpoint('inbox')
let nextCheck = 0
export default async function inbox(...args: Parameters<typeof read>) {
  const [req] = args
  if (req.method === 'GET' && process.env.FOLLOWUP_SECRET?.trim() && Date.now() >= nextCheck) {
    nextCheck = Date.now() + 60000
    waitUntil(
      maintain(runtime())
        .then(({ failed }) => {
          if (failed) console.error('Background cycle incomplete')
        })
        .catch(() => console.error('Background cycle postponed')),
    )
  }
  await read(...args)
}

import { writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'

if (existsSync('.env')) throw Error('A .env file exists. Use your existing local configuration.')
const response = await fetch('https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: 'ndr-rescue-dev' }),
  signal: AbortSignal.timeout(25000),
})
if (!response.ok) throw Error('Tenant provisioning returned HTTP ' + response.status)
const data = await response.json()
const key = data.api_key ?? data.key
if (!key || !/^[\w.-]+$/.test(key))
  throw Error('Unexpected tenant response fields ' + Object.keys(data).join(', '))
await writeFile('.env', 'TMS_API_KEY=' + key + '\n', { mode: 0o600, flag: 'wx' })
console.log('Development tenant created. Key saved only to ignored .env.')

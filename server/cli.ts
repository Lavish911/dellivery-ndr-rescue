import { config, migrate, transaction } from './db.ts'
import { budget, tms, TmsError } from './tms.ts'
import { sync, savePage } from './sync.ts'

const { db, tenant, key } = config(true)
const client = tms(key, budget(db, tenant))
try {
  await migrate(db)
  switch (process.argv[2]) {
    case 'migrate':
      console.log('Schema ready')
      break
    case 'sync': {
      const stats = await sync(db, tenant, client)
      const { rows } = await db.query(
        `SELECT count(*) AS reports, count(DISTINCT awb) AS shipments,
        count(DISTINCT id) AS conversations, count(*) FILTER (WHERE status='open') AS open
        FROM ndr LEFT JOIN conversation USING(tenant,ndr_id) WHERE tenant=$1`,
        [tenant],
      )
      console.log({ ...stats, retries: client.retries, ...rows[0] })
      break
    }
    case 'lookup': {
      const awb = process.argv[3]?.trim()
      if (!awb) throw new TmsError('Provide an AWB')
      const report = await client.lookup(awb)
      if (!report) throw new TmsError('No matching open report')
      await transaction(db, (c) => savePage(c, tenant, 'open', [report]))
      const { rows } = await db.query('SELECT id FROM conversation WHERE tenant=$1 AND ndr_id=$2', [
        tenant,
        report.ndr_id,
      ])
      console.log('Open the desk at /#' + rows[0].id)
      break
    }
    default:
      throw new TmsError('Expected migrate, sync or lookup')
  }
} catch (e) {
  console.error(
    e instanceof TmsError ? e.message : 'Operation failed. Check database access and sync status.',
    (e as { code?: string }).code ?? '',
  )
  process.exitCode = 1
} finally {
  await db.end()
}

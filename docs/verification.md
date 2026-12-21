# Day 1 verification · 21 December 2026

## Live sandbox results

| Run | Open pages | Closed pages | Retries | Distinct AWBs | Conversations |
| --- | ---: | ---: | ---: | ---: | ---: |
| Development import | 40 | 1 empty | 7 | 2,000 | 2,000 |
| Same tenant replay | 40 | 1 empty | 1 | 2,000 | 2,000 |
| Hosted demo import, separate key | 40 | 1 empty | 3 | 2,000 | 2,000 |

Each open page held 50 records. The direct AWB query returned the same AWB and NDR ID as the stored report. The item lookup included a status field that the open-page rows omitted. The importer uses the requested feed for page status.

## Reproduction

1. Follow the README setup against a fresh tenant. Run `npm run sync` twice. The retry count can vary. Compare the report, shipment and conversation counts across both passes.
2. Run `npm run check` with a separate test database. The suite checks identity across replays, cross-tenant isolation, interrupted scans, external closures, concurrent imports, shared quotas, 429, 500, invalid credentials, invalid pagination, retry limits, PII removal, AWB selection and reason/language templates.
3. Run `node scripts/browser-check.mjs https://dellivery-ndr-rescue-six.vercel.app`. The script starts a clean Chrome context, checks responsive layouts, searches for a real sandbox AWB, opens its chat and checks that a preview reply disappears on reload. It also prints the discovery note.
4. Open `/api/health` and `/api/inbox`. Both must return HTTP 200. The second response exposes only conversation ID, sandbox AWB, brand, reason, attempt number and time, preferred language and opener for each case.

## Deployment incident

The first hosted build served HTML but failed its health check. The compiled handler retained a relative TypeScript extension and attempted to load `server/http.ts` from the JavaScript bundle. Enabling `rewriteRelativeImportExtensions` in TypeScript resolved the missing module. The public health probe, saved inbox and desktop/mobile flows then passed.

No physical delivery, payment, RTO, message send or TMS mutation was tested. The sample replay and customer outcome metrics belong to later milestones.

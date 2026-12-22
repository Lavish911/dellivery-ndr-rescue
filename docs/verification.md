# Day 2 verification · 22 December 2026

## Reschedule after a lost response

Run `node --env-file=.env scripts/crash-check.ts` with an isolated sandbox tenant and a migrated development database. The script creates a synthetic shipment. A child process exits immediately after the real TMS accepts the booking, before the worker can persist the response. A new process recovers the pending job, then the script replays confirmation.

The live run found **one booking**, one dispatch and no second POST. The recovered date, slot and note matched the TMS shipment history. The app retained this event sequence.

~~~text
started → inbound → proposal → reply → inbound → confirmed → queued →
dispatch → resume → reconciled → verified → reply → inbound → duplicate
~~~

## What the other checks cover

| Check | Evidence |
|---|---|
| `npm run check` | TypeScript and production build passed. All 24 tests passed with a separate PostgreSQL test database. Includes stale proposals, key reuse on a safe retry, lost responses, uncertain results, an unrelated booking for the same date and slot, tenant isolation, redaction and local suppression after a failed TMS opt-out. |
| `scripts/sandbox-check.ts` against the local API | Both evaluation routes worked with a live sandbox. A correction required fresh confirmation. Concurrent confirmations produced one booking. Invalid input, bad credentials and an unknown AWB were rejected. STOP was acknowledged once, set the TMS opt-out and prevented a subsequent booking. |
| `scripts/browser-check.mjs` | Clean browser contexts exercised the desktop and mobile layouts. A proposal survived reload. The revised slot was confirmed and its verification appeared in the timeline. The discovery note printed to two A4 pages. |
| Pilot pack scheduling check | With a fixed clock at `2026-12-21T04:00:00Z` the parser matched date, slot and confirmation for 97 of 97 labeled re-attempt pairs. This checks parsing only. Full conversation accuracy across 300 examples is still unmeasured. |

See the [README](../README.md) for commands. These live checks change synthetic shipments. Run the STOP case last on a fresh key because generated fixtures can share a phone number. The crash and HTTP checks use the real sandbox. Transient errors can change the exact number of retries.

---

# Day 1 verification · 21 December 2026

## Live sandbox results

| Run | Open pages | Closed pages | Retries | Distinct AWBs | Conversations |
| --- | ---: | ---: | ---: | ---: | ---: |
| Development import | 40 | 1 empty | 7 | 2,000 | 2,000 |
| Same tenant replay | 40 | 1 empty | 1 | 2,000 | 2,000 |
| Hosted demo import, separate key | 40 | 1 empty | 3 | 2,000 | 2,000 |

Each open page held 50 records. The direct AWB query returned the same AWB and NDR ID as the stored report. The item lookup included a status field that the open-page rows omitted. The importer uses the requested feed for page status.

## Original Day 1 checks

1. Follow the README setup against a fresh tenant. Run `npm run sync` twice. The retry count can vary. Compare the report, shipment and conversation counts across both passes.
2. Run `npm run check` with a separate test database. The suite checks identity across replays, cross-tenant isolation, interrupted scans, external closures, concurrent imports, shared quotas, 429, 500, invalid credentials, invalid pagination, retry limits, PII removal, AWB selection and reason/language templates.
3. The original browser test checked a temporary preview that disappeared on reload. The Day 2 test now requires a persistent proposal.
4. Both `/api/health` and `/api/inbox` returned HTTP 200. The inbox now also includes conversation phase.

## Deployment incident

The first hosted build served HTML but failed its health check. The compiled handler retained a relative TypeScript extension and attempted to load `server/http.ts` from the JavaScript bundle. Enabling `rewriteRelativeImportExtensions` in TypeScript resolved the missing module. The public health probe, saved inbox and desktop/mobile flows then passed.

The Day 1 checks were read-only. The sample replay and customer outcome metrics belong to later milestones.

# Dellivery NDR Rescue

[Open the delivery inbox](https://dellivery-ndr-rescue-six.vercel.app) · [Pilot discovery](docs/discovery.md) · [Architecture](ARCHITECTURE.md) · [CI](https://github.com/Lavish911/dellivery-ndr-rescue/actions)

**Day 2 · India AI Open · Forward Deployed Engineer, Build**

The desk can search failed cash-on-delivery shipments by air waybill (AWB), inspect a masked timeline and reschedule delivery through a WhatsApp-style chat. This public app uses synthetic sandbox shipments. No login is required. Only enter fictional data.

## Try one reschedule

To see an existing result, [open the recovered booking](https://dellivery-ndr-rescue-six.vercel.app/#2b585ad3-ef60-40be-8574-96ea462cd42c). The activity history shows a restart, a verified TMS write and a repeated confirmation. The seeded inbox has 2,000 reports plus this synthetic test case.

1. [Open the delivery inbox](https://dellivery-ndr-rescue-six.vercel.app). Filter by **Future delivery** and select an open report. On mobile, use the information button to see shipment details.
2. Send **Tomorrow afternoon**, then **Actually evening instead**. If tomorrow is Sunday, use one of the offered dates. Check the revised date and slot.
3. Reload the page. The proposal should still be visible. Select **Confirm slot** only if you want to change the sandbox shipment. Look for **Verified** in the activity history.
4. On a different open case, **STOP** suppresses contact for that customer across the sandbox tenant. There is one immediate receipt. Subsequent turns return no replies.

Public demo changes persist and affect other demo users. The displayed timestamp is the last complete feed scan. Refresh reads the database. The demo key is separate from keys supplied by evaluators.

## Feature status

| Area | Available | Remaining |
|---|---|---|
| M1 | [Discovery](docs/discovery.md), checked at two A4 pages | Validate pilot assumptions with operations |
| M2, M4 | Open/closed import, AWB lookup, per-key limits, confirmation, durable writes and recovery for re-attempt and opt-out, event history | Other TMS outcomes |
| M3 | Five openers, multilingual slot negotiation, date constraints, corrections and confirmation | Address, prepaid, RTO, abuse, reminders and human handoff |
| M5 | Searchable responsive queue, filters, persistent chat and masked activity | Takeover, live updates and metrics |
| M6 | Tenant separation, local opt-out, protected keys, minimized text, no compensation promises | Safety review for later flows and providers |
| Evaluation | Both exact hooks, transport and regression tests, live crash test | Full 300-case harness, cost and brand settings |

## Evaluation interface

Set `ENABLE_EVAL=true` and configure `NDR_DATA_KEY` on the server. Disabled hooks return HTTP 404. The start route loads the caller's AWB directly from the TMS. Pass the returned opaque ID in the second route. Each turn waits for the requested action or an explicit failure or review decision.

| POST path | JSON input | JSON output |
|---|---|---|
| `/api/eval/conversations` | `{"awb":"<awb>","tms_api_key":"<sandbox key>"}` | `{"conversation_id":"<id>","messages":[{"text":"<opener>"}]}` |
| `/api/eval/conversations/{id}/messages` | `{"text":"Tomorrow evening"}` | `{"messages":[{"text":"<reply>"}]}` |

The session expires after 24 hours. Treat the conversation ID as a bearer capability. Keep it and the sandbox key out of screenshots and logs. The app stores a normalized summary of customer input. Its rules and local classifier need no external model account.

## Run locally

Use Node.js 24 or 26, npm, and PostgreSQL 18 with a role that can create tables. Run from the repository root. The [sandbox](https://d2fx6o52qv8n2b.cloudfront.net/) seeds its own shipments. No dataset download is necessary.

~~~sh
npm ci
createdb ndr_rescue
createdb ndr_rescue_test
npm run tenant
~~~

The last command creates one private sandbox tenant and writes only its key into a new ignored `.env`. It refuses to overwrite an existing file. If you already have a key, start from [the environment template](.env.example) instead. Set `DATABASE_URL` and a separate `TEST_DATABASE_URL` in `.env` to match your PostgreSQL credentials. For evaluation, set `ENABLE_EVAL=true` and give `NDR_DATA_KEY` a private random 32-byte key encoded as 64 hexadecimal digits. Keep it stable across restarts. The demo UI works with evaluation disabled. A direct URL is required for the importer. If the main connection is transaction-pooled, supply `DATABASE_URL_UNPOOLED` too.

~~~sh
npm run migrate
npm run sync
npm run build
npm start
~~~

Open [localhost:3000](http://127.0.0.1:3000). The import takes several minutes at 20 background requests per rolling 61 seconds. Re-run `npm run sync` to resume an interrupted scan or replay the feed. With the local Node server, `POLL_SECONDS=300` starts another scan five minutes after the previous one finishes. The default is manual sync.

For an individual lookup, replace `AWB_FROM_YOUR_TENANT` with an AWB from the same sandbox. The command fetches the exact open NDR and prints a local conversation path.

~~~sh
npm run lookup -- AWB_FROM_YOUR_TENANT
~~~

## Check the build

~~~sh
npm run check
node scripts/browser-check.mjs http://127.0.0.1:3000
node --env-file=.env scripts/crash-check.ts
node --env-file=.env scripts/sandbox-check.ts http://127.0.0.1:3000
~~~

The first command uses mocked upstream responses and a dedicated test database. CI supplies PostgreSQL. Database tests skip if `TEST_DATABASE_URL` is absent.

**The last three commands change sandbox shipments.** Use fresh isolated test tenants. Sandbox-created fixtures can share a contact, so a STOP test affects later fixtures in that tenant. Run STOP last. The browser check requires Chrome, a running app and a seeded queue. Set `CHROME_PATH` if needed. The crash check terminates its own child process on a committed response and restarts the worker. The HTTP check needs the two eval settings above. See [verification notes](docs/verification.md).

## Deployment and recovery

The Vite frontend and Node handlers run on Vercel. Neon hosts PostgreSQL. Configure `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `TMS_API_KEY`, `NDR_DATA_KEY` and `ENABLE_EVAL` server-side. Migrate the database and sync the correct tenant before deploying. Never prefix secrets with `VITE_`. Confirm [health](https://dellivery-ndr-rescue-six.vercel.app/api/health) and use the exact hooks above with a separate key.

Vercel handles a write during its incoming request. The Node process resumes pending operations on startup. A repeated turn can resume an interrupted operation. Run `npm run recover` with the matching database and secrets to sweep pending jobs on a serverless deployment. Review uncertain results against the courier timeline before intervention. A resident polling or recovery process is not enabled on Vercel.

## AI usage log

| Date | Assistance | Verification |
|---|---|---|
| 21 Dec 2026 | OpenAI Codex reviewed the pilot pack and helped implement ingestion, discovery, UI, tests and deployment. | Sandbox imports, replay counts, browser and HTTP checks. |
| 21–22 Dec 2026 | Codex implemented conversation state, local intent classification, guarded TMS actions, evaluation handlers, timeline and tests. | Synthetic and real sandbox runs, concurrent turns, opt-out, crash after commit, and browser tests. |

The local Naive Bayes classifier chooses whether an ambiguous message merits a scheduling question. It has no authority to confirm, create a booking or call the TMS. No customer text is sent to a third-party model.

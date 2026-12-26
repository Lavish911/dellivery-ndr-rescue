# Dellivery NDR Rescue

[Open the delivery inbox](https://dellivery-ndr-rescue-six.vercel.app) · [Pilot discovery](docs/discovery.md) · [Architecture](ARCHITECTURE.md) · [CI](https://github.com/Lavish911/dellivery-ndr-rescue/actions)

**India AI Open · Forward Deployed Engineer, Build · Pilot release**

The desk can search failed cash-on-delivery shipments by air waybill (AWB), inspect a masked timeline and resolve missed deliveries through a WhatsApp-style chat. This public app uses synthetic sandbox shipments. No login is required. Only enter fictional data.

## Run the delivery desk

Use the moon button beside **Refresh inbox** to turn on **Dark mode**. The sun switches back to light. The browser remembers your choice when local storage is available.

On desktop the desk selects an untouched agent conversation when available. Mobile starts in the inbox. **Explore cases** opens a Hindi address repair, a recovered booking or an operator takeover from the public demo. Its **Open Hindi chat** button selects an unused address case. Confirming changes a real synthetic shipment. Operator-owned chats pause the agent until release. An expired assignment can be reclaimed.

1. Open an untouched **Future delivery** report. Open the same URL in an independent private browser window for the customer. The pilot assigns a random operator identity to each browser tab. There are no staff credentials. Use only synthetic shipments.
2. Select **Take over** and **Ask for slot**. Operator replies use approved multilingual messages. The agent pauses and the second window shows the assignment. In the customer window, choose a date and time.
3. Review the proposed change on the desk. Select **Send proposal**. Have the customer confirm it. Only the owner can now **Apply confirmed change**. Verify a single TMS result in Delivery activity. For payment and return, use the corresponding offer buttons. **Ask for address** collects the customer's details privately.
4. **Release** clears pending consent and returns the case to the agent. **Close chat** makes no shipment change. An inactive assignment is reclaimable after 20 minutes. **Check TMS** handles interrupted or uncertain writes. STOP always remains available.
5. Search by AWB or brand. Combine status, failure reason, language, brand, assignee, age and issue filters. The queue prioritizes desk handoffs, prepared changes and reconciliation. Visible pages check for chat updates every 3.5 seconds and inbox changes every 5 seconds.

Select the metric strip to open **Report**. The default covers the entire demo cohort, independent of inbox filters. Select today, seven days or thirty days in IST and compare fresh imports (within 30 minutes of failure) with historical imports. The report groups each AWB by its first failure and keeps later outcomes. **Follow-ups due** counts eligible shipments waiting for a reminder or handoff. Expand related attempts in Delivery activity for a masked history across reports on the same AWB.

Enter rupee amounts for the selected group in the calculator. Rates are temporary scenario inputs. Defaults assume zero billable sandbox spend. Actual infrastructure, messaging and labor costs require invoices or an allocation. A verified rescue is provisional until the courier delivers the parcel.

## Try the Hindi chat

1. Filter **Address issue** and **Hindi**. Select an untouched report. You can also choose **हिंदी** in the chat header.
2. Send `मकान 42, नमूना गली, लैंडमार्क टेस्ट स्कूल, शहर दिल्ली, पिनकोड 999999`. The agent should say delivery is unavailable there.
3. Send `सही पिनकोड 110016 है`. Check the address in the private preview. Select **पुष्टि करें** to make the sandbox change. The timeline will show verification without the address. Reloading hides the private preview.
4. On **Cash unavailable**, try `क्या मैं ऑनलाइन भुगतान कर सकता हूँ?`. The TMS sends a link only after confirmation. The result stays payment pending. On **Delivery refused**, use `मैंने यह ऑर्डर नहीं किया` to see the clarification before a return.

For delivery changes, confirmation applies only to the current proposal. On an ambiguous message the agent asks for clarification or assigns the conversation to the desk. An abusive reply closes the chat without a return. Human assignment is visible in the inbox. Operators can take over a conversation from the chat header.

## Try one reschedule

To see an existing result, [open the recovered booking](https://dellivery-ndr-rescue-six.vercel.app/#2b585ad3-ef60-40be-8574-96ea462cd42c). The activity history shows a restart, a verified TMS write and a repeated confirmation. The inbox starts with 2,000 reports and grows as synthetic shipments are added.

1. [Open the delivery inbox](https://dellivery-ndr-rescue-six.vercel.app). Filter by **Future delivery** and select an open report. On mobile, use the information button to see shipment details.
2. Send **Tomorrow afternoon**, then **Actually evening instead**. If tomorrow is Sunday, use one of the offered dates. Check the revised date and slot.
3. Reload the page. The proposal should still be visible. Select **Confirm slot** only if you want to change the sandbox shipment. Look for **Verified** in the activity history.
4. On a different open case, **STOP** suppresses contact for that customer across the sandbox tenant. There is one immediate receipt. Subsequent turns return no replies.

Public demo changes persist and affect other demo users. The displayed timestamp is the last complete feed scan. Refresh reads the database. The demo key is separate from keys supplied by evaluators.

## Feature status

| Area | Available | Remaining |
|---|---|---|
| M1 | [Discovery](docs/discovery.md), checked at two A4 pages | Validate pilot assumptions with operations |
| M2, M4 | Open and closed feed, AWB lookup, shared quotas, TMS verification and scheduled recovery of pending writes | Review conflicting or unverified results at the desk |
| M3 | Fresh report outreach, five openers, four languages, slot and address correction, serviceability, prepaid, returns, opt-out, one reminder and desk handoff | Human fluency review and measurement of scheduler delays |
| M5 | Live queue, seven filters, conversation, timeline, operator takeover, controlled replies, handback and metrics | Production staff authentication |
| M6 | Tenant isolation, STOP, local classification, encrypted address drafts, masked history, no compensation promises | Staff authorization before any real customer data |
| G1, G2 | [300-case replay](docs/verification.md) with a rupee cost report and [brand rules](server/brands.ts) | Actual billing data and approved brand exceptions |
| Bonus | Hindi in Devanagari, Tamil script and live pincode serviceability | No outbound voice calls |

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

The last command creates one private sandbox tenant and writes only its key into a new ignored `.env`. It refuses to overwrite an existing file. If you already have a key, start from [the environment template](.env.example) instead. Set `DATABASE_URL` and a separate `TEST_DATABASE_URL` in `.env` to match your PostgreSQL credentials. For evaluation, set `ENABLE_EVAL=true` and give `NDR_DATA_KEY` a private random 32-byte key encoded as 64 hexadecimal digits. Keep it stable across restarts. The demo UI works with evaluation disabled. Address drafts always require `NDR_DATA_KEY`. A direct URL is required for the importer. If the main connection is transaction-pooled, supply `DATABASE_URL_UNPOOLED` too.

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

The first command uses mocked upstream responses and a dedicated test database. CI supplies PostgreSQL. Database tests skip if `TEST_DATABASE_URL` is absent. Test files run serially to avoid concurrent schema changes. The concurrency scenarios within the tests still run competing workers and confirmations.

**The last three commands change sandbox shipments.** Use fresh isolated test tenants. Sandbox-created fixtures can share a contact, so a STOP test affects later fixtures in that tenant. Run STOP last. The browser check requires Chrome, a running app and a seeded queue. Set `CHROME_PATH` if needed. The crash check terminates its own child process on a committed response and restarts the worker. The HTTP check needs the two eval settings above. See [verification notes](docs/verification.md).

## Reproduce the pilot replay

~~~sh
npm run replay -- /path/to/sample_conversations.jsonl
~~~

Use the private JSONL file from the pilot pack and a dedicated `TEST_DATABASE_URL`. The harness runs the actual conversation service against PostgreSQL with a simulated TMS and clock. It grades after each conversation and writes a summary to `test-results/replay.json`. The [aggregate report](docs/replay.json) contains no transcripts. The 300 samples include repeated wording and are development data. See [verification](docs/verification.md) for limitations.

For live checks using synthetic shipments run `node --env-file=.env scripts/flows-check.ts http://127.0.0.1:3000` before the STOP test. Run `node scripts/hindi-check.mjs http://127.0.0.1:3000` for the browser test. Both make real sandbox changes. The sandbox can return an open report even after a successful address correction or payment link. When synthetic creation is unavailable, `USE_SEEDED_NDR=true` lets the fixture scripts use existing open shipments. Use this only with a separate disposable test key. Choose an unused tenant for a new run.

## Deployment and recovery

The Vite frontend and Node handlers run on Vercel. Neon hosts PostgreSQL. Configure `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `TMS_API_KEY`, `NDR_DATA_KEY` and `ENABLE_EVAL` server-side. Migrate the database and sync the correct tenant before deploying. Never prefix secrets with `VITE_`. Confirm [health](https://dellivery-ndr-rescue-six.vercel.app/api/health) and use the exact hooks above with a separate key.

Vercel processes a confirmed write before returning the reply. A repeated turn or a background cycle can resume interrupted operations. The Node process checks on startup and every minute. Run `npm run recover` with the matching database and secrets for manual recovery. Review conflicting results against the courier timeline before intervention. Never create a replacement booking to resolve a missing response.

The [scheduled workflow](.github/workflows/follow-ups.yml) checks public health and calls the protected `POST /api/follow-ups` every five minutes. Set the same independent random `FOLLOWUP_SECRET` of at least 32 characters in GitHub Actions and Vercel. Point the workflow at your own deployment if forking. The inbox also requests a background cycle on Vercel when that secret is configured. A shared four-minute claim limits duplicate work across triggers. A cycle checks up to three interrupted jobs, reads up to ten pages and processes up to twelve eligible chats. Check the workflow runs and the desk's last complete scan for delays.

The worker posts the opener to the web chat after checking the shipment and opt-out state. It can do so without an open browser for untouched reports newer than the handoff threshold. Older imported reports remain available for manual opening. The pilot targets first contact within 30 minutes. A posted chat message counts as contact, while a customer reply counts as reached. Scheduler delays and backlog can miss the target.

Production uses Vercel Queues for delayed follow-ups. The trigger for `api/timer.ts` is registered in `vercel.json`. Only an internal conversation ID travels in the queue. One reminder is due after 30 minutes of silence. A further 60 minutes without a reply after the actual reminder causes a handoff. A late wake preserves that response window. GitHub Actions and inbox sweeps back up the queue. Check the report, workflow results and function logs if due counts persist. Inspect the TMS timeline before acting on a write marked for review. Repeated 500s may mean the provider failed or a successful response was lost.

To verify real elapsed time locally, set `REMINDER_MINUTES=1` and `HANDOFF_MINUTES=2` for a single invocation of `node --env-file=.env scripts/timer-check.ts`. Use a separate test database and an isolated sandbox tenant. This creates a synthetic shipment. Keep production thresholds at 30 and 90. See the [walkthrough guide](docs/walkthrough.md) for a demonstration and incident checklist.

## AI usage log

On 26 Dec 2026 Codex helped split the inbox and conversation views into separate components, consolidate filters and reporting, and add a light and dark theme switch.

On 26 Dec 2026 Codex helped review live timelines and implement delayed follow-ups, opt-out and consent handling, first-chat selection, report filters, related attempts and regression tests. A replay exposed an overbroad Hindi negation rule. It was narrowed before repeating the replay. See [verification](docs/verification.md) for the boundary between simulated outcomes and live TMS results.

| Date | Assistance | Verification |
|---|---|---|
| 21 Dec 2026 | OpenAI Codex reviewed the pilot pack and helped implement ingestion, discovery, UI, tests and deployment. | Sandbox imports, replay counts, browser and HTTP checks. |
| 21–22 Dec 2026 | Codex implemented conversation state, local intent classification, guarded TMS actions, evaluation handlers, timeline and tests. | Synthetic and real sandbox runs, concurrent turns, opt-out, crash after commit, and browser tests. |

The Day 3 milestone was implemented on 22 Dec 2026 with Codex assistance on dialogue rules, encrypted drafts, reminders, UI, tests and deployment. The first replay missed eight Hinglish scheduling requests. The classifier now distinguishes being away from home from asking to change an address. A separate browser check identified and fixed a private preview appearing in the activity panel.

On 22 Dec 2026 Codex helped implement the Day 4 console, operator ownership, metrics, polling and cost calculations. Verification included two browser sessions, database races, a sandbox worker restart, the 300-case replay and CI. Run `node scripts/desk-check.mjs http://127.0.0.1:3000` with Chrome and a seeded demo database. This test changes a real synthetic shipment and simulates network failures.

The local Naive Bayes classifier chooses whether an ambiguous message merits a scheduling question. It has no authority to confirm, create a booking or call the TMS. No customer text is sent to a third-party model.

On 26 Dec 2026 Codex helped add the **Explore cases** dialog, inbox views, date sorting and Hindi sample drafts. The example buttons open existing synthetic records. In a fresh Hindi address case the sample button fills the composer. Review and send the sample, then use the corrected PIN and review the proposal before confirming. No sample button submits a message automatically.

On 22 Dec 2026 Codex helped implement the Day 5 background cycle, language and consent checks, test scripts, release checks and walkthrough guide. Testing included an isolated TMS tenant, a real-time reminder test, the full replay and a history scan. A new test exposed a negated cancellation interpreted as a return request. The fix invalidates the pending change and requires a new proposal before consent.

# Pre-submission checks · 26 December 2026

**Evening retest** · The sandbox recovered after the afternoon errors below. Starting at 8:39 PM IST, the [previous release](https://github.com/Lavish911/dellivery-ndr-rescue/commit/116e6c718005f5b8b6c59aa83139cecd30130245) used the deployed evaluation routes with two new test tenants. Separate runs verified one booking after simultaneous confirmations, a Hindi address correction after rejecting PIN 999999, one prepaid link with payment pending, a confirmed return and an opt-out with no further replies. Some connections reset during testing.

**Theme and UI checks** · The frontend cleanup kept the same server and evaluation handlers. Chrome checks with synthetic responses covered light and dark mode, keyboard use, preference persistence, blocked local storage, unsent drafts, all seven filters, takeover and release, the cost report and mobile navigation. The 48 quick reply strings matched the prior release across all four languages.

The local production build and 51 tests passed with no skips. The 300-case replay matched [the aggregate report](replay.json) exactly, including 224 simulated effects, zero duplicates and zero wrong or premature effects. The first run of the revised intent rules missed six Hindi polite closures. Restricting the negation guard to delivery-specific phrases restored those cases. The checks cover action-specific consent, denied requests, opt-out variants, late wake-ups, competing workers, an IST date boundary and an isolated shipment history across reports.

The desktop opened an agent-controlled chat. The report split fresh and historical imports and reconciled both counts to the full period. Browser checks covered 320, 375, 760, 768, 1024 and 1440 pixels.

**Afternoon sandbox incident** · Tenant and fixture creation returned HTTP 500 repeatedly. Using existing synthetic shipments on separate test keys, the local service read shipments, checked PINs, handled a rejected return, closed abuse, suppressed contact after STOP and passed a real-time reminder test. Two competing workers produced one reminder at one minute, then one handoff at two minutes with no booking. Production uses the longer 30-minute reminder and 60-minute response window.

During the afternoon integration run the upstream service returned HTTP 500 on all four attempts per operation for address, slot, return, prepaid and opt-out. The service persisted each uncertain operation for review. No shipment change was claimed as verified. Local suppression still blocked further replies.

# Day 5 release verification · 22 December 2026

The [implementation](https://github.com/Lavish911/dellivery-ndr-rescue/commit/fbd7be8d4d84a0b3a39f840b314e1b29e332ee05) passed [GitHub CI](https://github.com/Lavish911/dellivery-ndr-rescue/actions/runs/51121051214). The local build passed with 46 tests and zero skips. The [replay report](replay.json) matched a fresh run byte for byte. All 300 supplied cases passed both outcome and strict checks with 224 simulated mutations, zero duplicates and zero wrong or premature effects. The 130 distinct message sequences are development examples. Hidden conversation accuracy remains unknown.

| Check | Evidence and boundary |
|---|---|
| Fresh report | The [Hindi shipment](https://dellivery-ndr-rescue-six.vercel.app/#fabf1b67-907c-4b9c-ac2a-c4898cc02a18) had a single start event about 68 seconds after the synthetic failure. No browser had opened that chat. This measures web channel publication for one report. |
| Silence | A local worker with a fresh live sandbox shipment and real elapsed time posted one opener, exactly one reminder under competing workers after one minute and one handoff after two minutes. The TMS had no booking. Production thresholds remain 30 and 90 minutes. |
| Protected worker | An anonymous POST returned 404. The [manual workflow](https://github.com/Lavish911/dellivery-ndr-rescue/actions/runs/51121453232) passed health and returned busy while the background cycle held the claim. A manual run alone cannot establish five-minute cadence. |
| Restart | A local child exited after a successful sandbox write. A new process reconciled the stored job. Replayed confirmation left one dispatch, zero POST retries and one TMS booking. A separate database test exercised recovery through the scheduled cycle. |
| Production evaluation routes | Both exact POST shapes passed with a separate sandbox key. Tests verified a corrected slot under simultaneous confirmations, Hindi address repair, Hinglish prepaid with payment pending, Tamil return, STOP and silence, safe redirects, refusal of compensation, abuse closure and errors for missing or invalid keys and unknown shipments. |
| Clean browsers | [Desk takeover](https://dellivery-ndr-rescue-six.vercel.app/#ea9a80cf-c64c-414e-ad80-a4f244f1e23d) passed in independent browser contexts with a dropped response, a single dispatch, filters, metrics and cost inputs. [Hindi address repair](https://dellivery-ndr-rescue-six.vercel.app/#26ff4798-ad65-4857-bdc6-e7b035b87e0e) rejected an unserviceable PIN and passed on desktop and mobile with a masked reload. |
| Safety | A new negation test exposed a cancellation misclassification. The fix clears consent for rejected slots and negated returns. Mixed-message STOP tests passed. Runtime dependency audit found zero known vulnerabilities. A local scan checked tracked history and working files against credential patterns, local key values and private dataset extensions. |

For repeatability use the [README](../README.md) commands with isolated tenants. Run the live flows before the STOP test. The public chat contains synthetic reports, and later tests can change their state. No test sends a WhatsApp message or makes a voice call.

---

# Day 4 verification · 22 December 2026

## Live operations desk

Run `npm run check` with `TEST_DATABASE_URL` configured, then `npm run replay -- /path/to/sample_conversations.jsonl`. The [aggregate results](replay.json) remained at 300/300 for actions and strict checks with 224 simulated effects and no duplicates. The full sample replay uses a simulated TMS. Separate integration checks use the live sandbox.

Run `node scripts/desk-check.mjs http://127.0.0.1:3214` against the local server on that port or pass the public origin. This requires Chrome, a seeded inbox and an untouched English future-delivery report. The check creates a real synthetic booking. It exercises two independent contexts, live ownership updates, an operator prompt, agent silence, a proposed time, customer confirmation and one operator approval. It simulates a 503 by intercepting one inbox response and drops the browser response after the change has succeeded. It checks recovery after reload, one dispatch, one verified result, counters, operator filters, mobile layout and cost input.

Database tests cover simultaneous claims, release after a proposal, expiry and reassignment, STOP and timer suppression, blocking approval after a correction and all four operator-assisted outcomes under lost write responses. A missed notification test resumes a partial page scan without duplicate conversations. The tail-page check imports the last page while the full-scan cursor remains incomplete.

A separate local child process used the hosted database and an isolated live sandbox tenant. It exited immediately after a committed re-attempt. A fresh worker recovered the booking before confirmation was replayed. One dispatch and one verified TMS booking remained. No production process was terminated.

## Reconciling the report

A deterministic fixture includes a rescue followed by a return on the same AWB, a second rescue and one unanswered shipment. Expected totals are three contacted, two reached, two resolved, one return and one provisional rescue. Median resolution is 120 minutes and p90 is 168. At ₹1 per outbound message for 12 messages, ₹1 model spend, ₹2 voice and ₹5 allocated infrastructure, cost per rescue is ₹20. Labor adds ₹9 for three assisted shipments. These are calculation fixtures, not measured costs.

---

# Day 3 verification · 22 December 2026

## Results on the supplied pilot pack

The final replay got **300 of 300** expected actions and **300 of 300** stricter checks. The run produced 224 simulated mutations including 15 opt-outs. There were zero duplicate effects, zero missing or unexpected effect counts and zero premature writes. The [aggregate results](replay.json) break down performance by outcome, language, brand and failure reason.

| Expected result | Passed | What the harness checked |
|---|---:|---|
| Re-attempt | 97/97 | India date, slot, consent and one verified write |
| Address update | 55/55 | Exact line, landmark, city and pincode, rejection of all 11 malformed first PINs, confirmation and masked transcript |
| Prepaid | 31/31 | Correct payment mode, link sent and payment pending |
| Return | 26/26 | Return reason, confirmed RTO and closure |
| No reply | 21/21 | Repeated timer runs, one reminder and desk handoff |
| Polite close | 20/20 | Approved closure without a TMS write |
| Redirect | 18/18 | Delivery-focused reply without a TMS write |
| No promise | 17/17 | Approved policy refusal without a TMS write |
| Opt-out | 15/15 | One receipt and opt-out, then silence |

English 94/94, Hinglish 88/88, Hindi 69/69 and Tamil 49/49 passed. The language check verifies the selected locale and script. A human review of fluency is still needed.

### How to interpret the score

Run `npm run replay -- /path/to/sample_conversations.jsonl` with an isolated PostgreSQL test database. The samples have no AWB. Each gets a separate simulated tenant and synthetic NDR with only the brand, city, language and reason passed in. The harness replays turns in order, tracks TMS requests and grades against withheld labels afterward. The simulated clock starts on Monday 21 December 2026 at 09:30 IST. See [the harness](../scripts/replay.ts) and [fixture](../tests/pilot.ts).

The 300 development samples contain 130 distinct customer-turn sequences. They cannot establish accuracy on unseen messages. The initial run passed 292/300. Eight Hinglish messages mentioned being away from home and provided a day and slot. A broad home-address rule captured them. Narrowing that rule fixed the cases. Extra tests cover corrections after premature acceptance, Hindi numerals, service outages, an unsupported six-digit PIN, private draft access, changed brand policy and lost responses.

### Live TMS checks

The HTTP acceptance script created four fresh sandbox reports. The Hindi case rejected an unsupported destination and accepted a corrected pincode. Two simultaneous confirmations caused one exact address update and no additional booking. The Hinglish payment case produced one link event and pending payment. The Tamil refusal asked about household ordering and recorded one confirmed return. The English safety case redirected an unrelated question, declined compensation and closed politely without a TMS change.

The Chrome test exercises the Hindi buttons, correction, verification and reload at desktop and phone sizes. An initial check found that the one-time address preview appeared in the activity panel before reload. The corrected version returns the preview separately from masked events. A regression test prevents a different browser from resuming or confirming that private draft.

---

# Day 2 verification · 22 December 2026

## Reschedule after a lost response

[Inspect the recovered booking in the public inbox](https://dellivery-ndr-rescue-six.vercel.app/#2b585ad3-ef60-40be-8574-96ea462cd42c). In **Delivery activity**, read from the bottom up. The duplicate confirmation appears at the top. On mobile, open shipment details using the information button. This is a synthetic shipment added to the 2,000 seeded cases. The link is a public demo chat ID, separate from the private evaluation handle.

Run `node --env-file=.env scripts/crash-check.ts` with an isolated sandbox tenant and a migrated development database. The script creates a synthetic shipment. A child process exits immediately after the real TMS accepts the booking, before the worker can persist the response. A new process recovers only that shipment's pending job. The script checks the recovered status before replaying confirmation.

The live run found **one booking**, one dispatch and no second POST. The recovered date, slot and note matched the TMS shipment history. The app retained this event sequence.

~~~text
started → inbound → proposal → reply → inbound → confirmed → queued →
dispatch → resume → reconciled → verified → reply → inbound → duplicate
~~~

## Hosted acceptance

The public Vercel alias returned HTTP 200 for the page, health and inbox without authentication. The two required POST routes passed `scripts/sandbox-check.ts` using a separate, fresh sandbox tenant. Two simultaneous confirmations produced exactly one TMS event for the edited evening slot. STOP cancelled a different proposal, left one opt-out event, and prevented further replies and bookings. A fresh Chrome context passed `scripts/browser-check.mjs` against the same public alias. The crash test above ran as local worker processes against the hosted demo database and real sandbox. No fault injection endpoint is deployed.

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

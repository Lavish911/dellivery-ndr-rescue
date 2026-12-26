# Architecture

## A confirmed delivery change

~~~mermaid
flowchart TD
  T[TMS sandbox] -->|Pages or AWB| I[Importer]
  I --> D[(PostgreSQL)]
  U[React inbox and chat] --> C[Chat API]
  E[Evaluation hooks] --> A[Conversation service]
  C --> A
  A -->|Validate and confirm| J[Write job and event journal]
  J --> D
  A -->|Run pending job| W[Write worker]
  R[Recovery command] --> W
  S[Scheduled workflow or inbox fallback] --> B[Claim background cycle]
  B --> W
  B --> I
  B --> F[Check eligibility and post opening or reminder]
  D -->|After opener or reminder commit| Q[Delayed conversation ID]
  Q -->|Queue callback| F
  F --> D
  W <-->|Check, write, reconcile| T
  W -->|Attempts and result| D
  D -->|Queue and timeline| U
~~~

Local Express and Vercel use the same TypeScript handlers. The browser can access the synthetic demo tenant. The two evaluation routes accept an independent sandbox key at startup and use an expiring conversation handle on subsequent turns. Both channels call the same decision logic and wait for any requested write before replying.

## Stored data

| Table | Identity | Contents |
|---|---|---|
| `ndr` | Tenant and NDR ID | AWB, brand, failure, attempt, time, language, status, import time and a contact tag |
| `conversation` | UUID with unique tenant and NDR ID | Opening, locale, owner, phase, typed proposal and version |
| `chat_event` | Sequence number per database | Chat ID, trace ID, time, actor, event type and safe detail |
| `write_job` | UUID with unique chat, proposal version and action | Immutable request payload, attempt count and pending, verified, blocked or review status |
| `suppression` | Tenant and contact tag | Time of opt-out |
| `eval_session` | UUID handle, one per chat | Encrypted sandbox key and 24-hour expiry |
| `sync_cursor` | Tenant or prefixed maintenance key | Feed checkpoint or separate cycle claim and last successful completion |
| `request_slot`, `pause_until` | Tenant and reservation time, tenant | Shared quota and cooldown |

A new NDR on an existing AWB can have its own conversation. The public inbox exposes synthetic AWBs for desk search. Evaluation handles are separate from the inbox IDs. The application derives a tenant fingerprint from each key and a keyed tag from the contact number. When a contact is missing, suppression falls back to the AWB. Names, addresses, phone numbers, item descriptions and courier remarks are excluded from the stored NDR. The journal keeps normalized inbound summaries and approved replies. Raw messages and upstream error bodies stay out of application logs.

Evaluation keys are encrypted with AES-256-GCM using a random nonce and tenant and chat IDs as authenticated data. The server rejects expired handles and clears expired rows when opening a session. Keep `NDR_DATA_KEY` stable across deployments. The public pilot is for synthetic data only. A real operations desk needs staff authentication, authorization and a retention policy.

## Intake and request budget

The importer takes an unpooled PostgreSQL session lock per tenant. It resumes at the saved page and follows up to 50 rows per page through the open and closed feeds. A transaction saves the sanitized rows, one conversation per report and the next cursor. A fresh scan starts at page one to pick up moved rows or external closures.

Reads, retries and writes reserve slots in short transactions under a tenant lock. Each rolling 61-second window allows 30 calls, at most 20 for import traffic. All workers observe the same cooldown after a 429. The importer retries transient failures with exponential backoff and jitter, capped at five attempts. It rejects permanent errors, malformed pages and pagination loops.

## Consent and recovery

1. Acquire session locks for the tenant's contact and AWB in that order. A dedicated unpooled connection holds them across the turn. Database transactions end before network calls.
2. STOP takes precedence. Persist suppression, invalidate proposals for that contact, queue the TMS opt-out and give one acknowledgement. Suppression remains active even if the TMS is unavailable.
3. Parse a date and time window under India time. Missing details prompt a question. The local Naive Bayes model can ask for scheduling details. Application code alone validates the proposal and decides if a confirmation is explicit. An edit replaces the version and requires confirmation again. The browser submits its displayed version.
4. Commit the confirmation, a durable job and its event together. The job UUID is the `Idempotency-Key`. The payload includes a short job reference in the shipment note. A unique constraint prevents a second job for the same version and action.
5. Read the current shipment before each dispatch. Check local consent, ownership, version and eligibility again. Record the attempt before making the POST. Verify the returned AWB, status, date and slot before reporting success.
6. After a timeout, ambiguous response or restart, read the shipment again. Recovery requires the matching date, slot and job reference on the TMS timeline. For opt-outs, check the TMS flag. A retry uses the original key and payload. Conflicts, permanent errors and exhausted retries pause the case for review. The journal distinguishes dispatch, retry, recovery and verification.

## Operating trade-offs

- PostgreSQL provides durable work and cross-instance locks without an extra queue service. Long TMS delays can occupy a dedicated connection. Monitor pool pressure and the oldest pending job as volume grows.
- Vercel runs the worker inline. A repeated turn or scheduled cycle can resume a pending job. The Node server also recovers at startup and once a minute. `npm run recover` sweeps up to 50 pending conversations with usable credentials. Use `npm run recover -- <internal-conversation-uuid>` to limit recovery to one chat. Jobs in review require an evidence check and remain excluded from automatic dispatch.
- The preloaded demo reads one reduced queue for client-side filtering. Move pagination and filters to the server for a larger rollout. The Day 4 desk uses polling with an inbox revision to skip unchanged data.

## Day 3 decisions and evidence

The agent checks STOP before commerce, handles abuse and compensation requests locally, then distinguishes scheduling, address, payment and return requests. The classifier can ask a question. Only an explicit acceptance of a current, valid proposal reaches the durable worker. A new edit invalidates the previous version. The customer can explicitly switch to Hindi, Hinglish, English or Tamil. Versioned brand settings govern tone, language and actions at proposal and execution time. The example restricted brand demonstrates the fallback to desk assignment. The pilot brands inherit all four actions.

| Confirmed change | Evidence after a lost response |
|---|---|
| Delivery slot | Scheduled status, date, slot and job reference in the TMS timeline |
| Address | Matching line, landmark, city and pincode plus an address update event |
| Prepaid | Payment mode pending or prepaid plus a payment link event. The agent never constructs or stores a payment URL. |
| Return | RTO status and a return event with the saved reason and reference |
| STOP | TMS opt-out flag. Local suppression persists independently. |

The address and payment endpoints can leave the NDR open. The conversation's verified phase prevents a second action on a repeated confirmation. Payment and address evidence can establish the desired state without proving which actor caused it. An uncertain outcome goes to review. The app never adds an automatic reschedule to these changes.

### Address handling

A local parser collects house number, street, landmark, city and pincode. It can propose the existing shipment city when the customer leaves it out. The customer can correct that city before confirmation. A six-digit PIN must pass a live serviceability check before the proposal and again at dispatch. Failed service lookups and unsupported destinations have different replies.

A fresh AES-GCM nonce protects each address draft with the chat ID as authenticated context. The worker stores its encrypted snapshot in the job. Decryption happens for the customer preview, dispatch and outcome verification. The transcript contains a masked confirmation. Browser draft tokens are derived from the private ciphertext, returned only to the sender and held in memory. A reload requires a fresh draft. The evaluator uses its existing separate bearer handle. A production rollout needs a retention deadline for encrypted job snapshots.

### Reminders and assignment

A chat stores first contact, first reply and reminder times. The importer prepares the opening. On a fresh, untouched failure the sweep posts it to the web channel and records a start event without waiting for a browser. Older historical imports can still be opened manually. First contact records channel publication, which cannot establish that someone read it. Each automated send acquires the contact and shipment locks, checks current TMS status, then locks the conversation and rechecks phase, ownership, reply and suppression. No external WhatsApp messages are sent.

The GitHub workflow has no checkout or repository permissions. It checks health and requests a protected cycle. An inbox read can also start the same work through Vercel waitUntil. A conditional PostgreSQL upsert grants one four-minute claim across instances, longer than the 180-second function limit. Crashed invocations leave an expiring claim. The worker prioritizes pending opt-outs, resumes up to three pending jobs, polls the feed and checks due chats. Failed feed requests leave the checkpoint intact. An expired evaluation key prevents further automated work for its tenant until a session is renewed.

An opener commit schedules one delayed Vercel Queue message with an internal chat ID. A worker waking after 30 minutes of silence records one reminder and schedules a second wake. The response window runs from the actual reminder for HANDOFF_MINUTES minus REMINDER_MINUTES (60 minutes by default). A late wake cannot skip the reminder. A direct request for a human or repeated ambiguity can still trigger immediate takeover. Assignment sets the owner to `desk` and silences the agent except for STOP.

Publishing happens after commit. A crash or unavailable queue can leave a timer without a message. The scheduled and inbox-triggered sweeps recover due work from PostgreSQL, up to 12 chats per cycle. Queue callbacks, sweep retries and overlapping workers share the same locks and eligibility checks. Expired evaluator handles cannot authorize a follow-up. Monitor the due count on the report. A delayed feed scan can still miss the pilot's first-contact target.

## Live desk and ownership

The browser requests the selected chat every 3.5 seconds and checks the queue every five seconds while visible. A revision combines the latest event sequence, scan checkpoint, new imports and current minute. Unchanged polls return 204. The protected scheduled route checks the first and last open pages and advances the cursor by up to eight pages per run. It commits the cursor after every page so missing webhooks, retries and restarts converge on the next complete scan. GitHub scheduling latency and the TMS quota affect freshness.

A random per-tab capability is hashed before storage. The UI exposes a short label. This prevents casual cross-tab conflicts in the public synthetic pilot. A real deployment requires authenticated operators, tenant-scoped roles and revocation. A takeover uses the same contact and shipment locks as customer turns, plus a versioned transaction. It clears any previous proposal and pauses agent messages and timers. A competing operator gets a conflict. An assignment expires after 20 minutes without an operator message. Reclaiming discards previous approval.

The desk uses approved prompts and masked proposals. In assisted mode, a customer message can create a draft without sending a bot reply. Only an operator can send the proposal. Customer acceptance changes the phase to consented. The assigned operator can then apply the change. The durable job records the authorizing owner. The worker rechecks ownership and eligibility on dispatch. Release, closure and a new takeover are blocked during dispatch or review. Review checks use the TMS evidence without creating a new job. STOP overrides assignments and suppressed recipients stay silent.

## Report definitions

Each conversation keeps an independent proposal and version. The activity panel also queries other NDRs by tenant and AWB. These read-only sections include attempt metadata and masked journal entries. They never contribute to the active proposal or unlock an address preview.

The report starts with all imports. Optional filters group by first failure date in IST (today, seven or thirty calendar days including today) and whether that first report arrived within 30 minutes. The selected cohort includes later attempts on the same AWB. Its distinct shipments form the denominator for rescue and timely contact percentages.

The database joins the tenant's NDRs to chat events and write jobs. The report groups by AWB. First contact uses the time the opener was posted and falls back to the earliest contact event for legacy chats. An inbound turn counts as reached. Historical imports arrived more than 30 minutes after the failed attempt. Timely contact and rescue percentages use the full imported cohort, including historical reports. Handoffs, abuse and suppression are separate counts. Resolution time runs from the first failed attempt to the latest verified operational write. Median and p90 use linear interpolation. An opt-out alone never counts as resolved. A later verified return supersedes a rescue.

Platform cost is total model, voice and allocated infrastructure spend plus outbound messages times the channel rate. All conversations count toward spend. Labor uses a separate cost per assisted shipment. Divide by distinct provisional rescues. A zero denominator displays N/A. The ₹10 threshold is a pilot target. The report cannot infer completed deliveries or real RTO rates from the NDR-only feed.

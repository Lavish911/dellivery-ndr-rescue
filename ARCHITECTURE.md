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
| `sync_cursor` | Tenant | Feed, next page and last successful full scan |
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
- Vercel runs the worker inline. A repeated turn can resume a pending job. The Node server also recovers at startup. `npm run recover` sweeps up to 50 pending conversations with usable credentials. Use `npm run recover -- <internal-conversation-uuid>` to limit recovery to one chat. Vercel has no resident sweeper or poller. Run a persistent worker before promising continuous outreach or autonomous recovery.
- The preloaded demo reads one reduced queue for client-side filtering. Move pagination and filters to the server for a larger rollout. The current chat handles scheduling and STOP. Other outcomes, reminders and staff takeover are subsequent milestones.

# Architecture

## Day 1 data flow

~~~mermaid
flowchart LR
  A[TMS sandbox] -->|NDR pages or exact AWB| B[TypeScript reader]
  B -->|Validated fields| C[Import transaction]
  C --> D[(PostgreSQL)]
  D -->|Open reports and prepared messages| E[Read API]
  E --> F[React delivery inbox]
  F --> G[Browser-only chat preview]
  B <-->|Reserve request slot| D
~~~

The CLI and optional Node polling loop use the same importer. Vercel serves the UI and read handlers from a dedicated demo tenant. Local Express exposes the same handlers. The browser receives neither the TMS key nor any direct TMS access.

### Data model

| Table | Identity | Purpose |
| --- | --- | --- |
| `ndr` | Tenant and NDR ID | Shipment AWB, brand, reason, attempt number and time, language, status, import time. AWB is indexed for lookup. |
| `conversation` | UUID, unique tenant and NDR ID | One opening message per report. It references the NDR, so later attempts on a shipment can remain separate. |
| `sync_cursor` | Tenant | Next open or closed page and most recent completed scan. |
| `request_slot` | Tenant and reservation time, indexed | Shared rolling budget for background and foreground calls, including retries. |
| `pause_until` | Tenant | Shared cooldown when the TMS returns 429. |

The server derives a tenant fingerprint from the key. The schema discards names, phones, addresses, courier remarks and item details before persistence. Demo AWBs remain visible for desk search. The application does not log request bodies or raw upstream errors. The browser holds preview replies in memory only.

### Failure handling

1. Acquire a tenant-specific PostgreSQL session lock on a dedicated connection. A concurrent scan fails fast. Use the unpooled connection for session locks.
2. Start at the saved page. Reserve quota in a short transaction under a separate transaction lock. A conservative 61-second window permits 30 requests per key, at most 20 of them background requests. Sleep outside the quota transaction.
3. Read up to 50 reports. Honor `Retry-After` and retry timeouts, 5xx and lost responses up to four times with exponential backoff and jitter. Reject permanent errors, invalid responses and pagination loops.
4. Commit the sanitized batch, conversation inserts and next cursor together. A uniqueness constraint prevents duplicate conversations. Move to the closed feed after the last open page. Mark the scan complete only when both feeds finish.
5. A subsequent scan starts from page one. This catches page shifts and closed reports. A closed report disappears from the open queue. A stale link never silently opens another shipment.

### Trade-offs

- **Polling** handles missed notifications without depending on webhook reliability. It trades freshness for predictable requests. A paused scan keeps the previous imported rows available.
- **PostgreSQL** coordinates the importer without an extra queue service. For the 2,000-row pilot, one reduced response supports instant local filtering. Move the filters and pagination server-side before broad rollout.
- **Explicit preview state** keeps experimental replies out of the transport system. A production desk will need authentication, tenant access checks and restricted message retention before real customer records can be used.
- **Separate hosted read and import paths** let the demo stay available on serverless hosting. The deployed demo is preloaded. Enable a persistent poller before claiming continuous 30-minute outreach.

## Next boundary

Day 2 will route the chat and the two evaluator endpoints through a shared orchestrator. It will serialize turns, version proposals, verify explicit consent and persist each write with one stable idempotency key. On an uncertain result, inspect the shipment timeline before retrying the same action. Model calls and outbound contact remain disabled until privacy and opt-out checks are in place.

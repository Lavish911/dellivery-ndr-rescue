# Dellivery NDR Rescue

[Open the delivery inbox](https://dellivery-ndr-rescue-six.vercel.app) · [Pilot discovery](docs/discovery.md) · [Architecture](ARCHITECTURE.md) · [CI](https://github.com/Lavish911/dellivery-ndr-rescue/actions)

**Day 1 · India AI Open · Forward Deployed Engineer, Build**

A desk operator can search a failed cash-on-delivery shipment by air waybill (AWB), review why the attempt failed and preview the first customer message. The inbox reads a dedicated sandbox tenant through PostgreSQL. It uses synthetic shipments only.

## Try the demo

1. Open the [live app](https://dellivery-ndr-rescue-six.vercel.app) in a private window. No login is required for this read-only sandbox.
2. Select a report. Compare the AWB, failure reason, language and attempted time with the shipment panel. On mobile, use the information button.
3. Copy the AWB into search, or filter by language and reason. The fragment in the address bar links to one conversation.
4. Type a **fictional** reply. The preview clears on reload or when you switch shipments. It never reaches the server, a courier or a customer.

The timestamp is the last completed TMS scan. Refresh reloads the saved inbox. A missing language preference prompts the customer to choose a language.

## Feature status

| Area | Available now | Upcoming |
| --- | --- | --- |
| M1 | Two-page discovery note and pilot targets | Confirm open policy questions with ops |
| M2, M4 | Paginated open and closed feeds, AWB lookup, retries, rate limiting, resumable import, stable conversation IDs | Confirmed mutations, idempotency keys, lost-response reconciliation and full event history |
| M3, M6 | Reason-specific openers, English, Hindi, Tamil, Hinglish, minimized data and local-only preview | Multi-turn agent, confirmation, durable STOP, reminder, model redaction and handoff |
| M5 | Responsive queue, search, filters, pagination, chat and shipment details | Takeover, live updates, role controls and outcome metrics |
| Evaluation | Transport, storage and browser checks | Both exact evaluator hooks, 300-case replay, cost reporting and brand policies |

The browser shows prepared messages. A preview is never counted as customer contact or a rescue. No real customer data should be used with this public demo.

## Run locally

Use Node.js 24 or 26, npm, and PostgreSQL 18 with a role that can create tables. Run from the repository root. The [sandbox](https://d2fx6o52qv8n2b.cloudfront.net/) seeds its own shipments. No dataset download is necessary.

~~~sh
npm ci
createdb ndr_rescue
createdb ndr_rescue_test
npm run tenant
~~~

The last command creates one private sandbox tenant and writes only its key into a new ignored `.env`. It refuses to overwrite an existing file. If you already have a key, start from [the environment template](.env.example) instead. Set `DATABASE_URL` and a separate `TEST_DATABASE_URL` in `.env` to match your PostgreSQL credentials. A direct URL is required for the importer. If the main connection is transaction-pooled, supply `DATABASE_URL_UNPOOLED` too.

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
node scripts/browser-check.mjs
~~~

The browser check needs the running app, a full seeded tenant and local Chrome. Set `CHROME_PATH` if Chrome is installed elsewhere. Pass a deployed base URL as the script's first argument to test that release. Screenshots and an A4 proof of the discovery note are written to ignored `test-results/`. The script checks the two-page limit.

Without `TEST_DATABASE_URL`, four database tests skip. CI runs all ten checks using a temporary PostgreSQL service, with simulated upstream responses and no live credentials. See [verification notes](docs/verification.md).

## Deployment

The public Vite app and two GET handlers run on Vercel. Neon stores the imported projection. Set `DATABASE_URL` and `TMS_API_KEY` as server-side variables in the target project. Run migrations and a sync against that same database and tenant from a trusted shell using a direct connection. Deploy the repository root using the Vite preset. Check [health](https://dellivery-ndr-rescue-six.vercel.app/api/health) and [the inbox](https://dellivery-ndr-rescue-six.vercel.app) without authentication.

The production preview reads the last successful import. A long-running poller is available in the Node process. The Vercel preview does not run a resident worker. Never share a sandbox key across independent rate-limit databases or prefix a secret with `VITE_`.

## AI usage log

| Date | Assistance | Verification |
| --- | --- | --- |
| 21 Dec 2026 | OpenAI Codex reviewed the supplied brief and pilot data, drafted discovery and design notes, wrote the ingestion, UI and tests, and configured deployment. | Automated tests, actual sandbox scans, database counts, public HTTP checks and browser checks. The first deployment exposed an import-path error that was fixed and retested. |

The Day 1 runtime uses deterministic templates and makes no external model calls.

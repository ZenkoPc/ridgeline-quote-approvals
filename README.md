# Ridgeline Quote Approvals

A backend service that takes AI-drafted quotes, applies contract pricing and stock checks, and routes each quote to the right people for approval. A person signs off on every quote. Nothing writes to SAP, the stock API or the reporting database.

## Repository

https://github.com/ZenkoPc/ridgeline-quote-approvals

## How to Run

Requires Node.js 22+ and, for the mock stock API only, Python 3.9+.

```bash
npm install
cp .env.example .env            # optional: STOCK_API_URL and PORT, the defaults match

# 1. Start the mock stock API (read-only; 10% of requests fail with 503 by default)
python data/mock_stock_api.py

# 2. Process the 10 sample drafts.
#    Writes outputs/routing_results.json, storage/quotes.json and storage/audit_log.json
npm run process

# 3. Start the review API on http://localhost:3000/v1
npm start

# 4. Run the tests (no servers needed)
npm test
```

On Windows PowerShell, use `Copy-Item .env.example .env` and `curl.exe` instead of `curl`.

Processing skips drafts that are already stored, so running it again never resets an approval. To start over, delete `storage/` and run `npm run process` again.

**Calling the API.** Every request names its user in the `x-user-id` header, using any id from `data/reporting_db/approvers.csv`.

| Method | Path | What it does |
|---|---|---|
| GET | `/v1/quotes?status=` | List quotes, with who each one is waiting on |
| GET | `/v1/quotes/:id` | One quote with its draft, pricing and routing |
| GET | `/v1/quotes/:id/audit-log` | The quote's audit trail |
| POST | `/v1/quotes/:id/approvals` | Approve or reject: `{"decision": "approve" or "reject", "reason": "..."}` |
| PATCH | `/v1/quotes/:id` | Edit a quote (stub: returns 501) |

```bash
curl -H "x-user-id: S01" http://localhost:3000/v1/quotes

curl -X POST http://localhost:3000/v1/quotes/DQ-24101/approvals \
  -H "x-user-id: S01" -H "Content-Type: application/json" \
  -d '{"decision": "approve", "reason": "prices and stock confirmed"}'
```

## Approach

**Flow.** `npm run process` takes each draft in order through pricing, a duplicate check, the stock check, specialist assignment and routing. It saves each draft as a quote, audits every step and writes `outputs/routing_results.json`. People then use the API to list quotes and approve or reject them.

**Pricing** (`services/pricing.ts`). Prices come from the read-only reporting DB export:
- The customer's contract price is used when it's valid today; otherwise the list price.
- An expired contract falls back to the list price and is flagged for the specialist.
- The draft's proposed discount is applied on top of the line price.
- Effective discount = 1 − net total / total at list price.
- Totals are calculated at full precision and rounded to 2 decimals at the end.
- A part missing from the reporting DB, or discontinued, is flagged and left out of the totals.

**Stock** (`services/stock.ts`). One read-only batch call per draft. A part that isn't found, is out of stock in every warehouse, or has a reading older than 24 hours is flagged for the specialist.

**Routing** (`services/routing.ts`). A quote specialist always signs off first. Then:

| Effective discount and net total | Approver after the specialist |
|---|---|
| 15% or less and under $25,000 | None: specialist only |
| Over 15% up to 25%, or $25,000 or more | Regional manager for the customer's region |
| Over 25% | VP of Sales |

- If the required approver is out of office, the backup chain from `approvers.csv` is followed. Today that sends Central quotes from U02 to U04.
- Every quote is assigned to a specific specialist: the in-office specialist with the fewest open quotes, which spreads the work evenly. No quote is ever left without a named person. For specialist-only quotes, `approver_id` is that specialist.
- Lines with extraction confidence below 0.85, and stock or pricing problems, become `specialist_review_flags`. Flags tell the specialist what to check; they never block or change the routing.

**Where the approval rules live.** `config/approval-rules.json` holds the 7 thresholds: specialist-only cap (15%), VP threshold (25%), manager net total ($25,000), minimum extraction confidence (0.85), stale stock (24 hours), stale reporting export (36 hours) and duplicate window (24 hours). The service reads the file when it runs, so changing a threshold needs no code change. Approvers, regions, backups and out-of-office dates come from `approvers.csv`.

**Clock.** The business clock is fixed at Monday, October 12, 2026, 09:30 Central, as the challenge requires (`services/clock.ts`).

**Code layout.** `routes/v1/` handles HTTP only, `middleware/` holds the login stub, `services/` holds all logic, and `types/` holds the data types. The remaining folders are `config/`, `scripts/` and `tests/`.

**What's stubbed**

| Stubbed | Here | In production |
|---|---|---|
| Login | `x-user-id` header checked against `approvers.csv` | Single sign-on through Ridgeline's identity provider (OIDC), with roles from its groups |
| Storage | JSON files in `storage/` for quotes and the audit log; in-memory cache for stock readings | Postgres (with an append-only audit table) and Redis |
| Editing a quote | `PATCH` returns 501 | Apply the edit, reprice, re-check stock, re-route with the current rules, send the quote back to the specialist, and audit the before and after of each edited field |
| Double approvals across servers | One server process; each decision is a single synchronous step | A database transaction with a version check on the quote |

**The decision that matters most.** Routing uses the effective discount against list price, not the discount the draft proposes. Contract prices are already discounted, so the proposed discount understates what the customer actually gets. DQ-24103 proposes 22% but its effective discount is 26.22%, so it goes to the VP. DQ-24107 proposes 12%, its effective discount is 15.38%, and it goes to a regional manager. Routing on the proposed number would have sent both to a lower level than the policy requires.

## Reliability

- **Stock API retries.** Each call has a 2-second timeout and up to 3 retries, waiting 250, 500 and then 1,000 ms; 4xx responses aren't retried. When the retries run out, the quote is flagged "stock unavailable after retries" and still routed: never blocked, never guessed. Readings are cached in memory for 5 minutes, so parts shared between drafts aren't fetched twice.
- **Stale or unavailable data.**
  - A stock reading older than 24 hours flags its line. DQ-24104 and DQ-24109 have a 49.5-hour-old reading for part RL107944.
  - A reporting export older than 36 hours flags the whole quote so the specialist confirms the prices. Today's export is 31.5 hours old, so it isn't flagged.
  - Parts not found in the stock API, parts out of stock everywhere and expired contract prices are flagged too.
- **Duplicates.** A draft with the same `rfq_id` and the same lines (part, quantity and unit) as one received in the previous 24 hours is marked `duplicate` with `duplicate_of` set. It gets no stock call and no approval request; DQ-24110 is a duplicate of DQ-24102. Drafts already stored are skipped on later runs, so processing again never creates a second request or resets a decision.
- **Roles.** Only the person a quote is waiting on can decide: the assigned specialist first, then the routed approver with any backup applied.
  - Missing or unknown user: 401.
  - Routed approver acting before the specialist: 409.
  - Anyone else: 403. That includes the VP on a regional manager's quote and an out-of-office manager.
  - A quote that's already decided, or a duplicate: 409, so nothing can be approved twice.
  - Every decision needs a reason.
- **Audit.** Every processing step and every decision is added to `storage/audit_log.json` with who, what, when, why, and the state before and after. Entries are never changed or removed.
- **Tests.** `npm test` runs 30 tests. They cover pricing, stock retries and flags, each approval tier, the backup approver, specialist assignment, duplicates, storage and audit, and one API test for each login and permission scenario.

## Production

```mermaid
flowchart LR
  EXT["Extraction service<br/>(RFQ to draft quote)"] -->|drafts| API

  subgraph SVC["Quote Approvals service (containers)"]
    API["REST API /v1"]
    PIPE["Pricing, stock check,<br/>routing"]
    API --> PIPE
  end

  subgraph RL["Ridgeline systems (read-only)"]
    SAP[("SAP<br/>never written to")]
    RDB[("Reporting DB")]
    STOCK["Stock API<br/>(hourly)"]
    SAP -->|nightly export| RDB
  end

  PIPE -->|read-only SQL| RDB
  PIPE -->|GET, timeout and retries| STOCK
  PIPE --> PG[("Postgres<br/>quotes, approvals,<br/>audit log, rules")]
  API --> PG
  PIPE --> CACHE[("Redis<br/>stock cache")]

  USERS["Specialists, managers, VP"] -->|SSO login| UI["Review UI and<br/>Teams/email alerts"]
  UI --> API
  API -->|approved quotes| SEND["Existing quote email / CRM"]
  API -.->|metrics and logs| MON["Monitoring:<br/>draft-to-approval time,<br/>queue age, stock errors"]
  PIPE -.-> MON
```

**Deployment and connection to Ridgeline's systems**
- Runs as containers (two or more, behind a load balancer) inside Ridgeline's network, close to the reporting database.
- Reads the reporting DB with a read-only database user and calls the stock API with GET only. The service has no SAP credentials at all.
- Writes only to its own Postgres: quotes, approvals, the audit log and the approval rules.
- Drafts arrive from the extraction team through an intake endpoint or a queue, with an idempotency key, instead of a file.
- Approved quotes go out through Ridgeline's existing quote email or CRM channel. Order entry in SAP stays as it is today.

**What to monitor**
- Time from draft to approval, at the median and 90th percentile, per tier and per approver. This is the number the project exists to cut: manager approvals take 4 to 6 hours today.
- The oldest pending quote for each person, with an alert and escalation to the backup when a quote waits too long.
- Stock API error and retry rates, and the share of quotes flagged "stock unavailable".
- The age of the reporting export, with an alert before it reaches 36 hours.
- Quote volume per tier, rejection rate, duplicates caught, and 401 and 403 counts.

**Changing approval rules without a code release**
- The thresholds already live in `config/approval-rules.json` and are read when the service runs.
- In production they'd move to a versioned rules table in Postgres. Sales operations would edit it through an admin endpoint that only that role can use.
- Each change records who, when and why, takes effect from a set date, and each quote stores the rules version it was routed with.
- Approvers, regions, backups and out-of-office dates already come from the reporting DB, so staffing changes need no release either.

**With two more weeks**
- Postgres with transactions and version checks, plus the drafts intake endpoint for the extraction team.
- Single sign-on and role checks through Ridgeline's identity provider.
- Notifications to the assigned person (Teams or email), with escalation when a quote waits too long.
- Quote editing with repricing and re-routing.
- A small review screen for specialists and managers.
- Load tests against the stock API, and a dashboard for draft-to-approval time.

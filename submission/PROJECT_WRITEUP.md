# WarmRoute — Winter Relief Coordination and Delivery Platform

**Repository:** https://github.com/manikanta-tamminana/warmRoute  ·  **Demo video:** _(add the YouTube link after upload)_

## One-line pitch
WarmRoute turns donated winter supplies into inventory, allocates scarce stock to shelters by an explainable urgency score, and lets volunteers claim deliveries — with a database-level guarantee that exactly one volunteer wins each delivery.

## Problem
Winter relief runs on scattered messages and spreadsheets. Blankets, coats, food, water, heaters and hygiene kits arrive from different donors; shelters have different needs and different levels of urgency; coordinators must decide who gets limited stock; and volunteers need to know which deliveries are still free. When several volunteers answer the same call at once, two people can turn up for one delivery while another goes unserved. We describe the problem from first principles; we do not claim any measured real-world impact.

## Solution
WarmRoute connects four roles around one workflow:

**Donation → Inventory → Shelter request → Urgency-based allocation → Delivery task → Volunteer claim → In transit → Delivered → Dashboard**

- **Donors** are recorded by the coordinator (donation creation is coordinator-only, so nobody can invent stock).
- **Shelters** are registered with capacity and current occupancy.
- **Coordinators** register donations and requests, run allocation, and watch a data-driven dashboard.
- **Volunteers** register, receive a personal secret token, claim open deliveries and move them through the lifecycle.

## Core features
1. **Donation management** – donors and multi-item donations across six fixed categories (food, drinking water, clothing, blankets & bedding, heating supplies, hygiene & sanitation); strict validation.
2. **Inventory tracking** – per category: donated, available and allocated quantities; stock can never go negative.
3. **Shelter management** – create/update shelters, capacity and occupancy (occupants ≤ capacity); contact details are visible only to the coordinator.
4. **Shelter requests** – category, quantity, severity (LOW–CRITICAL); explicit status lifecycle; cancel while untouched.
5. **Urgency-aware allocation** – integer score `floor((30·severity + 25·shortfall + 25·occupancy + 20·waiting)/100)` with a per-factor breakdown stored on every allocation; deterministic ordering; greedy partial fulfilment; dry-run preview; run history. *The formula is an engineering default we chose during the build, not an externally mandated rule.*
6. **Delivery creation** – each successful allocation creates a delivery task in the same transaction that decrements inventory.
7. **Concurrency-safe claiming** – see below.
8. **Delivery lifecycle** – OPEN → CLAIMED → IN_TRANSIT → DELIVERED, with timestamps, release, and a coordinator "unassign" recovery for stuck deliveries; illegal transitions are rejected.
9. **Audit history** – immutable audit events for every committed state change, sharing a correlation id per operation.
10. **Dashboard** – donated/available/allocated/delivered units, pending requests, deliveries by status, most urgent requests with "why this score", volunteer activity and recent audit activity — all computed from stored data.

## Technical architecture
- **Frontend:** React, Vite, TypeScript, Tailwind CSS. Shared Zod schemas validate forms and API requests.
- **Backend:** Node.js + TypeScript. One router (29 routes) is exposed both as a plain local server and as **five grouped AWS Lambda handlers** (read, intake, allocation, tasks, admin) behind an **API Gateway HTTP API** definition.
- **Database:** Amazon DynamoDB single-table design (two global secondary indexes), AWS SDK for JavaScript v3. Every multi-item write is a `TransactWriteItems`.
- **AWS development integration:** AWS **SAM** template (`infra/template.yaml`), `sam validate --lint`, `cfn-lint`, `sam build`, and `sam local start-api` running the Lambda handlers in Docker against **DynamoDB Local**.
- **Security:** coordinator secret header; per-volunteer 256-bit tokens, stored only as SHA-256 hashes, shown once, revocable; strict input validation; no secrets in responses or logs.

## Engineering highlight: concurrency-safe claiming
**The race.** Two volunteers press "Claim" on the same delivery within milliseconds. With ordinary logic — read the task, see it is OPEN, then write "claimed by me" — both reads can see OPEN and both writes succeed; the second silently overwrites the first.

**The fix.** The claim is one DynamoDB `TransactWriteItems` with three parts (`backend/src/domain/tasks.ts`):
1. a **ConditionCheck** that the volunteer's stored token hash still equals the one presented (so a revoked token cannot win, atomically);
2. an **Update** on the task guarded by the condition **`status = OPEN`**, setting status CLAIMED, `claimedBy`, `claimedAt` and the index keys;
3. a **Put** of the audit event.

DynamoDB evaluates the condition atomically, so exactly one concurrent transaction commits. Losers get a cancelled transaction; the handler re-reads the task and answers **`409 TASK_ALREADY_CLAIMED`**. A repeat claim by the *winner* is detected on the re-read and returns **200** with the current task — no write, no new audit event, and it can never move an IN_TRANSIT or DELIVERED task backwards. Real transaction conflicts are retried at most 3 times, then `503`.

**Evidence (what was actually run):**
- DynamoDB Local: 2-, 10- and 25-way simultaneous claims → exactly one 200, the rest 409, no 5xx, one `TASK_CLAIMED` audit event; the winner re-claiming five times concurrently stays 200 with no new events.
- Real Chrome: three browser windows click "Claim" at once → one success message, two "already claimed" messages.
- **SAM local:** a 25-way race through the Lambda handlers in Docker containers returned `{200: 1, 409: 24}` with exactly one audit event.
These establish correctness of the conditions on DynamoDB Local and in Lambda containers; they do not prove behaviour under real AWS transaction contention.

## AWS integration (what is real and what is not)
- **Executed locally:** AWS SAM CLI (validate, lint, build, `sam local start-api` with Lambda containers) and DynamoDB Local; the demo runs the UI against the SAM-local API.
- **Configured, not deployed:** the SAM template defines an HTTP API, five Lambda functions with per-function least-privilege IAM (no Scan/Delete, no wildcards), the DynamoDB table with two GSIs, SSM-held coordinator secret and CloudWatch log groups. **Nothing has been deployed to AWS; no cloud resources exist.** Real IAM enforcement, API Gateway behaviour, SSM reads and cloud transaction contention are untested.
- **Why SAM matters here:** the same handlers and the same table definition that run locally are the ones the template would deploy, so the local Lambda run exercises the real handler code path.

## Testing and verification
- **96** unit/integration/concurrency/security tests (DynamoDB Local), including fast-check property tests of the scoring formula against an independent reference, random allocation scenarios checking inventory invariants, a template-vs-router drift test and Lambda-adapter tests.
- **31** real-Chrome end-to-end tests (all pages, full workflow, three-browser claim race, token lifecycle, validation, script-injection text, loading/empty/error states, accessibility heuristics, phone/tablet layouts, and a regression test for the Shelters "Supply needs" panel).
- **25-way claim race through SAM-local Lambda containers** (above).
- Type checking, linting, frontend build, `cfn-lint`, `sam validate`, `sam build`: clean.
- `npm audit --omit=dev`: 0 vulnerabilities (zod 4, react-router 7). Six advisories remain in development-only tooling (Vite/Vitest/esbuild).
Full results and the defects found/fixed are in `docs/test-report.md`.

## Technology stack
- **Frontend:** React, Vite, TypeScript, Tailwind CSS, React Router, Zod
- **Backend:** Node.js, TypeScript, AWS Lambda-style handlers, API Gateway HTTP API definition, Zod
- **Database:** Amazon DynamoDB (single table, GSIs), DynamoDB Local, AWS SDK for JavaScript v3
- **AWS tooling:** AWS SAM CLI, `sam local`, cfn-lint, Docker; SSM Parameter Store and CloudWatch Logs in the template
- **Testing:** Vitest, fast-check, Playwright-core (Chrome)

## Limitations and future work
Not deployed to AWS; real-cloud IAM/API Gateway/SSM/transaction-contention behaviour unverified; no long-duration load test; browser tests ran in Chrome only; no real-device, screen-reader or formal contrast audit; six development-dependency advisories remain; greedy allocation can favour high-scoring requests (documented trade-off); a single shared coordinator secret; dashboard aggregates are bounded; cancelling an already-allocated request is not supported.

## AI tool disclosure
WarmRoute's code, tests and documentation were written with **Claude Code (Anthropic)** acting as an AI coding assistant under the developer's direction. _(Developer: confirm whether any other AI tools were used and add them here.)_ Open-source libraries (React, Vite, Tailwind, Zod, AWS SDK, Vitest, Playwright and others) are used under their licences.

## Closing
Relief only works when people trust the numbers: that stock is really there, that the most urgent shelter is served first, and that the volunteer who says "I've got it" is the only one who does. WarmRoute makes that coordination reliable and transparent — every decision is explained, every change is audited, and a contested claim has exactly one winner.

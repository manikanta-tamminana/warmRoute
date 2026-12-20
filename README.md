# WarmRoute — Winter Relief Coordination and Delivery Platform
Winter Hacks 2026 project. Connects donors, shelters, coordinators and volunteers.

**Status:** locally functional; 96 unit/integration/concurrency/security tests and 30 real-browser end-to-end tests pass against DynamoDB Local (see [docs/test-report.md](docs/test-report.md)); **not deployed to AWS**; real-AWS behaviour is untested. See [docs/PROJECT_STATE.md](docs/PROJECT_STATE.md) for what is implemented, tested and deferred.

## Problem and solution
Relief is fragmented: stock is double-promised and deliveries are duplicated or missed. WarmRoute records donations as inventory, lets coordinators register shelters and requests, allocates scarce stock by an explainable integer urgency score (partial fulfilment allowed, never oversold), generates delivery tasks, and lets volunteers claim them — exactly one volunteer wins a contested claim (DynamoDB conditional transaction).

## Features
Coordinator: donations/inventory by category (total/available/allocated), request cancel, unassign stuck deliveries, volunteer-activity dashboard; (six fixed categories), shelters with capacity/occupancy, requests with severity, urgency breakdown, allocation preview/run/history, volunteer token revoke/replace, dashboard, audit trail. Volunteers: claim, in-transit, deliver, release, history. Public: inventory, shelters (no contacts), requests, delivery tracking.

## Urgency formula (engineering default, not owner-approved — DEC-024)
`score = floor((30·severity + 25·shortfall + 25·occupancy + 20·waiting)/100)`; severity LOW/MEDIUM/HIGH/CRITICAL = 25/50/75/100; shortfall, occupancy and waiting (capped 48 h) are integer percentages. Greedy allocation can starve low scorers (documented trade-off).

## Architecture
React SPA → HTTP API → one router → 5 grouped Lambda handlers → DynamoDB single table. See [docs/architecture.md](docs/architecture.md), [data-model](docs/data-model.md), [api-contract](docs/api-contract.md) (§10 lists implemented differences), [decisions](docs/decisions.md).

## Repository
`shared/` Zod schemas · `backend/` API, domain, local server, seed · `frontend/` React app · `infra/` SAM template + local scripts · `tests/` Vitest suites · `docs/`.

## Quick start
```bash
npm install && cp .env.example .env     # set COORDINATOR_KEY
npm run db:up && npm run reset          # DynamoDB Local + SEED DATA (fictional)
npm run dev:backend                     # :3000
npm run dev:frontend                    # :5173
npm test                                # unit + integration + concurrency + security (DynamoDB Local required)
npm run test:e2e                        # starts the stack, runs the Chrome browser suite, stops it
```
Details: [setup](docs/setup-guide.md), [troubleshooting](docs/troubleshooting.md), [security](docs/security.md). Demo: [docs/demo-script.md](docs/demo-script.md).

## AWS integration (accurate)
SAM template defines HTTP API, five Lambda functions (least-privilege IAM per function), DynamoDB table, SSM-held coordinator secret and log groups. Validated (`sam validate --lint`, `cfn-lint`), built (`sam build`) and served locally (`sam local start-api` with Docker Lambda containers + DynamoDB Local). No cloud deployment has been made.

## Known limitations
Concurrency verified on DynamoDB Local (and SAM-local Lambda containers) only; browser tests ran in Chrome only; 6 dev-tooling `npm audit` advisories remain (test-report §4); one shared coordinator secret; bounded dashboard aggregates; unfiltered list endpoints return first page only; no cancellation endpoints; no Idempotency-Key.

## Hackathon submission (Winter Hacks 2026)
Submission materials live in [`submission/`](submission/): [project write-up](submission/PROJECT_WRITEUP.md), [final demo script](submission/FINAL_DEMO_SCRIPT.md), [technical audit](submission/FINAL_TECHNICAL_AUDIT.md), [requirements checklist](submission/OFFICIAL_REQUIREMENTS_CHECKLIST.md) and real [screenshots](submission/screenshots/). Demo video: _(YouTube link to be added)_.

**Honest AWS statement:** AWS SAM CLI, `sam local` Lambda containers and DynamoDB Local were run locally; the SAM template is validated and built but **nothing is deployed to AWS**. Built with Claude Code as an AI coding assistant.

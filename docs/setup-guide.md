# Setup guide (local)

Prerequisites: Node 22+ (`.nvmrc`), npm, Docker (running), optionally SAM CLI + cfn-lint.

```bash
npm install
cp .env.example .env            # then set COORDINATOR_KEY, e.g. `openssl rand -base64 24`
npm run db:up                   # DynamoDB Local on :8000 (in memory; data is lost when stopped)
npm run reset                   # create table + SEED DATA; prints volunteer ids/tokens (also .local/seed-volunteers.json)
npm run dev:backend             # API http://localhost:3000
npm run dev:frontend            # UI  http://localhost:5173  (proxies /v1 to :3000)
```
Sign in as coordinator with the `COORDINATOR_KEY` value on the Sign in page. Volunteers sign in with an id + token from the seed output (or register on the Volunteer page).

Tests: `npm run db:up && npm test` (unit only: `npm run test:unit`). Browser suite: `npm run test:e2e` (needs Google Chrome at the macOS default path or `CHROME_PATH`; it resets the local table, starts the API and Vite itself, and stops them afterwards; logs in `.local/e2e-logs/`). Manual extras: `node tests/perf-baseline.mjs` (API running), `node tests/sam/lambda-claim-race.mjs` (after `bash infra/scripts/sam-local.sh`). Tests create and delete their own uniquely named tables and refuse non-local endpoints.

SAM local (Lambda containers): `bash infra/scripts/sam-local.sh` (builds bundles, `sam build`, serves on :3000; first run pulls the Lambda image). Validate templates: `cd infra && sam validate --lint -t template.yaml && cfn-lint template.yaml`.

Reset for a repeat demo: `npm run reset`. Stop: `npm run db:down`.
**Deployment to AWS is not performed or scripted without owner approval** (see aws-architecture.md §9).

# WarmRoute — Project State (updated 2026-12-19, after the comprehensive test phase)

"Verified" = a command/browser check was executed and its output observed in this session. 

## Repository
- Branch `feature/mvp-implementation`. Pushed to `origin`: commits up to `419c5a9`. Later commits are local only (see git log). `main` and the four locked worktrees (`worktree-*` at `dbedc25`) are untouched (DEC-030).
- Tooling here: Node v26.15.0 (project pins 22), Docker 29.10.2, SAM CLI 1.175.0, cfn-lint 1.63.0, `amazon/dynamodb-local:3.3.2`. No AWS credentials used; **nothing is deployed or created in AWS**.

## Decisions
Owner-approved: DEC-001…008, 010, 012, 014–017. Engineering decisions (not owner-approved): DEC-024…037 in decisions.md §7 (notably the urgency formula, DEC-024).

## Implementation status
| Area | Status |
|---|---|
| Shared Zod schemas | Implemented |
| Backend: auth; donors/donations; inventory (total/available/allocated); shelters (create/update/occupancy); requests (create/cancel/live urgency); scoring; allocation (dry run, run, history); tasks (claim/release/in-transit/delivered, coordinator unassign); volunteers (register, token replace/revoke, list); audit; dashboard incl. volunteer activity | Implemented |
| Local server, 5 Lambda adapters, esbuild bundles, SAM template | Implemented; template lint/validate/build pass; never deployed |
| Seed/reset (SEED DATA) | Implemented |
| Frontend: dashboard, inventory, shelters, requests, allocation, deliveries, volunteer, volunteers admin, sign-in | Implemented |
| Docs: README, architecture, data model, API contract (§10), setup, security, troubleshooting, testing strategy, demo script, submission checklist, decisions | Written; keep §"Verified" separate below |
| Demo video | Not recorded (script/shot list ready) |

## Verified results (comprehensive test phase; full detail in docs/test-report.md)
- `npx vitest run --root tests`: **16 files, 96 tests passed**, three consecutive runs (DynamoDB Local 3.3.2).
- `npm run test:e2e` (real Chrome + real API + DynamoDB Local, fresh reset): **5 files, 30 tests passed**, two consecutive runs. Covers all 9 pages, the full donation→delivery→dashboard workflow, a 3-browser claim race, token lifecycle, validation, XSS, loading/empty/error states, accessibility heuristics, phone/tablet layouts, raw HTTP (413, CORS, headers).
- `tsc` (backend, tests, frontend), `eslint .`, `vite build`, `cfn-lint`, `sam validate --lint`, `sam build`: clean.
- SAM local (Lambda containers): 25-way and 10-way claim races → exactly one 200, the rest 409, one audit event.
- Local latency baseline recorded (test-report §5); `npm audit` reviewed (test-report §4).
- Defects found and fixed: 503 under concurrent deliveries of one request; local server 400/connection reset instead of 413 for large bodies; six endpoints missing from the contract table.

## Not verified (see test-report §7)
Real AWS behaviour (deployment, real transaction contention, GSI eventual consistency, IAM, SSM, API Gateway), other browsers, real devices, screen readers, contrast, soak/load, mutation testing, visual regression, demo video, hackathon form.

## Known limitations (see decisions DEC-027/036/037/038)
Greedy allocation starvation; 25 allocations per run; dashboard aggregates bounded (500/query); unfiltered lists return first page per status; cancelling an allocated request unsupported; one shared coordinator secret; rejected operations are logged, not audited; GSI reads strongly consistent only on DynamoDB Local; real-AWS concurrency and SSM secret path unverified; accessibility only checked with automated heuristics; Chrome only; React Router v6 future-flag console warnings (harmless); npm audit reports unfixed advisories in zod 3, react-router 6 and dev tooling (risk-assessed in test-report §4, upgrades are breaking and deferred).

## Not yet done / owner actions
Decide on the dependency upgrades (zod 4, react-router 7, vite/vitest majors); record the demo; confirm hackathon rules/deadline (not accessible here); approve and perform pushes/merge; any AWS deployment (needs account, budget, approval).

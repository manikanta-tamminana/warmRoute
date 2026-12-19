# WarmRoute — Project State (updated 2026-12-19, after the completion pass)

"Verified" = a command/browser check was executed and its output observed in this session. The comprehensive test phase is still to come.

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

## Checks performed (not a substitute for the planned full test phase)
- `npx vitest run --root tests`: **8 files, 59 tests passed** (DynamoDB Local 3.3.2): scoring, schemas, inventory/shelters/allocation, lifecycle, 2/10/25-way claim races, security, management (cancel, unassign, dashboard activity), API end-to-end.
- `tsc` for backend, tests, frontend; `eslint .`; `vite build`; `cfn-lint`; `sam validate --lint`; `sam build`: pass.
- `sam local start-api` (Docker Lambda containers): health, 401, dashboard, and 3 parallel claims → 200/409/409 (manual curl).
- **Real browser (headless Google Chrome via Playwright-core, scripted, manual):** all 9 pages render signed out and as coordinator with no page errors; wrong coordinator key shows an error; donation form, request form, dry run and confirmed allocation run worked through the UI; three browser contexts clicked Claim on the same delivery → 1 success toast, 2 "already claimed" toasts, API shows one owner; the winner moved it to IN_TRANSIT then DELIVERED; dashboard, request and deliveries data updated; new Unassign, Cancel-request, volunteer-activity and allocated-stock UI checked once. Screenshots were saved to a scratch directory (not committed). Scripts are in `tests/e2e/` (exploratory only).

## Known limitations (see decisions DEC-027/036/037)
Greedy allocation starvation; 25 allocations per run; dashboard aggregates bounded (500/query); unfiltered lists return first page per status; cancelling an allocated request unsupported; one shared coordinator secret; rejected operations are logged, not audited; GSI reads strongly consistent only on DynamoDB Local; real-AWS concurrency and SSM secret path unverified; no automated browser suite; accessibility not audited; mobile layout not checked in a browser; React Router v6 future-flag console warnings (harmless).

## Not yet done / owner actions
Comprehensive test phase (next); record the demo; confirm hackathon rules/deadline (not accessible here); approve and perform pushes/merge; any AWS deployment (needs account, budget, approval).

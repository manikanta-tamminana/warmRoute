# WarmRoute — Project State (2026-12-19)

Honest status. "Verified" means a command was executed and its output observed in this session.

## Repository (inspected)
- Branch `feature/mvp-implementation` (from `main` @ `f17e742`; origin has only `dbedc25`, nothing pushed). Four worktrees `worktree-{aws,backend,frontend,testing}` still at `dbedc25`, clean, **untouched and not merged** (DEC-030).
- Machine: Node v26.15.0 (project pinned to 22), Docker 29.10.2, SAM CLI 1.175.0, cfn-lint 1.63.0, DynamoDB Local image `amazon/dynamodb-local:3.3.2`. AWS CLI not installed; no AWS credentials used; **no AWS cloud resource has been created**.

## Decisions
- **Confirmed (owner):** DEC-001…008, 010, 012, 014–017 (see decisions.md §1).
- **Engineering decisions, not owner-approved:** DEC-024…034 (decisions.md §7), notably the urgency formula.
- **Still unresolved:** region/budget/account, CI provider, cancellation endpoints, Idempotency-Key, performance targets, real-AWS deployment.

## Implementation status
| Area | Status |
|---|---|
| Shared Zod schemas/types (`shared/`) | Implemented |
| Backend: auth, shelters, donors/donations, inventory, requests, scoring, allocation, tasks (claim/release/status), volunteers/tokens, audit, dashboard, run history | Implemented, tested on DynamoDB Local |
| Local HTTP server, Lambda adapters (5 grouped), esbuild bundling | Implemented; Lambda path exercised via `sam local` |
| SAM template (`infra/template.yaml`) | Implemented; `sam validate --lint`, `cfn-lint`, `sam build` pass; **never deployed** |
| Seed/reset script | Implemented and run |
| Frontend (9 pages) | Implemented; typecheck + production build pass; dev server proxy verified with curl. **Not exercised in a browser; no UI/e2e browser tests** |
| Playwright / browser e2e | Not done |
| Demo video | Not recorded (script + shot list in docs/demo-script.md) |

## Verified results
- `npx vitest run --root tests`: **7 files, 54 tests passed** (unit 22: scoring + schemas; integration 32: inventory, shelters, allocation, lifecycle, concurrency, security, end-to-end API flow) against DynamoDB Local.
- Concurrency: 2, 10 and 25 simultaneous claimers on one task → exactly one 200, others 409, no 5xx, one `TASK_CLAIMED` audit event, repeat claims by the winner read-only; concurrent allocation runs never oversell. **Verified on DynamoDB Local only**; real-AWS `TransactionConflict` behaviour is unverified.
- `sam local start-api` with real Lambda containers: health 200, auth 401, dashboard JSON, and 3 parallel claims returned `200, 409, 409` (manual curl check, not an automated test).
- `tsc` (backend, tests, shared via backend, frontend) and `eslint .` clean.

## Known defects / limitations
- Greedy allocation is unfair by design (starvation) — documented trade-off; run capped at 25 allocations.
- Dashboard aggregates are bounded (500 items per query), point-in-time.
- Unfiltered list endpoints return first page per status/category only (DEC-027).
- One shared coordinator secret; coordinators indistinguishable in audit.
- No rate limiting beyond API Gateway throttle settings in the template (untested); body-size limit enforced in code.
- GSI reads are strongly consistent on DynamoDB Local; eventual consistency on AWS is not exercised.
- Frontend untested in a real browser; volunteer credentials only validated on first action.

## Remaining work / submission readiness
- Owner: review/merge branch, push, record demo, confirm hackathon rules and deadline (not verified: no access to the event page), fill submission form and any declarations.
- Optional: Playwright e2e, real AWS deployment (needs owner approval, account, budget).
- Submission readiness: **code and docs ready for review; video and form submission pending.**

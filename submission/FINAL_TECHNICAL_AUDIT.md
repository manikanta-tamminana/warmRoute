# Final Technical Audit (2026-12-20)

Evidence is from commands run in this and earlier sessions; see `docs/test-report.md` for raw numbers. Baseline: branch `feature/mvp-implementation`, commit `203e0e4`.

## Repository
| Check | Result |
|---|---|
| Remote | https://github.com/manikanta-tamminana/warmRoute — **public** (GitHub API: `private:false`) |
| Commit `203e0e4` on GitHub | present on `refs/heads/feature/mvp-implementation` (`git ls-remote`) |
| Default branch | `main` → still `dbedc25` (first commit, README only). **Judges landing on the repo see no code.** Needs owner approval to fix (see OFFICIAL_REQUIREMENTS_CHECKLIST §D). |
| History | 8 commits, 17–19 Dec 2026; first commit 17 Dec 13:53 IST (after the 8 AM IST start). |
| Tracked files / secrets | ~106 files at `203e0e4`; no `.env`, `.local/`, `.bundle/`, `dist/`, `node_modules` tracked; the coordinator key and seed tokens do not appear in tracked files (searched); no AWS key patterns. `.gitignore` covers `.env*`, `.local/`, `infra/local/env.json`, build outputs. |
| Worktrees | four locked `worktree-*` branches at `dbedc25`, untouched. |

## Application (inspected in source and in the running app)
- **Frontend routes (9):** `/` dashboard, `/inventory`, `/shelters`, `/requests`, `/allocation`, `/deliveries`, `/volunteer`, `/admin` (volunteers admin), `/signin`. No standalone audit page: audit history is shown as inventory history (LOT events) and dashboard "Recent activity"; the audit API is `GET /v1/audit`.
- **Backend:** 29 routes in `backend/src/router.ts`; domain modules in `backend/src/domain/`; five Lambda adapters in `backend/src/handlers/`; local server `backend/src/local/server.ts`.
- **DynamoDB:** single table `WarmRoute`, GSI1/GSI2, on-demand; keys documented in `docs/data-model.md` (§10 lists additions).
- **AWS/SAM:** `infra/template.yaml` — HTTP API, 5 functions, table, log groups; `sam validate --lint`, `cfn-lint`, `sam build` pass; `sam local start-api` verified.
- **Auth:** coordinator key (constant-time compare, fail closed); volunteer id + secret token (SHA-256 hash only, shown once, revocable; ConditionCheck on the hash inside write transactions).
- **Allocation:** integer score (DEC-024, engineering default — **not** owner-approved), deterministic order (score desc, createdAt, id), oldest-lot-first, one transaction per allocation (conditional decrement, compare-and-set on the request, task + audit puts), 25 allocations/run.
- **Claiming:** `TransactWriteItems` with `status = OPEN` condition; 409 for losers, idempotent 200 for the owner.
- **Dashboard:** computed from stored items; verified equal to values recomputed from the raw table in `tests/integration/consistency.test.ts`.

## Verified test evidence (executed)
96 unit/integration/concurrency/security tests; 30 Chrome e2e tests; 3-browser claim race; 25- and 10-way SAM-local claim races (1×200 each); `tsc`, `eslint`, `vite build`, `cfn-lint`, `sam validate/build` clean; `npm audit --omit=dev`: 0.

## Limitations and unresolved
- Not deployed; real AWS behaviour (IAM, API Gateway, SSM, cloud transaction contention, GSI eventual consistency) untested.
- 6 dev-tooling advisories remain (vite/vitest/esbuild chain).
- Chrome only; no real devices, screen readers, formal contrast audit; no soak test.
- Engineering decisions DEC-024…040 were not owner-approved (listed in `docs/decisions.md`).
- Submission-side gaps: demo video not recorded; submission form URL/fields not accessible to me; default-branch issue above; new `submission/` files are committed locally and need a push.

## Screenshots
`submission/screenshots/` — 11 real captures from the running app (`tests/capture-screenshots.mjs`), reviewed for tokens/keys (only the public volunteer id is visible). No cloud claims in any image.

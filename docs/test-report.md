# WarmRoute — Test Report (comprehensive test phase, 2026-12-19)

Everything below was **executed in this session**; numbers are copied from command output. Environment: macOS, Node v26.15.0 (project pins 22), DynamoDB Local 3.3.2 (Docker), SAM CLI 1.175.0, Google Chrome (headless, Playwright-core). **No AWS account or cloud resource was used.** DynamoDB Local is not the AWS service: it proves condition expressions, transactions and error mapping, not real-AWS contention, throttling, index eventual consistency or IAM.

## 1. Results summary
| Layer | Command | Result |
|---|---|---|
| Unit + integration + concurrency + security (in-process handlers, DynamoDB Local) | `npx vitest run --root tests` | **16 files, 96 tests, all passed** (3 consecutive runs, no flakes) |
| Browser end-to-end (real Chrome, real API, real DB) | `npm run test:e2e` (`scripts/e2e.sh`) | **5 files, 30 tests, all passed** (fresh reset each run; two runs, see §6) |
| Typecheck | `tsc -p backend`, `tsc -p tests`, frontend `tsc` | clean |
| Lint | `eslint .` | clean |
| Frontend build | `vite build`, `vite preview` serves + proxies | OK |
| IaC | `cfn-lint`, `sam validate --lint`, `sam build` | clean |
| Lambda containers (SAM local) | `node tests/sam/lambda-claim-race.mjs 25` and `10` | 25-way: `{200:1, 409:24}`, 1 audit event; 10-way: `{200:1, 409:9}` |
| Local performance baseline | `node tests/perf-baseline.mjs` | see §5 (local only, not a capacity claim) |
| Dependency audit | `npm audit` | see §4 |

## 2. What the suites cover
- **Unit:** scoring examples (hand-computed), 4 fast-check properties incl. an independent BigInt reference implementation (500 runs each; range, reconciliation, monotonicity, determinism); schema boundaries; template-vs-router drift (every route is wired to the right function; table schema; IAM/CORS guardrails); docs-vs-code drift (routes documented, README commands exist).
- **Integration:** donations/inventory, shelters (update CAS, occupants ≤ capacity), allocation (priority order, partial fulfilment, lot FIFO, cap 25, invalid scoring input, concurrent runs), fast-check random allocation scenarios (invariants I1–I5 after each run, no oversell, deterministic ordering), task lifecycle, request cancel, coordinator unassign, dashboard vs recomputation from the raw table, audit completeness/correlation, failures write no audit, pagination across all filtered lists, limit boundaries, malformed/odd bodies, routing edge cases, Lambda adapters (route-group isolation, base64 bodies, header casing, 204, fail-closed SSM path against an unreachable endpoint).
- **Concurrency (DynamoDB Local):** 2/10/25 simultaneous claimers; repeat claims; late claim vs IN_TRANSIT; claim vs revoke; claim vs coordinator unassign; double-submitted DELIVERED; 6 volunteers delivering tasks of one request at once; cancel vs allocation; 30 concurrent donations; concurrent shelter updates; 8 concurrent allocation runs over 40 requests.
- **Security:** missing/invalid keys on 12 protected endpoints, identical 401s (no enumeration), revoked/replaced tokens, plaintext token never stored, no secret/hash/contact in any scanned response, error envelope leaks nothing, tampered/foreign cursors, key injection via ids, CORS (never reflected, never `*`), response headers, oversized/odd bodies, secret scan of tracked files, API log scanned for the coordinator key after the browser run.
- **Browser:** all 9 pages signed out and as coordinator (no uncaught errors, no console errors, no 5xx); sign-in/out and storage rules (key only in `sessionStorage`); full workflow through the UI incl. a **3-browser claim race**; registration/replace token shown once; revoke from UI then claim fails; validation messages; cancel/unassign; XSS payloads rendered as text on 8 pages; loading/empty/error/unreachable states; accessibility heuristics (labels, names, landmarks, duplicate ids, keyboard focus indicator); phone and tablet layout (no horizontal overflow, collapsed nav works).

## 3. Defects found by this phase and fixed
| # | Severity | Problem | Evidence | Fix |
|---|---|---|---|---|
| 1 | Medium | Concurrent DELIVERED for several tasks of one request: with 3 retries and no backoff one volunteer got **503** (no data corruption). | `concurrency-extra` test: 5 of 6 succeeded, 1 returned 503 | Up to 10 attempts with jittered backoff for DELIVERED; test now requires 6/6 and an exact `quantityDelivered`. Stable over repeated runs. |
| 2 | Medium | Local server answered **400** (not 413) for bodies slightly over 64 KB, and reset the connection for very large uploads. The Lambda/router path was already correct. | `curl` 70 KB → 400; `fetch` of 3 MB → "fetch failed" | Server drains (up to 10 MB) then passes an over-limit body so the router answers `413 PAYLOAD_TOO_LARGE`. Covered by `e2e/http-api`. |
| 3 | Low (docs) | Six implemented endpoints were missing from the API contract's endpoint table. | `docs-drift` test listed 8 | Added §3a. |
| 4 | Info | Shelter update used the DynamoDB reserved word `capacity` (found in the earlier phase) — regression test remains. | — | fixed earlier |
No other application defects were found. Several test failures during this phase were test-script errors (selectors, shared-state assumptions), fixed in the tests, not the app.

## 4. Dependency audit (`npm audit`) — not fixed, risk-assessed
- **zod 3.25.76 (production, high):** advisory about memory exhaustion validating oversized collections; the fix is zod 4 (breaking). Mitigation: bodies are capped at 64 KB before parsing, arrays capped at 20 items, and a 21,000-element array is rejected in ~65 ms with the server at ~34 MB RSS (checked). Upgrading to zod 4 is a code migration deferred as not a demonstrated risk here.
- **react-router / react-router-dom 6 (production, high/moderate):** open redirect via `<Link>`/`useNavigate` with attacker-controlled targets and SSR hydration issues. The app has no SSR and all navigation targets are static strings. Fix requires v7 (breaking). Deferred.
- **vite, vitest, esbuild, tinypool (dev dependencies, critical/moderate):** development-server / test-runner issues; they are not part of the shipped bundle. Mitigation: dev servers are only run on localhost. Fix requires major upgrades. Deferred.
Owner decision needed on whether to schedule those upgrades before submission.

## 5. Local performance baseline (single laptop; Node server + DynamoDB Local in Docker; not a capacity or AWS claim)
| Endpoint | Requests / concurrency | req/s | p50 ms | p95 ms | p99 ms | errors |
|---|---|---|---|---|---|---|
| GET /v1/health | 2000 / 20 | 12657 | 0.9 | 3.1 | 17.5 | 0 |
| GET /v1/tasks?status=OPEN | 500 / 10 | 2240 | 3.9 | 8.2 | 12.3 | 0 |
| GET /v1/inventory/summary | 300 / 10 | 985 | 9.7 | 14.6 | 24.7 | 0 |
| GET /v1/dashboard | 200 / 5 | 323 | 15.2 | 22.1 | 30.5 | 0 |
| POST claim, 40 volunteers one task | 40 / 40 | 1152 | 22.5 | 34.0 | 34.3 | 0 (1×200, 39×409) |
| POST allocation run (dry) | 100 / 4 | 738 | 4.6 | 12.4 | 17.5 | 0 |

## 6. Safeguards verified
Seed/reset refuse a non-local or missing `DYNAMODB_ENDPOINT` and a missing `COORDINATOR_KEY`; `reset` restores the baseline (4 shelters, 710 donated, 560 allocated, 3 volunteers); `seed` without reset is additive (documented). Tests use uniquely named tables and refuse non-local endpoints.

## 7. Not tested / out of scope (honest gaps)
- Real AWS: deployment, real DynamoDB transaction conflicts, throttling, GSI eventual consistency, IAM enforcement (SAM local does not enforce IAM), SSM SecureString read on a real account, API Gateway throttling/CORS behaviour, CloudWatch output.
- Cross-browser (only Chrome), real mobile devices, screen readers, colour-contrast measurement, formal WCAG audit (only automated heuristics were run).
- Long-running soak/load testing beyond the 40-way local burst; mutation testing.
- The demo video and the hackathon submission form.
- Visual regression (screenshots were reviewed by eye during development, not asserted).

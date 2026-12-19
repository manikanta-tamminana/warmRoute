# WarmRoute Testing Strategy (DRAFT — pending owner approval)

Author: `testing-engineer` (report condensed by main session). Status of everything below: **PLANNED. Nothing has been executed; no test files exist; no results or coverage numbers exist.**
Owner of `tests/`: testing-engineer. Tests never modify production code; defects are reported with repro steps.

## 1. Environment check (executed, read-only)
| Tool | Status |
|---|---|
| node 26.15.0 / npm 11.21.3 | present; Node 26 is not an LTS line, see U-T1 |
| docker 29.10.2 | present, daemon responding |
| java OpenJDK 21 | present (fallback for DynamoDB Local JAR) |
| `sam` CLI | was missing; **installed 1.175.0** (DEC-010), not yet used |
| DynamoDB Local image | was missing; **`amazon/dynamodb-local:3.3.2` pulled** (digest in aws-architecture §1) and smoke-started once. No test has run against it. |
| aws CLI | missing; intentionally not needed (reduces accidental-AWS-call risk) |

BLOCKED today: all tests, because no code or `tests/` exists. The tooling blocks (no `sam`, no DynamoDB Local) were cleared by DEC-010; `cfn-lint` 1.63.0 is also installed.

## 2. Pyramid and frameworks
| Layer | Share | Tool | Why |
|---|---|---|---|
| Unit (scoring, state graph, validation, cursor codec, error mapping) | ~60% | Vitest | TS/ESM native; same runner as Vite frontend → one tool to explain |
| Repository integration vs DynamoDB Local | ~20% | Vitest + real `@aws-sdk/lib-dynamodb` | mocks cannot prove condition expressions, the product's core claim |
| API-level | ~15% | Primary: invoke exported handlers with synthetic HTTP API v2 events against DynamoDB Local. Secondary: ~10 `fetch` smoke tests against `sam local start-api` | handler invocation is fast/deterministic; sam local only proves wiring |
| E2E | ~5% | Playwright | critical flows, real browser incl. CORS |
Supporting: Testing Library + user-event + MSW (frontend), axe-core, fast-check (property tests), `@vitest/coverage-v8` (real output only).
Layout: `tests/{unit,integration,concurrency,security,api-smoke,e2e,helpers,reports}`.
**Requires from backend:** exported handlers and a repository factory taking an injected client, table name and `now()` clock.

## 3. DynamoDB Local isolation and safeguards
- Global setup starts DynamoDB Local (Docker, 127.0.0.1, random port). Table created from the **same definition as `infra/template.yaml`**; a test fails if keys/GSIs drift.
- One table per test file: `warmroute-test-<runId>-<fileHash>`; dropped in teardown; startup sweep of stale `warmroute-test-*` on the local endpoint only. Fresh ULIDs per test; no truncate-between-tests.
- Guards in `tests/helpers/safeClient.ts` (hard fail before any call): endpoint must be localhost/127.0.0.1/host.docker.internal; table name must match `^warmroute-test-`; dummy static creds, abort if `ASIA*`/real-looking keys or `AWS_PROFILE` present; SDK middleware throws on non-local hostname; meta-test proves the guard rejects `dynamodb.us-east-1.amazonaws.com` and an unset endpoint; CI has no AWS credentials.

## 4. Test case groups (IDs tracked in the full report)
- **Urgency scoring (UR-01..10):** integer-only arithmetic; every component and the score are integers; breakdown contributions sum exactly to the score; weights are integers summing to 100; determinism (no `Math.random`/`Date.now` in scorer, shuffled input gives the same ranking); tie-break chain; monotonicity (fast-check); hand-computed golden values with arithmetic in comments; weights from versioned config. **Factors, weight values and rounding are UNRESOLVED (DEC-011); concrete expected values cannot be written until they are approved.**
- **Allocation transaction (AL-01..13):** happy path writes all 5 items; exact fit; oversell and over-allocation roll back everything; terminal-status requests rejected; partial → full allocation; forced-failure rollback atomicity; `dryRun` writes nothing; lot ordering deterministic; empty-result cases; 100-item transaction limit.
- **Atomic claim (CL-01..06):** success fields + one audit event; repeat/missing/cancelled cases; failed claim writes no audit event.
- **Status graph:** all 5×5 transitions enumerated; only claimer progresses; skips/backward/self rejected; only IN_TRANSIT/DELIVERED accepted by endpoint.
- **Invariants (INV-1..7):** a reusable `assertInvariants(table)` runs after every integration/concurrency test; includes a fast-check random-operation-sequence test with shrinking.
- **Audit:** one event per entity touched, sharing the operation's `correlationId` (decision U-T8), none on failure; same-transaction atomicity; immutability (`attribute_not_exists` put); no PII, token or hash in audit payloads; pagination/cursor round trip.
- **Validation/envelope:** missing/wrong-type/huge/unicode/control-char inputs → 400 with `details[].field`; unknown fields rejected (top-level and nested); bad JSON/content type/base64 bodies; one parametrized test asserting envelope shape on every error path with no stack traces or table names; injected-throwing repository → generic 500.
- **Authorization:** per 🔒 endpoint (including donation creation and supply-request creation): none/wrong/empty/case-variant `X-Coordinator-Key` → 401; **fail closed when no key is configured**; key never in logs/bodies; volunteer A cannot progress volunteer B's task (403); `contact` omitted for non-coordinators; CORS only for `http://localhost:5173`.
- **Security (IDOR, injection, size):** key-scheme injection via ids containing `#`, `../`, `META`; expression injection and `__proto__`; **cursor tampering** (cursor must be validated/bound, never passed raw to DynamoDB); mass assignment rejected; body limits (64 KB ok, +1 → 413, enforced in code); huge `items[]`; XSS strings stored and returned as inert JSON; log injection; `npm audit`; gitleaks. Rate limiting: SKIPPED locally (template assertion only).

## 5. Concurrency design
- Real interleaving via a barrier release of N invocations, a second tier with `worker_threads`/child processes (separate clients; raised `maxSockets`), and a sam-local smoke tier (weaker proof; may serialize).
- Cases: **CC-01** N = 2/10/50/200 claimers on one task → exactly 1×200, N-1×409, no 500s, one claimer, one audit event for the winning claim; **CC-02** M tasks, K>M claimers; **CC-03** 2/5/20 concurrent allocation runs on scarce stock; **CC-04** allocation vs allocation both directions; **CC-05** allocation vs claim; **CC-06** donations during allocation; **CC-07** double-submit status; **CC-09** seeded mixed workload with invariants checked at end.
- Repeat: e.g. 25 iterations of CC-01 per N, 20 of CC-03; seed, N and iteration count printed in every report; assert invariants and "exactly one winner", never timing or which winner.
- **Negative control:** a naive read-then-write claim inside `tests/` must produce multiple winners under the same harness; otherwise the harness is too weak and the report says so.
- **Stated limitation:** DynamoDB Local serializes writes and differs in transaction-conflict behavior and throttling. It proves condition expressions are correct, not production contention behavior. State this in reports and the presentation.

## 6. Frontend plan
Component tests (forms show server `details[].field` errors; claim button pending/disabled; 409 shown as "already claimed" with refresh; score breakdown renders every component, summing to score; no `dangerouslySetInnerHTML`, lint-banned). API-client tests (envelope parsing, headers, pagination, network-failure retry). Build checks: `tsc`, lint, `vite build`, grep dist for coordinator key and any `aws-sdk` import; key never stored in localStorage. Playwright ~5 flows: donate; shelter request; coordinator allocation with explanation; two browser contexts racing to claim (exactly one succeeds); progress to DELIVERED and see audit history. axe accessibility, keyboard-operable claim, mobile screenshots for manual review (no pixel gating).

## 7. Test data policy
Builders create synthetic data inline with visibly fake values (`test-` prefixes, `@example.invalid`, reserved phone ranges). No static "realistic demo" fixtures. Golden scoring values hand-computed, not captured from output. Seed/demo data lives in a committed, labelled seed script (prints "SEED DATA", marker attribute) and is never relied on by tests. Reports come only from runner output; no hand-typed numbers.

## 8. CI and reporting
Local every change: typecheck, lint, unit, integration, concurrency, `sam validate/build` (once installed), frontend component tests. On demand: Playwright, sam-local smoke. CI (provider unresolved U12): lint/typecheck, unit, integration (DynamoDB Local service container), concurrency (larger iterations; nightly random seed, failed seeds uploaded), infra-static (`sam validate --lint`, cfn-lint, template assertions: no `*` IAM, CORS, throttling, log retention), security (audit, gitleaks), e2e, report merge. **No AWS credentials in CI; no deploy job without approval.**
Report format: header (versions, DynamoDB Local digest, seed, iterations, commands) and separate counts of **PASSED / FAILED / SKIPPED (reason required) / BLOCKED (missing prerequisite)**; per-suite tables; concurrency outcome distribution + negative-control result; invariant check counts; real coverage output only; bug reports with repro, expected vs actual, commit, seed; remaining gaps.

## 8a. Test requirements added by owner decisions (DEC-001..DEC-016; PLANNED, not written, not run)
- **Volunteer tokens:** token never appears in any later response, log or audit payload; only a hash is stored; wrong token and unknown id give identical `401`; `volunteerId` alone never authorizes; `claimedBy` in public task lists is not usable as a credential; header `X-Volunteer-Token` absent → `401`.
- **Claim:** repeat claim by the same volunteer returns `200` with no new audit event and unchanged `claimedAt`; a claim on an `IN_TRANSIT` or `DELIVERED` task by its claimer never changes status; missing task `404`; other volunteer `409`; each distinct from `401`. Concurrency CC-01 additionally checks no 5xx; the `TransactionConflict` path cannot be proven on DynamoDB Local.
- **Scoring:** integer-only (no float arithmetic), hand-computed golden values, contributions sum exactly to score. The score range and concrete values wait for DEC-011.
- **Allocation:** deterministic order (score desc, createdAt asc, requestId asc; lots createdAt asc, lotId asc), identical output on re-run with the same inputs and clock, no oversell, documented starvation case (a top request takes all stock) asserted as expected behaviour.
- **Coordinator-only creation (DEC-012, DEC-015):** `POST /donations` and `POST /shelters/{id}/requests` return `401` without a valid coordinator key and write nothing; with the key they succeed and the audit actor is `coordinator`.
- **Token lifecycle (DEC-016):** replacing a token invalidates the old one immediately and the new one works; revoking makes every volunteer action `401` until replaced; a claim in flight when the token is revoked fails (`401`) rather than commits; only one hash is stored per volunteer; neither token nor hash appears in any response other than the one-time issue response; replace/revoke write audit events without secrets. Endpoint paths are PROPOSED, so these cases stay PLANNED until DEC-019 is decided.
- Test table definition is derived from `infra/template.yaml` once that exists.

## 9. Contradictions and gaps found in the v1 drafts
> **Reconciliation note:** `data-model.md` and `api-contract.md` (v4) address C-1 to C-8 and most gaps. Terminology corrected in freeze step 2: no "tenants" (there is a single deployment with coordinator and volunteer roles), no Idempotency-Key cases, audit counts are per entity touched with a shared `correlationId`, and the volunteer credential is a secret token (not a bare id). The C-/Gap lists below are historical findings from the v1 drafts; where they conflict with the v4 documents, the v4 documents and `docs/decisions.md` win.
**Contradictions**
- C-1 Audit semantics: contract says exactly one event per mutation; allocation touches 4 entities.
- C-2 Naming: `quantityRequested`/`quantityTotal` vs API `quantity`.
- C-3 Request GSI1 sort key: `<urgencyScoreDesc>` vs the note recommending `createdAt`; urgency ordering would then happen in memory.
- C-4 Task GSI keys after claim (`:claimedKey` undefined); DELIVERED sparseness unspecified.
- C-5 DeliveryTask lacks pickup source (lot/donor/location) and `shelterId` is missing from the entity table.
- C-6 `version` fields exist but no operation conditions on them.
- C-7 Unauthenticated `POST /shelters/{id}/requests` lets anyone inflate scoring input (abuse path).
- C-8 `FULFILLED` and `CANCELLED` have no transition path or endpoint.
**Gaps** (each blocks specific tests): response codes/bodies for most endpoints; missing-`weatherSeverity` default and range; lot selection order; repeat claim by same volunteer; 401/403/404 semantics; who can cancel; audit-event count for donation of N items; audit `actor` for anonymous calls; malformed-id and unknown-route codes (API Gateway's own 404/413/429 do not use our envelope unless a `$default` route handles them); behavior on DynamoDB throttling and `TransactionConflict` retries; whether the coordinator key works on volunteer endpoints; what `GET /tasks?volunteerId=` exposes; 64 KB limit must be enforced in code (HTTP API has no such setting); max `items[]`/string/quantity limits; rate-limit mechanism; filtered-pagination short pages (`FilterExpression` applies after read); cursor tampering; dashboard counts consistency; GSI eventual consistency invisible on DynamoDB Local; duplicate donors/volunteers; clock source; ULID same-millisecond ordering.
**Weakly testable statements:** "no PII in logs" (evidence not proof), least-privilege IAM and PITR (static review only), production-scale contention, "explainable" (only completeness and sum are testable), performance (no targets).

## 10. Testing-engineer decisions needing owner input
| ID | Question | Recommendation |
|---|---|---|
| U-T1 | Node version (machine has non-LTS 26) | Pin newest Lambda-supported LTS (22 or 24, verify) via `.nvmrc`/`engines` |
| U-T2 | Install `sam` and obtain DynamoDB Local (network) | Approve both; Docker image pinned by digest; Java 21 fallback |
| U-T3 | Idempotency-Key in v1 | Defer; atomic claim is naturally idempotent |
| U-T4 | Handler-invocation vs sam-local as primary | Handler invocation primary, ~10 sam-local smoke tests |
| U-T5 | Are unauthenticated list reads intended | Yes for hackathon; document as accepted limitation, keep contacts out |
| U-T6 | Performance targets | Report measured numbers without pass/fail unless targets set |
| U-T7 | Rate limit/body size enforcement | 64 KB in code; throttling in template, SKIPPED locally |
| U-T8 | Audit per endpoint vs per entity touched | Per entity touched, shared `correlationId`, contract reworded |
| U-T9 | Fail closed if coordinator key unset | Yes, with startup check |
| U-T10 | Mutation testing (Stryker) | Optional on scoring and transition modules only |


## 11. Executed results (2026-12-19) — only what was actually run
Command: `npx vitest run --root tests` against DynamoDB Local 3.3.2 → 7 files, 54 tests, all passed (unit: scoring 15, schemas 7; integration: allocation/inventory/shelters 11, tasks 3, concurrency 5, security 12, e2e 1). One real bug found by these tests and fixed: shelter PATCH used the DynamoDB reserved word `capacity` in a condition. Not done: Playwright browser e2e, mutation testing, fast-check property tests, performance tests, real-AWS concurrency. Manual (not automated): 3 parallel claims through `sam local start-api` → 200/409/409.

Update (completion pass): suite now 8 files / 59 tests (added management.test.ts: request cancellation, coordinator unassign, dashboard volunteer activity and allocated stock). A manual scripted browser check (headless Chrome) covered every page and the UI workflow including a 3-browser claim race; see PROJECT_STATE.md. (Superseded by §12: the formal browser, accessibility-heuristic and responsive tests now exist; real-AWS tests remain undone.)

## 12. Comprehensive test phase (2026-12-19)
Executed results, defects found/fixed, dependency audit, local performance numbers and the honest list of untested areas are in **docs/test-report.md**. Layers now in the repo: `tests/unit` (scoring, properties, schemas, template/docs drift), `tests/integration` (API over DynamoDB Local incl. concurrency and security), `tests/e2e` (Playwright-core browser suite + raw HTTP, run by `npm run test:e2e`), `tests/sam/lambda-claim-race.mjs` and `tests/perf-baseline.mjs` (manual scripts). fast-check and Playwright-core were added as dev dependencies (U4: Vitest, fast-check and Playwright are engineering choices, not owner-approved).

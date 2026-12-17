# WarmRoute — Architectural Review & Consolidated Proposals

> STATUS: PROPOSAL for owner review. Nothing here is a decision. Existing `CLAUDE.md`, `docs/api-contract.md`, `docs/data-model.md` are **unchanged**; this file proposes edits to them.
> Legend: **[CONFIRMED]** = stated in CLAUDE.md as decided or as a hard constraint. **[REC]** = my recommendation, needs your approval. **[OPEN]** = no recommendation / needs your input.
> Cost figures are from memory, not looked up; verify against the AWS pricing pages before relying on them.

## 0. Defects found in the current drafts (fix regardless of other choices)

| # | Where | Problem | Proposed fix |
|---|---|---|---|
| D1 | data-model §4.2 | Condition `quantityAllocated + :q <= quantityRequested` is **invalid**: DynamoDB ConditionExpressions cannot do arithmetic. | Store `quantityRemaining` on request (and keep `quantityAvailable` on lot); condition `quantityRemaining >= :q`. Derive status from an expected-value condition (`quantityRemaining = :expected`) so status and counter cannot diverge. |
| D2 | api §3 vs data §2 | `GET /requests/{id}/allocations` has only `requestId`, but requests are keyed `SHELTER#<id>/REQ#<id>` — no lookup without shelterId. | Key requests as `REQ#<id>/META` and index by shelter via GSI, or add `shelterId` to the path. |
| D3 | data §3 A3 | Says filter `quantityAvailable>0` *and* proposes a sparse index; contradictory. Filter expressions still consume read capacity. | Pick sparse index (remove GSI keys at 0). If cancellation restores stock (U9), the restore must re-add keys. |
| D4 | data §2 | GSI1 partition keys `SHELTERS`, `AUDIT`, `TASK#OPEN` are single low-cardinality values → hot partitions (≈1,000 WCU/partition cap) and every status change moves an item between partitions. | Fine at hackathon scale; for AUDIT shard by day (`AUDIT#2026-12-17`). State the limit in decisions.md. |
| D5 | api §2 | Cursor is base64 of `LastEvaluatedKey`; a client can forge it. | HMAC-sign the cursor or bind it to the query (verify key matches expected partition). |
| D6 | api §3 | `GET /requests` allows `status`+`shelterId`+`category` filters; no single index serves all three. Open-requests query across `OPEN` and `PARTIALLY_ALLOCATED` needs two queries merged, which breaks cursors. | Use one sparse "needs allocation" index keyed `OPENREQ#<category>` (item enters on create, leaves when remaining = 0); other filters served by shelter partition or in-memory filter at small scale. |
| D7 | api §4 | `DeliveryTask` has no pickup/dropoff info; volunteer cannot act without joining task→allocation→lot→donation→donor. | Denormalise pickup + dropoff snapshot onto the task at creation (shape depends on U7). |
| D8 | data §4.1 | Claim does not verify the volunteer exists. | Add a `ConditionCheck` on `VOL#<id>/META` inside the claim transaction. |
| D9 | data §4.4 | `Idempotency-Key`: `ClientRequestToken` only dedupes for 10 minutes. | If included, store a conditional-put idempotency item inside the same transaction (TTL attribute for expiry). |
| D10 | api §3 | Public `GET /shelters` returns addresses. If any shelter is sensitive (e.g. protected locations) this is a safety issue. | Coordinator-only full address; public sees zone/name only (ties to U7). |

## 1. Authentication & authorization (U1)

**Current draft:** no accounts; shared coordinator key (SSM); volunteers send a self-declared `X-Volunteer-Id`.

Real weaknesses of the draft, beyond "impersonation":
- `X-Volunteer-Id` is a public-ish ULID; anyone who sees one can claim or deliver as that volunteer, and the audit `actor` is then untrustworthy (violates "audit history").
- `POST /shelters/{id}/requests`, `POST /donations`, `POST /volunteers` are open → anyone can inject requests with inflated `weatherSeverity`, drain allocation with fake needs, or flood inventory. That attacks the *explainable urgency* feature directly.
- One shared coordinator key: no per-person revocation, no attribution.

| Option | Pros | Cons |
|---|---|---|
| A. None + shared coordinator key (draft) | Simplest; runs fully local | Weaknesses above; audit actor not trustworthy |
| B. Per-principal opaque token issued at registration (256-bit random, stored hashed on the item, sent as `Authorization: Bearer`), + coordinator key | Real identity for audit; revocable per volunteer/shelter; no extra AWS service; works in DynamoDB Local | You own token issuance/rotation; no password/recovery; token shown once |
| C. Cognito user pools + JWT authorizer on HTTP API | Managed, standard, interview-defensible; groups map to roles | Not available in DynamoDB Local; LocalStack support for Cognito must be verified (may be paid); extra IaC; sign-up/verification flows; local dev diverges from cloud |

**[REC]** Option B for volunteers and shelters, shared coordinator key for coordinators (constant-time compare, key read from SSM at cold start, env var locally). It closes impersonation without leaving local-first development. Cognito is the right answer if this becomes a real product; record it in decisions.md as the upgrade path. **[OPEN]** your call — A, B or C.

## 2. DynamoDB: single table vs one table per entity (U3)

Transactions (`TransactWriteItems`) work across tables in one region, so **atomicity does not decide this**.

| Concrete access pattern | Single table | Multi-table |
|---|---|---|
| Shelter + its requests in one query (A2) | 1 Query on `SHELTER#id` | 2 calls, or request table with shelterId GSI |
| Request + its allocations (A6) | 1 Query on `REQ#id` | 1 Query on allocations table (PK requestId) |
| Open tasks (A4) / my tasks (A5) | GSI1/GSI2 shared across entities | GSIs on Tasks table only |
| Allocation transaction (lot+request+allocation+task+audit) | 1 table, ≤5 items | 5 tables, same API |
| Audit feed (A8) | Hot `AUDIT` partition in GSI1 | Own table; shard independently |
| Adding a new query later | Often a new generic GSI + key reshuffle | Add a GSI to one table |
| Explaining it in an interview | Needs key-overloading diagrams | Reads like ER diagram |
| Least-privilege IAM | One ARN | Per-table ARNs (finer grained) |
| Cost | One table; GSIs are per-table so overloaded GSI1 is shared | More GSIs overall, but each writes only its entity's items |

Trade-off summary: single-table saves round-trips for A2/A6 and keeps IaC small, but costs readability and makes generic GSIs (`GSI1PK`) hide hot keys (D4). With ~9 entities and ~9 access patterns, multi-table is not materially slower and is easier to defend. **[REC]** single-table is acceptable *if* you are willing to explain key overloading; otherwise multi-table. I lean slightly to single-table only because the draft's keys are already designed; this is a genuine toss-up. **[OPEN]**

## 3. Transactional allocation & conditional claims

**Claim** (`TransactWriteItems`: Update task `status = :open` → CLAIMED, ConditionCheck volunteer exists, Put audit):
- Two concurrent claimers: one gets `ConditionalCheckFailed` on the task → `409 TASK_ALREADY_CLAIMED`.
- **Caveat:** in real DynamoDB, a transaction that collides with another in-flight transaction on the same item is cancelled with reason `TransactionConflict`, *not* a failed condition. Handler must inspect `CancellationReasons` per item: `ConditionalCheckFailed` on task → 409; `TransactionConflict` → bounded retry with jitter, then `409`/`503`. Never map every cancellation to "already claimed".
- A single non-transactional `UpdateItem` with condition cannot also write audit atomically; the transaction is required by the CLAUDE.md audit rule.

**Allocate** (one transaction per allocation: lot update, request update, put Allocation, put Task, put Audit; ≤5 items, one allocation per transaction because a transaction cannot touch the same item twice):
- A run is a *sequence of independent transactions*, not one atomic unit. A run can partially succeed; response must list `created`, `skipped` (with reason) and be safe to re-run.
- Two concurrent runs are safe because conditions (`quantityAvailable >= :q`, `quantityRemaining = :expected`) reject stale views; loser re-reads and retries or skips.
- Bound the run (max N allocations, well under the 29 s API Gateway limit and Lambda timeout) and return `hasMore`.
- Transactions cost 2× the WCU of ordinary writes; acceptable at this scale.
- Cancellation/expiry (U9) must restore lot stock and request remaining in one transaction, or inventory invariants break.

## 4. GSI requirements (proposed minimal set)

| GSI | Keys | Serves |
|---|---|---|
| GSI1 | `GSI1PK`/`GSI1SK` | Open requests by category (`OPENREQ#cat`/createdAt), available lots by category (`INV#cat`/createdAt, sparse), open tasks (`TASK#OPEN`/createdAt, sparse by status), audit feed (sharded by day) |
| GSI2 | `GSI2PK`/`GSI2SK` | Tasks by volunteer (`VOL#id`/claimedAt), requests by shelter (if D2 fix used), donations by donor |

Query efficiency rules: use Query only (no Scan, ever, outside seed/test scripts); sparse indexes to avoid filter-expression waste; `ProjectionType` KEYS_ONLY/INCLUDE for list views where fields allow (cuts GSI storage and read cost); A9 dashboard counts at this scale computed from sparse-index queries — if that gets slow, add counter items updated inside the existing transactions (**[OPEN]**).

## 5. Urgency scoring (U2)

Proposed components and weights in data-model §5 are reasonable as a **[REC]**; changes I propose:
- **Integers, not floats.** Components 0–100 integers; weights integers summing to 100; `score = Σ(weight × component)` in integer arithmetic (0–10,000). Define one rounding rule (round half up on component derivation). Removes float nondeterminism from tie-breaks and tests.
- **Normalisation, concretely:** `need` = lookup table per category (config); `shortfall` = `100 × remaining / requested`; `occupancy` = `min(100, 100 × occupants / occupancyCap)` (cap in config) — **[OPEN]** whether relative to shelter `capacity` instead; `wait` = `min(100, 100 × waitHours / waitCapHours)`; `weather` = band lookup.
- **Single clock.** A run takes one `now`, injected, so scores are reproducible and testable; the stored breakdown plus `scoringConfigVersion` makes each allocation re-derivable.
- **Missing weather data — options:** (a) neutral midpoint (50); (b) exclude `weather` and renormalise remaining weights; (c) worst case (100); (d) reject the request. **[REC]** (b), and record `{component:'weather', available:false}` in the breakdown so the UI shows it honestly. (c) rewards omission; (a) invents data. **[OPEN]**
- **Weather source:** a shelter-supplied `weatherSeverity` is gameable (see §1). Options: coordinator-entered per zone, or external API (outbound dependency, key management, offline local dev). **[OPEN]** (links to U7).
- **Tie-break (total order):** score desc → `createdAt` asc → `requestId` asc. Lot choice (also needs a rule): oldest `createdAt` first (FIFO) → `lotId` asc. **[REC]**
- `shortfall` partly double-counts waiting after partial allocation; acceptable, but call it out in decisions.md.

## 6. API contract ↔ schema consistency

Issues are D2, D6, D7, D10 above, plus:
- `SupplyRequest` in api §4 lacks the stored urgency inputs (weather, `occupantsSnapshot`) and last score; the data model needs them for explainability.
- `Allocation.scoreBreakdown` needs `available:boolean` and `scoringConfigVersion` (§5).
- `POST /allocations/run` response must define partial success (§3). Add `hasMore`, `skipped[]`.
- Registration endpoints must return the credential once if Option B is chosen.
- Audit `before/after summary` must exclude contact PII.
- Throttling: HTTP API supports stage/route throttling but not AWS WAF; set route throttles and document the 429 behaviour.
- Item namespaces: `REQ#<id>` is used as PK for allocations; if D2 moves requests to `REQ#<id>/META` this becomes consistent (allocations share the request partition).

Any of these changes needs your approval per CLAUDE.md §4.

## 7. Testing strategy (proposal; testing-engineer owns `tests/`)

- **Pyramid:** unit (scoring, state machine, validation, key builders) → repository integration vs DynamoDB Local → handler-level API tests → small `sam local start-api` smoke suite → concurrency suite → security suite.
- **Isolation:** one DynamoDB Local container; each test file creates a table named with a random suffix (or each test uses a unique key namespace) and deletes it afterwards; no shared state, no ordering dependence. Clock, ID generator and weights injected. Seed data lives only in the committed seed script and is never used by tests.
- **Concurrency:** N=50 parallel claims on one task → exactly one success, 49 × `409`; parallel allocation runs over the same lots/requests → assert every invariant in data-model §4 (no negative stock, `Σ allocations = total − available`, one audit event per change). Run both in-process (`Promise.all` on handlers) and a smaller version through `sam local`.
- **Limitation to state in reports:** DynamoDB Local is a different implementation from the cloud service; `TransactionConflict` behaviour and throttling may not reproduce locally. Local concurrency passing is necessary, not sufficient. A one-off run of the concurrency suite against a real throwaway table would close that gap, but it is an AWS action requiring your explicit approval. **[OPEN]**
- **Security tests:** missing/invalid auth on every protected route, unknown-field rejection, oversize body, cursor tampering, IDOR across volunteers/shelters, error envelope never leaks stack traces, logs contain no contact details.
- **Reports** only from executed runs, committed with the command and commit hash.

## 8. AWS architecture & cost (infra owned by `aws-engineer`; no deployment)

Proposed: API Gateway HTTP API → one Lambda per route group (Node 22, ARM64) → DynamoDB on-demand → CloudWatch Logs (retention 14–30 days). SSM Parameter Store (Standard, free tier) for the coordinator key. No VPC, no NAT gateway (avoids the largest surprise cost), no WAF. IAM: per-function roles scoped to the table and its index ARNs. SAM `template.yaml` validated with `sam validate`/`cfn-lint` only.

Costs, directionally (verify): Lambda has a perpetual free tier; HTTP API is roughly $1/M requests; DynamoDB on-demand charges per request unit, with GSIs charging extra writes and transactions doubling units; CloudWatch Logs ingestion is the likeliest silent cost, so log at INFO and set retention. Cognito (if chosen) has a free tier of tens of thousands of monthly users but adds IaC and local-dev cost. At hackathon traffic expect cents; add an AWS Budgets alert before any deploy. Account free-tier terms changed in 2025; **check your account's terms**. **[OPEN]** U11.

Local requirements: Docker, SAM CLI, Node 22, DynamoDB Local container, env-var overrides for table name/endpoint/coordinator key. LocalStack is only needed if Cognito or SSM emulation is chosen; the REC avoids both.

**Note:** this section and §7 are my own drafts. The `aws-engineer` / `testing-engineer` reports you asked me to wait for were not delivered to this session (see my message), so they are not reconciled here.

## 9. Proposed CLAUDE.md changes (diff-style, not applied)

- Status line → `DRAFT v2 pending owner approval; see docs/architecture-review.md`.
- §3: add "Concurrency claims are not considered validated by DynamoDB Local alone (see review §7)".
- §6: add integer-only scoring; map `TransactionCanceledException` reasons explicitly; no `Scan` in application code.
- §7 Commands: remain empty until scaffolding approved.
- §8: replace with the table below.

## 10. Consolidated decisions

**Confirmed (from CLAUDE.md):** stack in §2 (React/Vite/TS/Tailwind; Node/TS Lambda; HTTP API; DynamoDB; SDK v3; SAM; Docker/DynamoDB Local; CloudWatch); local-first; no deploy without approval; no fabricated data/results; correctness/security/concurrency priorities; folder ownership; ADR logging.

| ID | Decision | Options | Recommendation | Status |
|---|---|---|---|---|
| U1 | Auth | A none+key / B opaque tokens / C Cognito | B (+coordinator key) | OPEN |
| U2 | Scoring factors/weights | data-model §5 + integer math, missing-weather rule | Keep factors; integers; exclude+renormalise missing weather | OPEN |
| U3 | Table design | single / multi | Toss-up; single if you will defend key overloading | OPEN |
| U4 | Validation/test libs | Zod, Vitest | Zod, Vitest | OPEN |
| U5 | Shared types | `shared/` / OpenAPI-generated / duplicate | `shared/` package | OPEN |
| U6 | Worktree mapping | — | — | OPEN (no rec) |
| U7 | Geography | free text / lat-long / zones | Zones (no routing) | OPEN |
| U8 | Item taxonomy/units | fixed enum + integer units | Small fixed enum | OPEN |
| U9 | Delivery lifecycle | release/expiry? | Release by claimer + coordinator cancel; restores stock transactionally; timeout deferred | OPEN |
| U10 | Allocation trigger | coordinator / automatic / both | Coordinator-triggered (+dryRun) first | OPEN |
| U11 | Region/envs/budget | — | Local only until approved; budget alert before any deploy | OPEN |
| U12 | CI | GitHub Actions assumed | Verify repo host first | OPEN |
| U13 | Request/lookup keying (D2, D6) | see §0 | REQ#id partition + sparse OPENREQ index | OPEN |
| U14 | Audit hot partition (D4) | shard by day / accept | Shard by day | OPEN |
| U15 | Weather source | coordinator zone / external API / request field | Coordinator zone entry | OPEN |
| U16 | Lot selection rule | FIFO / other | FIFO then lotId | OPEN |
| U17 | Idempotency keys | include / defer | Defer; claim is already naturally idempotent-safe | OPEN |
| U18 | Real-DynamoDB concurrency run | yes / no | One approved throwaway-table run before any demo | OPEN |
| U19 | Cursor integrity (D5) | HMAC / bind to query | HMAC | OPEN |
| U20 | Shelter address visibility (D10) | public / coordinator-only | Coordinator-only | OPEN |

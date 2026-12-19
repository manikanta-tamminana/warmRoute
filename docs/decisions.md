# WarmRoute Decision Register

Authoritative. Status values: **APPROVED** (explicit owner decision), **PROPOSED** (recommended, not approved), **UNRESOLVED** (no decision). If another document disagrees with an APPROVED entry, this register wins and the disagreement is listed in §4.
"Documented" means written in the planning documents. **Nothing in this repository is implemented or tested.**
`CLAUDE.md` §8 keeps the older U/D/U-T labels; the DEC IDs below are the register's own and each row names the label it replaces.

## 1. Approved decisions

| ID | Decision | Rationale | Affected documents | Consequences / trade-offs |
|---|---|---|---|---|
| DEC-001 (U1) | Coordinator authentication uses a coordinator secret sent as `X-Coordinator-Key`, compared in constant time, from SSM (local env); fail closed if unset. | Simple; no extra AWS service. | CLAUDE.md §3, api-contract §1, aws-architecture §5 | One shared identity: coordinators are indistinguishable in audit. Manual rotation. |
| DEC-002 (U1) | Each volunteer has an individual secret token, sent as `X-Volunteer-Token` with the public `X-Volunteer-Id`; generated server-side (≥256 bits), shown once, stored only as a SHA-256 hash, compared in constant time. Header names `X-Coordinator-Key`, `X-Volunteer-Id`, `X-Volunteer-Token` are approved. | Closes impersonation; keeps audit actor meaningful. | data-model §1/§4, api-contract §1, testing-strategy §8a | Fast hash is acceptable only because tokens are high-entropy random. |
| DEC-003 (U1) | Public volunteer identifiers are separate from secret tokens; ids may appear in responses and keys, tokens and hashes never. | `claimedBy` is public. | data-model §1, api-contract §1/§4 | Each volunteer action needs id and token (one `GetItem` to authenticate). |
| DEC-004 (U3) | Single-table DynamoDB (`WarmRoute`, GSI1/GSI2). | Designed; one-query access patterns. | data-model §2, aws-architecture §3 | Coarser IAM, overloaded GSIs, harder to explain than per-entity tables. |
| DEC-005 (U2) | The urgency score is an integer. | Exact tie-breaks, hand-computable tests. | data-model §5, api-contract §4 | No floating point anywhere in scoring. |
| DEC-006 (U2) | Allocation is deterministic greedy partial fulfilment. | Simple, explainable, testable. | data-model §4/§5, api-contract §6 | Not fair: the top request of a category can take all its stock; the per-run cap can be consumed by high scorers. Documented, not mitigated. |
| DEC-007 (U8) | Exactly six categories: `FOOD`, `DRINKING_WATER`, `CLOTHING`, `BLANKETS_BEDDING`, `HEATING_SUPPLIES`, `HYGIENE_SANITATION`. | Bounded index fan-out and validation. | data-model §1, api-contract §3/§4, CLAUDE.md §8 | Names differ from the five loose examples in the earliest CLAUDE.md draft (blankets, coats, food, heaters, medicine); the approved list supersedes them (note: no medicine category exists now). Units and limits remain open. |
| DEC-008 (U4, U5) | `shared/` holds Zod schemas and TypeScript types derived from them; Zod is the validation library. | One source for frontend and backend. | CLAUDE.md §5/§8, api-contract §4 | `shared/` has no AWS SDK or I/O. Test libraries (Vitest, fast-check, Playwright) remain PROPOSED. |
| DEC-009 (U6, part) | Planning documents are committed before any worktree is unlocked. | Worktrees could not see the docs. | CLAUDE.md §5 | Done in commit `5bf59a8`; further doc commits require owner confirmation. |
| DEC-010 (U-T2) | Install SAM CLI, cfn-lint and pinned DynamoDB Local. | Needed for local validation. | aws-architecture §1, testing-strategy §1 | Done (§6). Not installed: AWS CLI, checkov. |
| DEC-011a (U2) | Scoring weights are integers that sum to 100. | Exactness. | data-model §5, api-contract §4, testing-strategy §4 | The factors and weight values are **not** approved (DEC-011). |
| DEC-012 (U1) | Supply-request creation is coordinator-only. | Closes the open-write abuse path. | api-contract §1/§3, aws-architecture §3, testing-strategy §8a | Shelters cannot self-serve. |
| DEC-013 | (merged into DEC-007; the category names are approved.) | | | |
| DEC-014 (U5) | The backend developer owns `shared/` and the shared Zod schemas. | One owner for contract-bearing code. | CLAUDE.md §5 | Frontend changes to schemas go through the backend developer. |
| DEC-015 (U1) | Donation creation is coordinator-only. | Prevents fictitious inventory. | api-contract §1/§3, data-model §4.6, testing-strategy §8a | Donors cannot self-serve; the coordinator enters donations. |
| DEC-016 (U1) | One active token per volunteer; the coordinator controls revocation and replacement. | Token loss and compromise have a remedy; no self-service recovery. | data-model §1/§4.7, api-contract §1/§3, testing-strategy §8a | Replacement exposes the new token once to the coordinator. Endpoint shapes are DEC-019 (PROPOSED). |
| DEC-017 (U6) | Four worktree responsibilities (`backend` → `backend/` and `shared/`; `frontend` → `frontend/`; `aws` → `infra/`; `testing` → `tests/`) and a sequential merge process (one branch into `main` at a time, after owner review). | Matches folder ownership and avoids concurrent merges. | CLAUDE.md §5 | The merge **order** and unlock timing are not approved (DEC-023). |
| DEC-018 | `docs/architecture-review.md` is rewritten as the reconciled v3 review. | The old file was stale and its numbering collided with CLAUDE.md. | architecture-review.md | Done in the working tree; commit awaits owner confirmation. |

## 2. Unresolved and proposed decisions

| ID | Question | Status | Notes / recommendation | Blocks |
|---|---|---|---|---|
| DEC-011 (U2) | Scoring factors; each integer weight value (summing to 100); normalization and rounding; caps; whether weather is a factor and how a missing weather value is treated; need ordering of the six categories; whether a wait factor exists | UNRESOLVED | The v2 draft's candidate (need 30, shortfall 20, occupancy 20, weather 20, wait 10; floor division; caps 200 occupants and 48 h) is **not approved** and was removed from the data model. Owner supplies or approves a formula. The `weatherSeverity` request field exists only as a proposal. | Scoring, allocation ranking, tests with concrete values |
| DEC-019 | Token replace/revoke endpoints: `POST /v1/volunteers/{id}/token` (replace) and `DELETE /v1/volunteers/{id}/token` (revoke) | PROPOSED | Semantics are approved (DEC-016); only the shapes are proposed. | Those two routes |
| DEC-020 | `skipped[].reason` vocabulary for allocation runs (`INSUFFICIENT_INVENTORY`, `REQUEST_NOT_ALLOCATABLE`) | PROPOSED | Replaces the two HTTP 409 codes no endpoint returned. | Run response schema |
| DEC-021 (D4/U-T1) | Lambda runtime and local Node pin | UNRESOLVED | Machine has Node v26.15.0 (non-LTS). SAM CLI 1.175.0 lists nodejs24.x and nodejs26.x for `sam init`; that is not proof Lambda supports them. Verify before pinning (22 or 24 likely). | `.nvmrc`, template runtime |
| DEC-022 | Authorization of `POST /donors` (currently public) | UNRESOLVED | Harmless to inventory now that donations are coordinator-only, but it is public PII intake. | Donor endpoint |
| DEC-023 (U6, rest) | Merge order, when to unlock worktrees, whether `.claude/agents/` is committed | UNRESOLVED | The four worktree locks are held by live `claude --worktree …` processes (§5). | Unlocking |
| U7, U9–U13 | Geography; release endpoint and expiry; allocation trigger; region/budget/account; CI; cancellation | As in CLAUDE.md §8 | Unchanged. | See CLAUDE.md |
| D3 | Five grouped Lambda functions | UNRESOLVED | Needs backend agreement. | Handler layout |
| Limits | String/quantity limits, units, 25-allocation cap, lot order and request tie-break keys | PROPOSED | | Validation schemas |
| Data-model gaps | Donor-existence check in the donation transaction; depleted lots staying in `INVCAT#` (a compare-and-set lot update could remove index keys atomically); unused `ALLOCLOT#` index; PII copied by projection ALL; no shelter `occupants` update; `TASKVOL#` history after delivery; fate of a revoked volunteer's claimed tasks; no volunteer lookup endpoint; unfiltered list behaviour; multi-category inventory pagination; cursor mechanism (structural vs HMAC); `GET /tasks/{id}`; real-DynamoDB concurrency run | UNRESOLVED | Listed in data-model §9 and api-contract §9. | Varies |

## 3. Security and allocation requirements: documentation check

"Specified" means written in the planning documents; none of it is implemented or tested.

| Requirement | Where | Status |
|---|---|---|
| Coordinator-only: shelter registration, donation creation, request creation, allocation run, token replace/revoke, audit, dashboard, contact fields | api-contract §1/§3 | Specified |
| Individual volunteer tokens, one active, SHA-256 hashed, shown once | data-model §1/§4.7, api-contract §1 | Specified |
| Revoke/replace takes effect atomically, including against an in-flight claim | data-model §4.1 (ConditionCheck `tokenHash = :presentedHash`), §4.7 | Specified |
| No response, log or audit payload exposes a token, hash or secret | api-contract §1/§4, data-model §6 | Specified |
| Donation creation cannot create fictitious inventory | api-contract §1/§3 (coordinator-only) | Specified |
| Claim cannot regress IN_TRANSIT/DELIVERED; repeat claim is a read-only 200 | data-model §4.1, api-contract §6a | Specified |
| Competing claims: conditional write, per-item cancellation mapping, retry ≤3 then 503 | data-model §4.1 | Specified; `TransactionConflict` cannot be proven on DynamoDB Local |
| Distinct 401 / 404 / 409 (403 for non-claimer) | api-contract §6a | Specified |
| No oversell; deterministic order; fairness limits | data-model §4/§5, api-contract §6 | Specified; the ordering keys are PROPOSED |
| Scoring formula | | **UNRESOLVED (DEC-011)** |

## 4. Contradictions and inconsistencies

Resolved in the working tree in freeze step 2 (pending commit): the stale `architecture-review.md` (rewritten); "tenants" wording in CLAUDE.md §6 and testing-strategy; v1 testing terminology (Idempotency-Key cases, one-audit-event-per-mutation counts, bare volunteer-id authorization); unused HTTP error codes (`REQUEST_NOT_ALLOCATABLE`, `INSUFFICIENT_INVENTORY` moved to `skipped[].reason`, DEC-020); category names; request/donation authorization wording.

Still open:
1. The scoring components named in older text (need, shortfall, occupancy, weather, wait) survive only in this register's DEC-011 note and in historical lists in testing-strategy §9; none is binding.
2. testing-strategy §9 keeps the original v1 contradiction and gap lists as history; they are marked as superseded by the v4 documents.
3. aws-architecture §10 describes v1 design issues and uses the older "proposal" wording for request creation; the approved state is in api-contract.
4. Tests (random-port DynamoDB Local) and infra (fixed Compose container) use different DynamoDB Local setups; unification is open.
5. The `weatherSeverity` field, its 0–10 range and the API limit line were removed or marked unresolved; any code that assumed them must wait for DEC-011.

## 5. Repository and worktree state (inspected 2026-12-17)

`main` = `5bf59a87956af625c93fc88b8e2a1a785df2686e` (one commit ahead of `origin/main` = `dbedc25…`; not pushed). Each of `worktree-aws`, `worktree-backend`, `worktree-frontend`, `worktree-testing` is at `dbedc25…`, clean, zero commits ahead of `main`, one behind, an ancestor of `main`, and **locked with the reason "claude session <name> (pid …)"**; the four recorded processes (`claude --worktree aws|backend|frontend|testing`) were running when checked.

## 6. Tooling record (DEC-010)

macOS 27.2.1 arm64; Node v26.15.0; npm 11.21.3; OpenJDK 21.0.11; Docker 29.10.2 (engine running); Homebrew 7.0.21; Python 3.13.7. Installed: AWS SAM CLI **1.175.0**, cfn-lint **1.63.0**, image `amazon/dynamodb-local:3.3.2` digest `sha256:6ada631ec7aa5fc83446855eb17233e3dad184fec47477e8140c6c569cfe0c86`. Homebrew also installed `python@3.15` as a dependency. One smoke start of the container answered HTTP locally, then was stopped. No AWS access was made. No application tests exist or were run.

## 7. Engineering decisions made during autonomous MVP completion (2026-12-19)
These were **not** approved by the owner; the owner authorised autonomous completion and these are recorded so they can be reviewed or reversed. They are engineering defaults, not owner approvals.

| ID | Previous status | Engineering decision | Rationale | Consequences |
|---|---|---|---|---|
| DEC-024 (resolves DEC-011 for the MVP) | UNRESOLVED; formula proposed and reviewed, not approved | `S = floor((30N + 25D + 25O + 20W)/100)`; N: LOW 25, MEDIUM 50, HIGH 75, CRITICAL 100; D = floor(shortfall×100/requested); O = min(100, floor(occupants×100/capacity)); W = min(100, floor(min(elapsed,48h)×100/48h)). Integer-only arithmetic (elapsed in ms); one floor on the weighted sum; one captured UTC instant per run; missing/invalid occupancy or capacity is rejected (request skipped as `INVALID_SCORING_INPUT`), never treated as 0. No weather input. Version string `v1-engineering-default` is stored on every allocation. | Satisfies DEC-005/011a (integer, weights sum to 100), explainable per factor, hand-checkable, covers severity, need, crowding and starvation (wait). | Replaces the proposed `weatherSeverity` field with `severity` (LOW..CRITICAL) on requests. Greedy allocation starvation remains a documented trade-off: waiting time (20%) is the only mitigation. Weights can change by bumping the version. |
| DEC-025 (resolves DEC-022) | UNRESOLVED | `POST /donors` and `GET /donors` are coordinator-only. | Donations are coordinator-entered, so public donor intake only adds PII/spam surface. | Contract change from "public" to 🔒. |
| DEC-026 (resolves DEC-021) | UNRESOLVED | Lambda runtime `nodejs22.x`, `.nvmrc` 22, root `engines >=22`. Dev machine runs Node 26; tests and the SAM Lambda containers run fine. | Node 22 is a known Lambda LTS runtime. | Not verified on real AWS. |
| DEC-027 | open data-model gaps | Unfiltered `GET /inventory` returns the first page of each category merged (no cursor); unfiltered `GET /requests` and `GET /tasks` merge the first page of each status (no cursor). | Keeps every query on an index; frontend follows with filters. | Large unfiltered lists are truncated to `limit` items. |
| DEC-028 | open gap | `TASKVOL#` (GSI2) is kept after delivery so a volunteer's delivery history is queryable; removed only by release. | "See delivery history" requirement. | GSI2 partition per volunteer grows with history. |
| DEC-029 | open gap | A revoked volunteer's already-claimed tasks stay claimed (not auto-released); coordinator replaces the token to let them continue. | Simplest safe behaviour; no automatic state changes. | Stuck tasks need a token replacement. |
| DEC-030 | DEC-017/023 unresolved | Work was done on branch `feature/mvp-implementation` in the main checkout. The four locked worktrees (`worktree-*`, still at `dbedc25`, clean) were not touched, reset or merged. | Their locks belong to other Claude sessions; resetting them risks lost work. | Merge to `main` and worktree retirement remain owner actions. |
| DEC-031 | D3 unresolved | Five grouped Lambda functions (read, intake, allocation, tasks, admin) sharing one router with a route-group filter; bundled by esbuild (`backend/scripts/bundle.mjs`) to `infra/.bundle/`, then packaged by SAM. | Different IAM per group; one codebase. `sam build` esbuild method could not resolve the workspace package, so bundling is explicit. | `.bundle/` is a build artefact (git-ignored). |
| DEC-032 | | Additional endpoints beyond the draft contract: `PATCH /shelters/{id}`, `GET /tasks/{id}`, `GET /volunteers`, `GET /donors`, `GET /inventory/summary`, `GET /allocations/runs`. | Needed by the required UI (occupancy updates, volunteer admin, run history, inventory by category). | Listed in docs/api-contract.md §10. |
| DEC-033 | | Allocation runs are recorded as `RUN#<id>` items (GSI1 `RUNS`) with allocations, totals and skipped reasons. | Allocation history page. | Item size bounded (≤25 allocations, ≤100 skipped). |
| DEC-034 | | `X-Coordinator-Key` on Lambda: env `COORDINATOR_KEY` (local) else SSM SecureString named by `COORDINATOR_KEY_PARAM`; fail closed on any failure. | DEC-001. | SSM path untested on real AWS. |
| DEC-035 | U13 (cancellation, no endpoints) and DEC-029 | Add `POST /requests/{id}/cancel` (OPEN, nothing allocated) and `POST /tasks/{id}/unassign` (coordinator recovery). Cancelling allocated requests remains unsupported (would require returning inventory). | Requests must be manageable; stuck claims need a recovery path. | Engineering decision, not owner-approved. Unassign clears the previous volunteer's GSI2 history entry for that task. |
| DEC-036 | | Invalid transitions are rejected (409/403) and logged as structured request logs, but not written as audit events. | Audit records committed state changes only (I6); failed attempts would let anyone spam the audit table. | Rejected attempts are visible in CloudWatch/server logs only. |
| DEC-037 | DEC-027 | Pagination limits of unfiltered lists and bounded dashboard scans (500/query) are retained; the UI states when the dashboard is truncated. | Fits the MVP data volume; avoids counter items (hot-item/transaction conflicts). | Documented in PROJECT_STATE. |
| DEC-038 | | (Superseded by DEC-040 for zod and react-router.) Advisories found by `npm audit` were risk-assessed during the test phase. | Do not rewrite working code without a demonstrated defect; mitigations (64 KB body cap, 20-item arrays, static navigation targets, localhost-only dev servers) were verified. | Owner may schedule the upgrades; recorded in docs/test-report.md §4. |
| DEC-039 | | DELIVERED retries up to 10 times with jittered backoff (other task transitions keep 3). | Test phase showed a 503 for 1 of 6 simultaneous deliveries of one request (compare-and-set on `quantityDelivered`). | Still bounded; after 10 attempts the API returns 503. |
| DEC-040 | DEC-038 | Upgrade zod 3 → 4.6.7 and react-router-dom 6 → 7.18.8 at the owner's request. No source changes were required; all tests re-run green. | Clears all production `npm audit` advisories. | Dev-tooling advisories (vite/vitest/esbuild) remain; bundle grew from 276 kB to 326 kB. |

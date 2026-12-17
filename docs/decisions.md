# WarmRoute Decision Register

Authoritative. Status values: **APPROVED** (explicit owner decision), **PROPOSED** (recommended, not approved), **UNRESOLVED** (no decision). If another document disagrees with an APPROVED entry, this register wins and the disagreement is listed in §3.
"Documented" means written in the planning documents. **Nothing in this repository is implemented or tested.**
Mapping to older IDs: `CLAUDE.md` §8 uses U1–U13 plus D/U-T items; the DEC IDs below are the register's own.

## 1. Approved decisions

| ID | Decision | Status | Rationale | Affected documents | Consequences / trade-offs |
|---|---|---|---|---|---|
| DEC-001 (U1) | Coordinator authentication uses a coordinator secret (`X-Coordinator-Key`), constant-time compare, from SSM (local env), fail closed if unset. | APPROVED | Simple, no extra AWS service, fits "no complex auth". | CLAUDE.md §3/§8, api-contract §1, aws-architecture §5 | One shared identity: coordinators are indistinguishable in audit. Secret leak = full coordinator access; rotation is manual. |
| DEC-002 (U1) | Each volunteer has an individual secret token, generated server-side (≥256 bits), shown once, stored only as a SHA-256 hash, compared in constant time. | APPROVED | Closes impersonation via guessable/public ids; keeps audit actor meaningful. | data-model §1/§4.1/§6, api-contract §1/§3, testing-strategy §8a | No password recovery: a lost token needs re-registration or a rotation mechanism (DEC-016, UNRESOLVED). Fast hash is acceptable only because tokens are high-entropy random. **Header names `X-Volunteer-Id` + `X-Volunteer-Token` are PROPOSED**, not approved. |
| DEC-003 (U1) | Public volunteer identifiers are separate from secret tokens; ids may appear in responses and keys, tokens/hashes never. | APPROVED | `claimedBy` is exposed by public task lists; it must not be a credential. | data-model §1, api-contract §1/§4 | Every volunteer action sends both id and token (one `GetItem` to authenticate). |
| DEC-004 (U3) | Retain the single-table DynamoDB design (`WarmRoute`, GSI1/GSI2). | APPROVED | Already designed; one-query access patterns; one table in IaC. | data-model §2, aws-architecture §3, CLAUDE.md §8 | Coarser IAM (cannot restrict per entity without `LeadingKeys`), overloaded GSIs need careful key discipline, harder to explain than per-entity tables. |
| DEC-005 (U2) | Urgency score is an integer. | APPROVED | Deterministic tie-breaks and hand-computable tests; no float drift. | data-model §5, api-contract §4/§6, CLAUDE.md §6, testing-strategy §8a | Weights become integers summing to 100; floor division is the *proposed* rounding rule (not separately approved). Score range 0..10000. |
| DEC-006 (U2) | Allocation is deterministic greedy partial fulfilment. | APPROVED | Simple, explainable, testable. | data-model §4/§5, api-contract §6 | Not fair: the top-scoring request can take all stock of a category and starve lower ones; the 25-per-run cap can be consumed by high scorers. Documented, not mitigated. |
| DEC-007 (U8) | Exactly six fixed supply categories. | APPROVED (count only) | Bounded index fan-out and validation. | data-model §1/§5, api-contract §3/§4 | **The six names are not documented anywhere** (see DEC-013). Need map, validation enum and inventory queries depend on them. |
| DEC-008 (U4, U5) | A shared package (`shared/`) holds Zod schemas and TypeScript types derived from them. Zod is therefore adopted for validation. | APPROVED | One source of validation and types for frontend and backend. | CLAUDE.md §5/§8, api-contract §4 | `shared/` must stay free of AWS SDK and I/O. The API contract stays the source of truth; schemas must match it. Test libraries remain PROPOSED (Vitest, fast-check, Playwright). |
| DEC-009 (U6, part) | Planning documents are committed before any development worktree is unlocked. | APPROVED | Worktrees currently cannot see the docs. | CLAUDE.md §5 | Worktrees stay locked after the commit until the owner approves. Mapping and merge flow remain open. |
| DEC-010 (U-T2) | Install SAM CLI, cfn-lint and pinned DynamoDB Local after inspecting the environment. | APPROVED | Needed for local validation and DB tests. | aws-architecture §1, testing-strategy §1 | Installed 2026-12-17 (§4). Homebrew also pulled `python@3.15` as a dependency. Not installed: AWS CLI, checkov, pipx. |

## 2. Proposed and unresolved decisions

| ID | Decision | Status | Recommendation / implication | Blocks implementation? |
|---|---|---|---|---|
| DEC-011 (U2) | Factors, integer weights 30/20/20/20/10, caps (200 occupants, 2880 min), need map, floor rounding, FIFO lot order | PROPOSED | Accept; the need map needs DEC-013. | Scoring code/tests |
| DEC-012 (U1) | Supply requests are created only by the coordinator | PROPOSED | Closes the open-write abuse path; shelters cannot self-serve. | Request endpoint |
| DEC-013 (U8) | The six category names, units, limits | UNRESOLVED | The earlier CLAUDE.md draft listed only five examples ("blankets, coats, food, heaters, medicine…"); no sixth exists. I did not invent names. | Validation, scoring, inventory queries |
| DEC-014 | Owner and rules for `shared/` | PROPOSED | Backend/frontend developer; no AWS SDK. | Scaffolding |
| DEC-015 | How donation creation is authorized so unauthenticated users cannot create fictitious inventory | UNRESOLVED | Options: coordinator-only entry; donor token plus coordinator confirmation before lots become allocatable. The current contract row is marked unresolved. | `POST /donations`, allocation trust |
| DEC-016 | Volunteer token loss, rotation, revocation | UNRESOLVED | Needed before real use; not needed for a demo. | No |
| U6 (rest) | Worktree ↔ folder mapping and merge flow | UNRESOLVED | | Unlocking worktrees |
| U7, U9, U10, U11, U12, U13 | Geography; release endpoint/expiry; allocation trigger; region/budget/account; CI; cancellation | UNRESOLVED/PROPOSED as in CLAUDE.md §8 | Unchanged by this step. | U9 touches the task model |
| D3, D4/U-T1 | Five grouped functions; Lambda runtime vs Node 26 | UNRESOLVED | Pin Node (22 or 24, verify support). | Handler layout, template |
| Other | Cursor mechanism, unfiltered list behaviour, multi-category pagination, `GET /tasks/{id}`, lot-index depletion, unused index `ALLOCLOT#`, PII in index projections, shelter `occupants` update, donor-existence check, unused error codes, real-DynamoDB concurrency run | UNRESOLVED | Listed in data-model §9 and api-contract §9. | Varies |

## 3. Contradictions and inconsistencies (not silently reconciled)

1. **`docs/architecture-review.md` is stale and its replacement is NOT approved.** It was not modified. Known inconsistencies: it predates data-model/api-contract v2 and v3 (its defects D1, D2, D4, D8 are already addressed there); it numbers U13–U20 differently from `CLAUDE.md` (its U13 is request keying, CLAUDE.md's U13 is cancellation); it states AWS and testing reports were not reconciled, which is no longer true; it recommends HMAC cursors and sparse inventory indexes, which v2 does not adopt; it presents the volunteer credential options as open, which DEC-002/003 now settle. Owner must decide: retire, rewrite or keep as history.
2. **Category names**: DEC-007 fixes the count, but no document lists names (DEC-013).
3. **`CLAUDE.md` §6** and testing-strategy §9 mention "tenants"; no tenants exist. Wording left unchanged.
4. **testing-strategy §4/§9** still carries v1 wording (AL-13, CC-08 idempotency; one-audit-event counts; "volunteer A cannot progress B's task" via id only). §8a adds the v3 requirements but did not rewrite the old case lists.
5. **api-contract** lists error codes no endpoint returns (`REQUEST_NOT_ALLOCATABLE`, `INSUFFICIENT_INVENTORY`).
6. **Header names** for the volunteer token are proposed but already written into the contract and CORS list; if the owner rejects them they must change in api-contract §1/§2, aws-architecture §3, testing-strategy §8a.
7. **aws-architecture §5** (earlier text) says the coordinator key is the only secret; volunteer token hashes are stored in DynamoDB, not SSM (clarified in §5).
8. **Test vs infra DynamoDB Local**: tests use a random port, infra Compose uses a fixed container name; not unified.

## 4. Security and allocation requirements: documentation check

"Specified" = written in the planning documents. None is implemented or tested.

| Requirement | Where | Status |
|---|---|---|
| Coordinator-only sensitive operations | api-contract §1/§3 | Specified |
| Individual volunteer tokens, hashed | data-model §1, api-contract §1 | Specified |
| No public response exposes secrets or credential-equivalents | api-contract §1/§3/§4, data-model §6 | Specified |
| Donation creation cannot create fictitious inventory | api-contract §1 | **UNRESOLVED (DEC-015)**: stated as a requirement, mechanism missing |
| Claim cannot regress IN_TRANSIT/DELIVERED | data-model §4.1 (condition `status = OPEN` only) | Specified (fixes the earlier `OR claimedBy` flaw) |
| Repeat claim is read-only idempotent | data-model §4.1, api-contract §6a | Specified |
| Competing-claim conditional write and conflict handling | data-model §4.1 (CancellationReasons mapping, retry ≤3, 503) | Specified; `TransactionConflict` not provable on DynamoDB Local |
| Distinct errors: 401 / 404 / 409 (403 for non-claimer) | api-contract §6a | Specified |
| Allocation cannot oversell | data-model §4.4, §5 | Specified |
| Deterministic ordering and tie-break | data-model §5, api-contract §6 | Specified |
| Greedy fairness limits | data-model §5, api-contract §6 | Specified |

## 5. Tooling record (DEC-010, evidence from commands run 2026-12-17)

Environment: macOS 27.2.1 (build 26B131), arm64; Node v26.15.0 (non-LTS), npm 11.21.3; OpenJDK 21.0.11; Docker CLI 29.10.2, Docker Desktop engine running (aarch64); Homebrew 7.0.21; Python 3.13.7.
Absent before: AWS CLI, SAM CLI, cfn-lint, pipx, any DynamoDB Local image.
Installed: AWS SAM CLI **1.175.0** (`sam --version`), cfn-lint **1.63.0** (`cfn-lint --version`), image `amazon/dynamodb-local:3.3.2` digest `sha256:6ada631ec7aa5fc83446855eb17233e3dad184fec47477e8140c6c569cfe0c86` (chosen as the newest non-`latest` tag on Docker Hub). One smoke start of the container on 127.0.0.1:8765 responded over HTTP (bare GET 400), then it was stopped. No AWS credentials were requested or used; no AWS connection was made.

# WarmRoute Architecture Review (reconciled v3)

> Replaces the earlier review (approved rewrite, DEC-018). This is a review, not a source of truth: decisions live in `docs/decisions.md`, keys and operations in `docs/data-model.md`, endpoints in `docs/api-contract.md`. Everything below describes **documented design**; nothing is implemented or tested. Historical findings keep their substance; the old finding and decision numbering is retired. Cost figures are deliberately not repeated here (see `docs/aws-architecture.md` §7; they are unverified estimates).

## 1. Findings carried forward from earlier reviews

| Finding | Status now | Where |
|---|---|---|
| DynamoDB conditions cannot do arithmetic (`quantityAllocated + :q <= quantityRequested` is invalid) | Resolved in design: lot uses `ADD` with `quantityAvailable >= :q`; request uses compare-and-set on its expected `quantityAllocated` | data-model §4.4 |
| Request not addressable by id (keyed under shelter) | Resolved: `REQ#<id>/META`, shelter via GSI2 | data-model §2/§3 |
| Hot single-partition audit index | Resolved: per-day buckets (`AUDITDAY#`) | data-model §2 |
| Claim lacked volunteer check and idempotency; the `OR claimedBy` condition could regress IN_TRANSIT/DELIVERED to CLAIMED | Resolved: condition is `status = OPEN` only; repeat claim is a read-only 200; volunteer check is the token-hash ConditionCheck | data-model §4.1 |
| Public `claimedBy` leaked the volunteer credential | Resolved: public volunteer id separate from a hashed secret token | data-model §1, api-contract §1 |
| Anonymous writes (requests, donations) allowed fake demand and fake stock | Resolved: both coordinator-only | api-contract §1/§3 |
| Transaction cancellations must not all map to 409 | Specified: per-item `CancellationReasons`, retry ≤3, then 503 | data-model §4.1 |
| Cursor forgeability | Rule specified (opaque, bound to query, tampering → 400); mechanism open | api-contract §2, decisions §2 |
| Floats in scoring | Resolved: integer score, integer weights summing to 100 | data-model §5 |
| Unused HTTP error codes | Resolved: moved to `skipped[].reason` (proposed vocabulary) | api-contract §3, decisions DEC-020 |
| Review/doc numbering collisions, "tenants" wording, v1 testing terms | Resolved in this step | decisions §4 |

## 2. Review by topic

### Authentication and authorization
Two roles. Coordinators share one secret (`X-Coordinator-Key`), so audit cannot tell coordinators apart; that is a stated limitation. Volunteers authenticate with a public id plus an individual secret token (`X-Volunteer-Id`, `X-Volunteer-Token`); the token is shown once, stored only as a SHA-256 hash, one active token per volunteer, replaced or revoked by the coordinator. Residual risks: the coordinator secret is held by a browser client when the coordinator UI is used (must stay in memory, never persisted or bundled); a replacement token is visible to the coordinator; registration (`POST /volunteers`) and `POST /donors` are public and spam-exposed (throttling and size limits only); the fate of a revoked volunteer's claimed tasks is undecided. Cognito was considered and not adopted (no login requirement; no local emulation); it remains the upgrade path if this became a real product.

### Single table versus several tables
Atomicity is identical either way (transactions span tables). Single table gives one-query reads for request plus allocations and keeps one table in IaC; the costs are overloaded generic GSIs, key-prefix discipline, and coarse IAM (no per-entity restriction without `LeadingKeys`). Approved as single table. The accepted trade-offs must be defensible by the owner: an extra entity or access pattern means a key redesign, not just a new table.

### Allocation and claims
Each allocation is one transaction (about eight items: lot, request, allocation, task, audit puts), conditional on lot stock and the request's expected state; a lost race rolls back everything and is retried or skipped. A run is a sequence of independent transactions, capped (proposed 25), so it may be partial. Claim: conditional on `status = OPEN`, with a transactional audit event and atomic token check. Sibling-task deliveries contend on one request item (compare-and-set); retries cover it. DynamoDB Local cannot reproduce real `TransactionConflict` behaviour, so local tests prove condition correctness, not production contention; a one-off real-table run needs explicit approval and is not scheduled.

### Index design
Overloaded GSI1 (statuses, categories, shelters, audit days) and GSI2 (requests by shelter, tasks by volunteer), projection ALL, on-demand billing. Indexes are eventually consistent on real DynamoDB; correctness never depends on them because writes are decided by conditions on base-table items. Open: depleted lots stay in the inventory index and lengthen allocation queries; one index entry type has no consumer; projection ALL copies PII into indexes; multi-category inventory pagination is unspecified.

### Urgency scoring and allocation order
Approved: integer score, integer weights summing to 100, deterministic greedy partial fulfilment. **Not decided:** the factors, weight values, normalization, rounding, caps, weather treatment (including a missing value) and the need ordering of the six categories (`docs/decisions.md` DEC-011). Determinism requires a total order (score desc, then `createdAt`, then `requestId`; lots by `createdAt`, then `lotId`; the exact keys are proposed) and an injected single clock per run. Fairness limitation: greedy allocation lets the top request in a category consume all its stock and the per-run cap.

### API and schema consistency
Every documented endpoint maps to a key or index; list endpoints allow one filter at a time so each query hits one index. Gaps: unfiltered list behaviour, `GET /tasks/{id}`, volunteer lookup for coordinators, donor-existence check in the donation transaction, shelter `occupants` updates, and the shape of the two token endpoints. Shared Zod schemas in `shared/` must be derived to match the contract; a drift test is planned, not written.

### Testing and isolation
Planned pyramid (unit, repository integration against DynamoDB Local, handler-level API, small `sam local` smoke, concurrency with a negative control, security, e2e). Isolation: per-file test tables with random names, guards that refuse any non-local endpoint, injected clock and id generator. No test, `tests/` folder or report exists. Concrete scoring expectations cannot be written until DEC-011 is decided.

### AWS and local development
Planned only: HTTP API, five grouped Lambda functions, DynamoDB on-demand, SSM SecureString for the coordinator secret, CloudWatch alarms, no VPC/WAF/Cognito. Local: Docker, SAM CLI 1.175.0, cfn-lint 1.63.0 and the pinned DynamoDB Local image are installed; no `template.yaml` exists, so nothing has been validated. The Lambda runtime and local Node pin are unresolved (DEC-021).

## 3. Open risks (summary)
Scoring formula undecided; runtime undecided; real contention unproven locally; public spam surfaces (volunteer and donor registration); shared coordinator identity; worktree locks held by running sessions; data-model gaps listed in `docs/decisions.md` §2.

# WarmRoute Data Model (DRAFT v4: owner decisions through freeze step 2 applied; see docs/decisions.md)

Revised after the AWS and testing reviews. Changes from v1 are listed in §8. Database: Amazon DynamoDB via AWS SDK v3 (`@aws-sdk/lib-dynamodb`). Local: DynamoDB Local. Single source of truth for keys: this file; `infra/template.yaml` and `tests/` must derive from it (a test fails on drift).

## 1. Entities and fields
All IDs are ULIDs generated server-side. Timestamps are ISO-8601 UTC from an injected `now()` clock. Quantities are positive integers.

| Entity | Fields |
|---|---|
| Donor | donorId, name, contact (PII), createdAt |
| Donation | donationId, donorId, createdAt |
| InventoryLot | lotId, donationId, donorId, category, unit, quantityTotal, quantityAvailable, createdAt |
| Shelter | shelterId, name, address, capacity, occupants, contact (PII), createdAt |
| SupplyRequest | requestId, shelterId, category, quantityRequested, quantityAllocated, quantityDelivered, status, weatherSeverity? (field, range and missing-value treatment UNRESOLVED, DEC-011), note?, createdAt |
| Allocation | allocationId, requestId, lotId, shelterId, category, quantity, score (integer), scoreBreakdown, scoringConfigVersion, createdAt |
| DeliveryTask | taskId, allocationId, requestId, shelterId, lotId, category, quantity, status, claimedBy, claimedAt, deliveredAt, createdAt |
| Volunteer | volunteerId (public identifier), name, contact (PII), tokenHash (present only while a token is active; never returned or logged), tokenUpdatedAt, createdAt |
| AuditEvent | eventId, correlationId, entityType, entityId, action, actor, summary (no PII), ts |

`category` is one of exactly six fixed values (DEC-007): `FOOD`, `DRINKING_WATER`, `CLOTHING`, `BLANKETS_BEDDING`, `HEATING_SUPPLIES`, `HYGIENE_SANITATION`. `volunteerId` is a public identifier and appears in task responses and keys; it grants nothing. **One active token per volunteer:** the token is generated server-side (≥256 bits, CSPRNG), returned once, and only its SHA-256 hash is stored in `tokenHash` (a high-entropy random token needs no slow hash; compared in constant time). A volunteer item with no `tokenHash` has no active token (revoked). `tokenHash` is never projected into a response.

API field `quantity` maps to `quantityRequested` (requests) and `quantityTotal` (donation items). Entities have no `version` attribute; every guard is a condition on a real field.

Status graphs:
- SupplyRequest: `OPEN → PARTIALLY_ALLOCATED → ALLOCATED → FULFILLED` (FULFILLED when `quantityDelivered == quantityRequested`); `CANCELLED` exists but has no endpoint yet (U13).
- DeliveryTask: `OPEN → CLAIMED → IN_TRANSIT → DELIVERED`; `CLAIMED → OPEN` via release (proposed, U9); `CANCELLED` has no endpoint yet (U13).

## 2. Table: single table `WarmRoute` (APPROVED, DEC-004)
Keys `PK`,`SK` (S). `GSI1PK/GSI1SK`, `GSI2PK/GSI2SK` (S), projection ALL. PAY_PER_REQUEST. No `version` attributes. Index key prefixes are deliberately different from table-key prefixes to avoid confusion.

| Item | PK | SK | GSI1 (PK / SK) | GSI2 (PK / SK) |
|---|---|---|---|---|
| Donor | `DONOR#<id>` | `META` | – | – |
| Donation | `DONOR#<id>` | `DON#<donationId>` | – | – |
| Shelter | `SHELTER#<id>` | `META` | `SHELTERS` / `<name>#<id>` | – |
| SupplyRequest | `REQ#<requestId>` | `META` | `REQSTATUS#<status>` / `<createdAt>#<requestId>` | `REQSHELTER#<shelterId>` / `<createdAt>#<requestId>` |
| InventoryLot | `LOT#<lotId>` | `META` | `INVCAT#<category>` / `<createdAt>#<lotId>` | – |
| Allocation | `REQ#<requestId>` | `ALLOC#<allocationId>` | `ALLOCLOT#<lotId>` / `<allocationId>` | – |
| DeliveryTask | `TASK#<taskId>` | `META` | `TASKSTATUS#<status>` / `<createdAt>#<taskId>` | `TASKVOL#<volunteerId>` / `<claimedAt>#<taskId>` (only while claimed/active; sparse) |
| Volunteer | `VOL#<id>` | `META` | – | – |
| AuditEvent | `AUDIT#<entityType>#<entityId>` | `<ts>#<eventId>` | `AUDITDAY#<yyyy-mm-dd>` / `<ts>#<eventId>` | – |

Inventory lots stay in `INVCAT#` even at quantity 0 (an update expression cannot atomically drop index keys on reaching zero); listing available stock uses a filter on `quantityAvailable > 0`. Audit events are bucketed per day to avoid a single hot index partition. Any id placed in a key must first pass strict ULID validation, so a crafted id cannot address another item type.

## 3. Access patterns
| # | Pattern | Query |
|---|---|---|
| A1 | Active requests | GSI1 `REQSTATUS#OPEN` and `REQSTATUS#PARTIALLY_ALLOCATED` (two queries, merged); urgency is computed at read/run time, not stored in keys |
| A2 | Requests for a shelter | GSI2 `REQSHELTER#<id>` |
| A3 | Request by id | GetItem `REQ#id/META` (consistent) |
| A4 | Available inventory by category | GSI1 `INVCAT#<category>` + filter `quantityAvailable > 0` (pages may be short; client follows `nextCursor`). No all-categories index: all-lots listing queries each category of the fixed enum (U8) |
| A5 | Open delivery tasks | GSI1 `TASKSTATUS#OPEN` |
| A6 | Tasks claimed by a volunteer | GSI2 `TASKVOL#<id>` |
| A7 | Allocations for a request | Query PK=`REQ#id`, SK begins_with `ALLOC#` |
| A8 | Audit history of an entity | Query PK=`AUDIT#type#id` |
| A9 | Recent audit feed | GSI1 `AUDITDAY#<today>` (then previous day if short), descending |
| A10 | Dashboard | Bounded queries over A1, A4, A5 and A9 (counts capped, e.g. first 500); no counter items (they would create hot items and transaction conflicts) |

Index reads are eventually consistent on real DynamoDB. Correctness never depends on them: every write is decided by conditions on the base-table item, and the allocation run re-reads each item with a consistent GetItem before writing.

## 4. Atomic operations
Every multi-item write is one `TransactWriteItems` (limit 100 items, 4 MB). All carry a shared `correlationId` on the audit events.

1. **Claim task** — authentication first: consistent `GetItem VOL#id`, constant-time compare of `SHA-256(token)` with `tokenHash` (unknown id and wrong token are indistinguishable → `401`). Then a consistent `GetItem TASK#id`:
   - missing → `404 NOT_FOUND`;
   - status `CLAIMED`/`IN_TRANSIT`/`DELIVERED` and `claimedBy` = caller → `200` with the current task, **no write, no audit event** (read-only idempotent repeat; status can never regress);
   - status `OPEN` → `TransactWriteItems` (3 items): ConditionCheck `VOL#id` `tokenHash = :presentedHash` (a token revoked or replaced after authentication fails atomically); Update task `SET status=CLAIMED, claimedBy=:v, claimedAt=:now, GSI1PK=TASKSTATUS#CLAIMED, GSI2PK=TASKVOL#v, GSI2SK=…` with condition **`status = :open` only**; Put audit event;
   - any other state (claimed by someone else, or `CANCELLED`) → `409` (`TASK_ALREADY_CLAIMED`, or `INVALID_STATE_TRANSITION` for `CANCELLED`).
   If the transaction is cancelled, inspect `CancellationReasons` by item index (request `ReturnValuesOnConditionCheckFailure: ALL_OLD`): `ConditionalCheckFailed` on the task → re-evaluate the returned item (same caller already claimed → `200` read-only, otherwise `409 TASK_ALREADY_CLAIMED`); on the volunteer check → `401` (token no longer active); `TransactionConflict` → retry up to 3 times, then `503 TEMPORARILY_UNAVAILABLE`. Cancellations are never blanket-mapped to `409`. Exactly one concurrent claimer commits; DynamoDB Local cannot prove the `TransactionConflict` path (testing-strategy §5).
2. **Release task** (proposed, U9) — condition `status = CLAIMED AND claimedBy = :v`; sets OPEN, clears claim and GSI2 keys; audit put.
3. **Advance status** — condition `claimedBy = :v AND status = :expected`; on DELIVERED also updates the request (`ADD quantityDelivered :q`, status FULFILLED if complete) in the same transaction, guarded by `quantityDelivered = :prev` (compare-and-set; retry on conflict).
4. **Allocate** (one transaction per allocation, ≈8 items: lot, request, allocation, task, 4 audit puts):
   - Lot: `ADD quantityAvailable :negQ` with condition `quantityAvailable >= :q` (atomic, no read-then-write).
   - Request: `quantityAllocated = :prevAllocated AND status IN (OPEN, PARTIALLY_ALLOCATED)` (compare-and-set with the value read just before; needed because the new status depends on the result). A lost race fails the whole transaction and the run retries up to 3 times with a fresh consistent read, or skips that request.
   - Puts: Allocation (with `scoreBreakdown`), DeliveryTask `OPEN`, AuditEvents.
5. **Run allocation** — coordinator-triggered (U10). Loads active requests (A1), scores them at run time (§5), orders by score, then for each request takes lots of its category oldest-first (FIFO, `createdAt` then `lotId`), allocating `min(remaining need, lot available)` per transaction (deterministic greedy partial fulfilment, DEC-006). **At most 25 allocations per run**; the response states whether the run was truncated. A run is not atomic as a whole; each allocation is. `dryRun` performs only reads.
6. **Create donation** (coordinator-only, DEC-015) — one transaction: Donation, N lots, N+1 audit events; N ≤ 20 so ≤ 42 items.
7. **Replace / revoke volunteer token** (coordinator-only; semantics APPROVED, endpoint shapes PROPOSED, DEC-016/019) — `TransactWriteItems`: Update `VOL#id`; condition `attribute_exists(PK)`; replace = `SET tokenHash=:newHash, tokenUpdatedAt=:now` (the old token stops working at commit; the new token is returned once, in that response only); revoke = `REMOVE tokenHash` (the volunteer cannot perform volunteer actions until a replacement is issued); plus an audit event (actor `coordinator`, summary contains no token or hash). `volunteerId` and already-claimed tasks are unchanged. Whether a revoked volunteer's claimed tasks are released is UNRESOLVED.

Invariants (asserted by tests after every integration/concurrency test):
- I1 `0 <= quantityAvailable <= quantityTotal` per lot.
- I2 per lot, sum of allocation quantities = `quantityTotal - quantityAvailable`.
- I3 per request, `quantityAllocated` = sum of its allocations, and `<= quantityRequested`.
- I4 a task has at most one claimer; `claimedBy` is set iff status ∈ {CLAIMED, IN_TRANSIT, DELIVERED}.
- I5 per request, `quantityDelivered` = sum of quantities of its DELIVERED tasks.
- I6 every state change has audit events: one per entity touched, sharing the operation's `correlationId`; a failed operation writes none.
- I7 status changes follow only the graphs in §1.

## 5. Urgency scoring (APPROVED constraints only; the formula is UNRESOLVED, DEC-005/011)
**Approved:** the score is an integer; factor weights are integers that sum to 100; allocation is deterministic greedy partial fulfilment (DEC-006); the score breakdown (each factor's integer value, integer weight and integer contribution) is stored with every allocation and returned by the API; no floating point, no randomness, injected clock.
**Unresolved (DEC-011), deliberately not decided here:** which factors exist, each weight value, how each factor is normalized and rounded, caps, whether weather is a factor and how a missing weather value is treated, and the need ordering of the six categories. `scoringConfigVersion` is stored with each allocation so a later decision stays auditable. Code and tests must not hard-code a formula until DEC-011 is approved.

**Ordering (determinism APPROVED by DEC-006; the exact keys below are PROPOSED):** requests by `score` desc, then `createdAt` asc, then `requestId` asc. Lots by `createdAt` asc, then `lotId` asc. Same inputs and same `now` always yield the same allocations. (The lot order and request tie-break are carried from the v2 draft; the owner approved determinism, not these exact keys, so they are PROPOSED until DEC-011/DEC-006 detail is confirmed.)

**Greedy partial fulfilment and its documented limits:**
- A request receives `min(remaining, available)` from each lot in order; it may end `PARTIALLY_ALLOCATED` and be completed by later runs.
- Not fair across requests: the highest-scoring request of a category can consume all stock of that category before any lower-scoring request receives anything. There is no proportional sharing, no per-request cap and no look-ahead.
- Each run is capped at 25 allocations (proposed), so high scorers can also consume the cap; truncation is reported.
- Any wait-time factor is the only mechanism that could raise a starved request's score; whether one exists is part of DEC-011.
- No oversell: a lot decrement is conditional on `quantityAvailable >= :q`; a request update is conditional on its expected `quantityAllocated`; a failed condition rolls the whole transaction back.

## 6. Security notes
- Tables are never public. Each function role gets only the needed actions on this table ARN and `/index/*`; no Scan or DeleteItem anywhere. Because single-table IAM cannot restrict by entity without `dynamodb:LeadingKeys` conditions, this is a stated trade-off of U3.
- Audit immutability: puts use `attribute_not_exists(PK)`; no code path updates or deletes audit items; optional IAM Deny on update/delete of `AUDIT#*` keys.
- PII (`contact`) is stored once, never in audit summaries or logs, and returned only with the coordinator key.
- `tokenHash` and the coordinator secret never appear in any response, audit summary or log. Audit `actor` for volunteers is `volunteer:<volunteerId>` (public id).
- All filters map to validated enums and index keys; no user text reaches expression strings.

## 7. Known limits
- A run allocates at most 25 items; larger runs would need async processing (not in scope).
- Index staleness is invisible on DynamoDB Local; only conditions are proven locally.
- Dashboard numbers are bounded, point-in-time approximations, not snapshots.

## 8. Changes from v1 (why)
Request keyed by `requestId` (v1 made lookup by id impossible); sparse-inventory-index idea dropped (cannot be done atomically); audit index bucketed by day (hot partition); GSI prefixes renamed (namespace confusion); allocation uses compare-and-set on the request (status depends on result) while inventory stays an atomic conditional decrement; `version` fields removed (unused); task gains `requestId/shelterId/lotId`; claim made idempotent for the same volunteer and checks the volunteer exists; urgency removed from index keys; `quantityDelivered` and FULFILLED path added; weatherSeverity added as a required 0–10 field (superseded: now UNRESOLVED, DEC-011); audit semantics fixed (one event per entity touched + `correlationId`); Idempotency-Key removed from v1; per-run allocation cap added.

## 9. Known gaps recorded, not decided (see docs/decisions.md §Unresolved)
- The donation transaction in §4.6 lacks a donor-existence check. Donor registration authorization is UNRESOLVED (DEC-022).
- Whether a revoked volunteer's claimed tasks are released is UNRESOLVED (DEC-016 detail).
- No endpoint lists volunteers; a coordinator cannot look up a volunteer id from the API (gap).
- Depleted lots remain in `INVCAT#` and lengthen allocation queries; a compare-and-set lot update could remove index keys atomically (not adopted).
- `ALLOCLOT#` GSI1 entries have no consuming access pattern.
- Projection ALL copies PII (e.g. shelter `contact`) into indexes; handlers must strip it.
- No operation updates shelter `occupants`, so the occupancy score can go stale.
- `TASKVOL#` is sparse "while active": history of delivered tasks per volunteer is undefined.

## 10. As implemented (2026-12-19; additions to the v4 design)
- Extra GSI1 partitions: `DONORS` / `<name>#<id>`, `VOLUNTEERS` / `<name>#<id>`, `RUNS` / `<ranAt>#<runId>` (item `RUN#<id>/META`, allocation run record). These are single hot partitions, acceptable at MVP volume.
- `ALLOCLOT#` index entries are not written (no access pattern).
- `TASKVOL#` (GSI2) is kept after delivery for volunteer history; removed on release/unassign (DEC-028, DEC-035).
- Request carries `severity` (LOW..CRITICAL) instead of `weatherSeverity` (DEC-024). Tasks carry `inTransitAt`.
- Request statuses written: OPEN, PARTIALLY_ALLOCATED, ALLOCATED, FULFILLED, CANCELLED (cancel only when nothing is allocated).
- Dashboard values are computed per call from GSI1 partitions (bounded at 500 items per query); no counter items.

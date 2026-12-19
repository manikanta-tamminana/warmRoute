# WarmRoute API Contract (DRAFT v4: owner decisions through freeze step 2 applied; see docs/decisions.md)

API Gateway HTTP API → Lambda (Node.js/TypeScript). JSON only (`application/json`). Base path `/v1`. Timestamps ISO-8601 UTC. IDs are ULIDs. Quantities are integers. Keys and storage: see `docs/data-model.md`. Revised after AWS and testing reviews (changes in §8).

## 1. Auth (APPROVED: DEC-001, DEC-002, DEC-003)
- **Coordinator:** 🔒 endpoints require `X-Coordinator-Key` (the coordinator secret), compared in constant time against a secret from SSM (local: untracked `.env`). **No configured secret → fail closed** (all 🔒 endpoints reject; startup check). Coordinator-only operations: shelter registration, **donation creation**, **supply-request creation**, allocation run, volunteer token replace/revoke, audit, dashboard, and reading `contact` fields.
- **Volunteers:** `POST /volunteers` returns `{volunteerId, token, ...}`; the `token` is a server-generated secret (≥256 bits) shown **once** and only its hash is stored. Volunteer-only actions (claim, release, status) require **both** `X-Volunteer-Id` (public identifier) and `X-Volunteer-Token` (secret) (header names APPROVED, DEC-002). **One active token per volunteer.** The coordinator can **replace** the token (new token shown once to the coordinator in that response; the old one stops working immediately) or **revoke** it (no volunteer action works until a replacement is issued). `volunteerId` and already-claimed tasks are unaffected. Endpoint shapes for replace/revoke are PROPOSED (§3, DEC-019).
- `volunteerId` is public and may appear in responses (e.g. `claimedBy`); it is not a credential. No response, error, log or audit payload ever contains a volunteer token, a token hash, or the coordinator secret.
- Unknown volunteer id and wrong token both return the same `401` (no enumeration). A valid volunteer acting on another volunteer's task gets `403`.
- Any request carrying an invalid `X-Coordinator-Key` returns `401`, even on public endpoints. The coordinator secret grants nothing on volunteer-only actions.
- Audit `actor` is `coordinator`, `volunteer:<volunteerId>` or `anonymous`. One shared coordinator secret means individual coordinators are indistinguishable (stated limitation).
- **Fictitious inventory:** `POST /donations` is coordinator-only (DEC-015), so anonymous callers cannot create allocatable stock. `POST /donors` and `POST /volunteers` remain public; donor-registration auth is UNRESOLVED (DEC-022) and is harmless to inventory.
- Token loss is handled by coordinator replacement (DEC-016). Other public state-creating endpoints are exposed to spam; protection is throttling, size limits and validation (HTTP API has no WAF).

## 2. Conventions
- Lists: `{ "items": [...], "nextCursor": string|null }`; `limit` default 25, 1–100. A page may hold fewer than `limit` items even when `nextCursor` is non-null (filtering); clients continue until `nextCursor` is null. The cursor is an opaque, server-validated token bound to the query type; tampered or foreign cursors → `400 VALIDATION_ERROR`.
- Error envelope for all failures, including unknown routes and gateway-level failures routed through a `$default` catch-all:
```json
{ "error": { "code": "TASK_ALREADY_CLAIMED", "message": "…", "details": [{"field":"quantity","issue":"must be > 0"}], "requestId": "…" } }
```
- Codes: `400 VALIDATION_ERROR` (also malformed ids), `401 UNAUTHORIZED` (missing/invalid coordinator key; missing/unknown volunteer id or wrong token), `403 FORBIDDEN` (volunteer acting on another's task), `404 NOT_FOUND` (also unknown route), `405 METHOD_NOT_ALLOWED`, `409` (`TASK_ALREADY_CLAIMED`, `INVALID_STATE_TRANSITION`), `413 PAYLOAD_TOO_LARGE`, `429 TOO_MANY_REQUESTS`, `500 INTERNAL` (generic message), `503 TEMPORARILY_UNAVAILABLE` (transaction conflict persisting after 3 retries, or DynamoDB throttling).
- Unknown JSON fields rejected (top level and nested). Body ≤ 64 KB, enforced in code. Requests without JSON content type on POST → 400.
- Limits: strings ≤ 200 chars (`note` ≤ 500), `items[]` per donation 1–20, quantity 1–100000, `occupants`/`capacity` integer 0–10000. (Proposed values; finalize with U8.)
- CORS: only the configured frontend origin (local `http://localhost:5173`); allowed headers `Content-Type, X-Coordinator-Key, X-Volunteer-Id, X-Volunteer-Token`.
- No `Idempotency-Key` in v1. Claim is naturally idempotent for the same volunteer.
- Server clock supplies all times. Logs never include bodies, headers or keys.

## 3. Endpoints
| Method & path | Auth | Success | Purpose |
|---|---|---|---|
| `GET /v1/health` | none | 200 | Liveness only (no dependency details) |
| `POST /v1/donors` | none | 201 Donor | `{name, contact}` |
| `POST /v1/donations` | 🔒 | 201 `{donation, lots[]}` | `{donorId, items:[{category, unit, quantity}]}`; `category` is one of the six fixed categories (DEC-007); audit actor `coordinator` |
| `GET /v1/inventory` | none | 200 list | filters `category`, `availableOnly`; no contact data |
| `POST /v1/volunteers` | none | 201 `{volunteerId, name, createdAt, token}` | `{name, contact}`; `token` returned only in this response, never again; no `contact` echoed |
| `POST /v1/volunteers/{id}/token` | 🔒 (shape PROPOSED, DEC-019) | 200 `{volunteerId, token}` | replace: issues a new token (shown once), invalidates the old one; unknown volunteer `404`; audit event |
| `DELETE /v1/volunteers/{id}/token` | 🔒 (shape PROPOSED, DEC-019) | 204 | revoke: volunteer actions fail with `401` until replaced; idempotent; unknown volunteer `404`; audit event |
| `POST /v1/shelters` | 🔒 | 201 Shelter | `{name, address, capacity, occupants, contact}` |
| `GET /v1/shelters`, `GET /v1/shelters/{id}` | none | 200 | `contact` returned only with a valid coordinator key |
| `POST /v1/shelters/{id}/requests` | 🔒 (APPROVED, DEC-012) | 201 SupplyRequest | `{category, quantity, note?}` plus a weather input whose existence and treatment are UNRESOLVED (DEC-011); coordinator enters requests on behalf of shelters |
| `GET /v1/requests` | none | 200 list | filters `status`, `shelterId` (one filter at a time; `category` filtering is client-side in v1) |
| `GET /v1/requests/{id}` | none | 200 | one request |
| `GET /v1/requests/{id}/allocations` | none | 200 list | allocations with `scoreBreakdown` |
| `POST /v1/allocations/run` | 🔒 (coordinator-only) | 200 `{allocations[], truncated, skipped[]}` (each skipped entry has a `reason` of `INSUFFICIENT_INVENTORY` or `REQUEST_NOT_ALLOCATABLE`; vocabulary PROPOSED, DEC-020) | `{dryRun?: boolean}`; max 25 allocations per run; `dryRun` writes nothing |
| `GET /v1/tasks` | none | 200 list | filters `status`, `volunteerId` (one at a time); no contact data |
| `POST /v1/tasks/{id}/claim` | volunteer (id + token) | 200 DeliveryTask | atomic conditional claim, see §6a. Distinct outcomes: no/invalid credentials `401`; unknown task `404`; claimed by someone else `409 TASK_ALREADY_CLAIMED`; repeat by the same volunteer `200`, read-only, never regresses status |
| `POST /v1/tasks/{id}/release` | volunteer | 200 DeliveryTask | (proposed, U9) claimer returns the task to OPEN |
| `POST /v1/tasks/{id}/status` | volunteer | 200 DeliveryTask | `{status: "IN_TRANSIT"|"DELIVERED"}`; claimer only; valid transitions only |
| `GET /v1/audit` | 🔒 | 200 list | filters `entityType`+`entityId`, or recent feed (newest first) |
| `GET /v1/dashboard` | 🔒 | 200 | bounded aggregates: active requests ranked by current urgency, inventory by category, task counts by status, recent audit |
No cancel endpoint for allocated requests or tasks in v1 (U13); see §10 for the two recovery endpoints.

### 3a. Endpoints added after the v4 draft (implemented; engineering decisions DEC-032, DEC-035)
| Method & path | Auth | Success | Purpose |
|---|---|---|---|
| `GET /v1/donors` | 🔒 | 200 list | donors (name, id, createdAt; no contact) for the donation form |
| `GET /v1/volunteers` | 🔒 | 200 list | volunteers with `hasActiveToken`; contact visible to the coordinator only; never a token or hash |
| `GET /v1/inventory/summary` | none | 200 `{rows, truncated}` | per-category `quantityTotal`, `quantityAvailable`, `quantityAllocated`, `lots` |
| `PATCH /v1/shelters/{id}` | 🔒 | 200 Shelter | partial update of name, address, capacity, occupants, contact; `occupants <= capacity` enforced on the merged result |
| `POST /v1/requests/{id}/cancel` | 🔒 | 200 SupplyRequest | OPEN request with nothing allocated only; else `409 INVALID_STATE_TRANSITION` |
| `GET /v1/allocations/runs` | 🔒 | 200 list | allocation run history, newest first |
| `GET /v1/tasks/{id}` | none | 200 DeliveryTask | one task |
| `POST /v1/tasks/{id}/unassign` | 🔒 | 200 DeliveryTask | CLAIMED/IN_TRANSIT → OPEN (recovery); else `409 INVALID_STATE_TRANSITION` |

## 4. Schemas
```ts
type Category = 'FOOD' | 'DRINKING_WATER' | 'CLOTHING' | 'BLANKETS_BEDDING' | 'HEATING_SUPPLIES' | 'HYGIENE_SANITATION'; // approved, DEC-007
interface Volunteer { volunteerId: string; name: string; createdAt: string; } // public view: no contact, no token, no tokenHash
// POST /volunteers (and token replace) additionally carry `token` once. Schemas are Zod in `shared/` (DEC-008) and must match this file.
interface Allocation {
  allocationId: string; requestId: string; lotId: string; shelterId: string;
  category: Category; quantity: number; score: number /* integer (DEC-005); range follows from the unresolved factors, with integer weights summing to 100 */; scoringConfigVersion: string;
  scoreBreakdown: { component: string /* factor ids UNRESOLVED, DEC-011 */;
                    value: number; weight: number; contribution: number /* all integers; contributions sum to score */ }[];
  createdAt: string;
}
interface DeliveryTask {
  taskId: string; allocationId: string; requestId: string; shelterId: string; lotId: string;
  category: Category; quantity: number;
  status: 'OPEN'|'CLAIMED'|'IN_TRANSIT'|'DELIVERED'|'CANCELLED';
  claimedBy: string|null; claimedAt: string|null; deliveredAt: string|null; createdAt: string;
}
interface SupplyRequest {
  requestId: string; shelterId: string; category: Category;
  quantityRequested: number; quantityAllocated: number; quantityDelivered: number;
  weatherSeverity?: number /* existence and treatment UNRESOLVED, DEC-011 */; note?: string;
  status: 'OPEN'|'PARTIALLY_ALLOCATED'|'ALLOCATED'|'FULFILLED'|'CANCELLED'; createdAt: string;
}
```
Contact fields (`contact`) never appear in public responses or task/audit payloads.

## 5. Behavioral guarantees (testable)
- N concurrent claims by different volunteers on one task: exactly one 200, all others 409; no 5xx.
- Concurrent allocation runs never create negative inventory or over-allocation (invariants I1–I3).
- Audit: one event per entity touched, sharing the operation's `correlationId`; none for failed operations (I6).
- Invalid transitions return `409 INVALID_STATE_TRANSITION` and change nothing.
- `dryRun` changes nothing, including audit.
- Responses and errors never contain stack traces, table names or keys.

## 6. Allocation run semantics
Scores are integers computed at run time (data-model §5), requests ordered by score desc then `createdAt` asc then `requestId` asc, lots chosen by `createdAt` asc then `lotId` asc within the request's category (deterministic greedy partial fulfilment, DEC-006). Fairness limitation: the top-scoring request of a category can take all its stock; lower scores may receive nothing in a run. No oversell is possible: each allocation is a conditional transaction. Each allocation is its own transaction; a run may be partial (`truncated: true` when the 25 cap is hit; `skipped[]` lists requests lost to conflicts or lacking stock, with reasons).

## 6a. Claim semantics (normative; mirrors data-model §4.1)
1. Authenticate (id + token) → else `401`. 2. Task missing → `404 NOT_FOUND`. 3. Task already `CLAIMED`/`IN_TRANSIT`/`DELIVERED` by the caller → `200` with the current task; no write, no audit, status unchanged. 4. Task `OPEN` → one conditional transaction guarded by `status = OPEN`; exactly one concurrent caller commits. 5. Claimed by another volunteer → `409 TASK_ALREADY_CLAIMED`; `CANCELLED` → `409 INVALID_STATE_TRANSITION`. 6. `TransactionConflict` → server retries (max 3) then `503`. A `403` is returned only for release/status by a non-claimer.

## 7. Timeouts and retries
Lambda timeout 10 s (allocation 29 s; HTTP API's hard limit is 30 s). Transaction conflicts are retried up to 3 times server-side, then `503`.

## 8. Changes from v1
Error codes and success codes specified; open-write abuse path closed by making request creation coordinator-only (approved in v4, DEC-012); fail-closed key handling; contact visibility rule; claim idempotent for same volunteer, unknown volunteer → 401; release endpoint added (proposed); Idempotency-Key and rate-limit header removed from v1; per-run cap and `truncated/skipped`; catch-all envelope; limits listed; `quantity` ↔ stored-field mapping stated; cursor rules; single-filter rule on list endpoints so every query maps to an index; `weatherSeverity` required.

## 9. Change history
**v3:** coordinator secret and per-volunteer hashed tokens with a separate public id; claim semantics tightened (`status = OPEN` only, read-only repeat, distinct 401/404/409); integer scores; donation authorization flagged.
**v4 (freeze step 2):** six categories named (DEC-007); donation and request creation coordinator-only (DEC-015, DEC-012); header names approved (DEC-002); one active token per volunteer with coordinator replace/revoke (DEC-016; endpoint shapes proposed, DEC-019); `REQUEST_NOT_ALLOCATABLE` and `INSUFFICIENT_INVENTORY` moved from HTTP codes to `skipped[].reason` (proposed, DEC-020); the scoring factors, their names in `scoreBreakdown`, and the `weatherSeverity` input are UNRESOLVED (DEC-011).
Still open and not decided here: unfiltered list behaviour, multi-category inventory pagination, `GET /tasks/{id}`, a volunteer lookup for coordinators, donor registration auth (DEC-022).

## 10. As implemented (2026-12-19; differences from the v4 draft above)
- Request creation body is `{category, quantity, severity: LOW|MEDIUM|HIGH|CRITICAL, note?}` (the `weatherSeverity` idea is dropped; DEC-024). Request responses add `severity`, `remaining` and a live `urgency {score, breakdown[], scoringConfigVersion}` (null when scoring inputs are invalid or the request is not active).
- Score breakdown components: `SEVERITY`, `SHORTFALL`, `OCCUPANCY`, `WAITING`; `contribution = value × weight`; `score = floor(Σcontribution / 100)`.
- `POST /donors`, `GET /donors`, `GET /volunteers`, `GET /allocations/runs`, `GET /audit`, `GET /dashboard`: coordinator-only. New: `PATCH /shelters/{id}` (🔒), `GET /tasks/{id}`, `GET /inventory/summary`.
- `POST /allocations/run` returns `{runId|null, dryRun, ranAt, allocations[], requests[] (per-request outcome, reason), skipped[], truncated, totals}`; `skipped[].reason` ∈ `INSUFFICIENT_INVENTORY, REQUEST_NOT_ALLOCATABLE, INVALID_SCORING_INPUT, RUN_CAP_REACHED, CONFLICT`.
- Tasks carry `inTransitAt` in addition to `claimedAt`/`deliveredAt`. Volunteer views expose `hasActiveToken`.
- Token replace = `POST /volunteers/{id}/token` (200 `{volunteerId, token}`), revoke = `DELETE` (204, idempotent) (DEC-019 shapes implemented as proposed).
- Task status endpoint body `{status: IN_TRANSIT|DELIVERED}`; repeating a status or skipping one returns `409 INVALID_STATE_TRANSITION`; non-owner `403`.
- **Added in the completion pass:** `POST /requests/{id}/cancel` (🔒; only an OPEN request with `quantityAllocated = 0`, else `409 INVALID_STATE_TRANSITION`; resolves part of U13) and `POST /tasks/{id}/unassign` (🔒; CLAIMED or IN_TRANSIT → OPEN, audit `TASK_UNASSIGNED`; recovery path for DEC-029).
- `GET /inventory/summary` rows and dashboard `inventory[]` now include `quantityAllocated` (= total − available). `GET /dashboard` adds `volunteers {registered, withActiveToken, activeNow}` and `volunteerActivity[] {volunteerId, name, claimed, inTransit, delivered}`.
- Failed/invalid operations (409/403/401) write **no** audit event by design (I6); only committed state changes are audited.

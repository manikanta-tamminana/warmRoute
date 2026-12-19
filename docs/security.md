# Security notes (as implemented)

Implemented and covered by automated tests unless marked otherwise (see testing-strategy.md §11 for what was executed).

| Control | Implementation |
|---|---|
| Coordinator auth | `X-Coordinator-Key`, SHA-256 digests compared with `timingSafeEqual`; fail closed when no secret is configured; an invalid key is rejected (401) even on public routes. Local: `.env`; Lambda: `COORDINATOR_KEY` env or SSM SecureString (SSM path **not** exercised on real AWS). |
| Volunteer auth | Public `X-Volunteer-Id` + secret `X-Volunteer-Token` (256-bit, shown once). Only the SHA-256 hash is stored. Unknown id, missing token and wrong token return the identical 401. Revocation/replacement is atomic with each volunteer write (ConditionCheck on the token hash in the transaction). |
| Authorization | Coordinator-only: donors, donations, shelters (create/update), requests (create/cancel), allocation, token replace/revoke, task unassign, audit, dashboard, volunteer list, run history. Volunteer-only: claim, release, advance own task (403 on another volunteer's task). The coordinator key grants nothing on volunteer actions. |
| PII | Shelter/volunteer/donor `contact` stored once; returned only to the coordinator (shelters, volunteers); never in audit summaries, task payloads or logs. |
| Secrets in responses/logs | No token, hash or key in any response, audit event or log line (tests scan dashboard, audit, tasks, shelters and volunteer list). Logs hold method, path, status, duration and error code only. |
| Input validation | Zod schemas (strict: unknown fields rejected), ULID validation for every id used in a key (no key injection), enum filters, JSON content-type, 64 KB body limit (413), cursor validation (tampered/foreign cursor → 400). |
| Errors | One envelope; 500s return a generic message and a request id; no stack traces, table names or keys. |
| Integrity | Conditional writes/transactions for every state change; inventory decrement conditional on `quantityAvailable >= q`; claim conditional on `status = OPEN`; immutable audit puts (`attribute_not_exists`). |
| IAM (template) | Per-function inline policies: no Scan/Delete; `TasksFn` has no index access and no SSM; SSM read limited to one parameter ARN. Not deployed/audited on AWS. |
| CORS | Exact configured origin only (local server and template). |

Known limitations: one shared coordinator secret (coordinators are indistinguishable in audit); no login throttling beyond API Gateway default route throttling (configured in the template, untested); SHA-256 for tokens is acceptable only because they are high-entropy random; `sessionStorage` credentials in the browser are exposed to any XSS (React escapes output; no `dangerouslySetInnerHTML` is used); coordinator-readable PII in the shelters/volunteers lists.

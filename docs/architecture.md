# WarmRoute Architecture (as implemented)

```
React/Vite SPA ──HTTP /v1──► API (local: node:http server | SAM local: API Gateway emulation)
                                  │  one router (backend/src/router.ts), route groups
                                  ▼
          5 Lambda handlers: read · intake · allocation · tasks · admin  (same codebase, esbuild bundles)
                                  │  domain modules (backend/src/domain/*)
                                  ▼
                 DynamoDB single table "WarmRoute" (+GSI1, GSI2)   [DynamoDB Local in dev]
```
- **Modular monolith:** domain logic lives in `backend/src/domain`; transports (local server, Lambda) only adapt requests to `handle()`.
- **Validation:** Zod schemas in `shared/` are used by the backend at the boundary and by frontend forms.
- **Auth (DEC-001..003, 016):** `X-Coordinator-Key` (constant-time compare; fail closed). Volunteers: public id + secret token (256-bit, SHA-256 hash stored, shown once). Replace/revoke by coordinator; the claim transaction contains a ConditionCheck on the presented token hash so revocation is atomic with the write.
- **Data model:** see data-model.md. Every multi-item write is a `TransactWriteItems`; every state change writes immutable audit events sharing a `correlationId`.
- **Allocation:** score each active request (integer formula DEC-024), sort by score desc/createdAt/requestId, take lots oldest-first, one transaction per allocation (conditional lot decrement `quantityAvailable >= q`, compare-and-set on the request, allocation + task + audit puts), bounded retries (3), 25 allocations per run.
- **Claiming:** transaction guarded by `status = OPEN`; losers re-read and get 409 (or 200 if they already own it); transaction conflicts retried ≤3 then 503.
- **AWS usage:** DynamoDB (conditional writes, transactions, GSIs), Lambda, API Gateway HTTP API, SSM Parameter Store, CloudWatch Logs (structured JSON) — defined in `infra/template.yaml` via SAM; locally run with SAM CLI + Docker + DynamoDB Local. Not deployed.

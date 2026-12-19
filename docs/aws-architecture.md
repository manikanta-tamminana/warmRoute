# WarmRoute AWS Architecture and Infrastructure Plan (DRAFT — pending owner approval)

Author: `aws-engineer` (report condensed and reconciled by main session). **Status of everything: PLANNED. Nothing is implemented, tested or deployed. No AWS command has been run.** Prices are from memory; verify on AWS pricing pages before any approval.

## 1. Machine inventory (verified 2026-12-17, macOS 27.2.1 arm64)
Present before: node 26.15.0 (no Lambda runtime for 26), npm 11.21.3, Docker 29.10.2 (daemon up), Java 21.0.11, Python 3.13.7, Homebrew 7.0.21. **Installed on owner approval (DEC-010):** AWS SAM CLI 1.175.0 and cfn-lint 1.63.0 (both via Homebrew), and the image `amazon/dynamodb-local:3.3.2` (digest `sha256:6ada631ec7aa5fc83446855eb17233e3dad184fec47477e8140c6c569cfe0c86`, arm64). A throwaway container of that image started and answered HTTP on 127.0.0.1 (a bare GET returns 400, which is expected); it was then stopped. **Not installed (not approved):** AWS CLI, checkov, pipx. LocalStack not needed. Nothing here has been used to validate a template (none exists).

## 2. Architecture
```
Browser (React/Vite SPA)  --HTTPS/JSON, CORS exact origin-->  API Gateway HTTP API (throttling, CORS, access logs)
   --proxy payload v2-->  5 Lambda functions (Node/TS, arm64, esbuild)  --SDK v3-->  DynamoDB "WarmRoute" (+GSI1,GSI2, on-demand)
Functions needing the coordinator key read SSM Parameter Store SecureString.  Everything logs to CloudWatch -> alarms -> SNS email.
```
| Service | Why (interview defence) | Rejected |
|---|---|---|
| Lambda | pay per call, scales to zero, spiky relief load | EC2/ECS: always-on cost, patching |
| API Gateway HTTP API | ~70% cheaper than REST, lower latency, native CORS. Trade-off: no WAF, no usage plans → protection is throttling + validation + size limits | REST API: extras not needed |
| DynamoDB | ms latency; conditional writes and transactions give atomic claims and inventory without a lock server; on-demand = zero idle cost | RDS/Aurora: always-on cost, VPC |
| SSM SecureString | free, KMS-encrypted, IAM-scoped to one ARN | Secrets Manager (cost, rotation unneeded); plain Lambda env var (visible in function config) |
| CloudWatch (+EMF) | native logs/metrics; EMF gives custom metrics without extra calls | third-party tools |
| SNS email | alarm delivery | none = no alerting |
Deliberately not used: Cognito (no login requirement), WAF/CloudFront (paid; WAF can't attach to HTTP API), SQS/EventBridge/Step Functions/Streams (allocation is coordinator-triggered), VPC/NAT, customer-managed KMS, X-Ray, S3/CloudFront hosting (frontend hosting is an open decision D8).

## 3. SAM template outline (`infra/template.yaml`, owner: aws-engineer)
- **Parameters:** Stage, AllowedOrigin, LogRetentionDays (14), CoordinatorKeyParamName, AlarmEmail (optional → conditional SNS), DynamoDbEndpoint (empty in cloud), EnablePitr, DeletionProtection.
- **Globals:** runtime `nodejs24.x` (fall back to `22.x` if tooling rejects it; verify), arm64, timeout 10 s (allocation 29 s), memory 256 (allocation 512), JSON log format, env vars `TABLE_NAME, LOG_LEVEL, ALLOWED_ORIGIN, COORDINATOR_KEY_PARAM, DYNAMODB_ENDPOINT, COORDINATOR_KEY` (the last two empty in cloud; SAM local only overrides vars declared in the template), `NODE_OPTIONS=--enable-source-maps`.
- **Table:** keys, GSI1/GSI2 exactly as `docs/data-model.md` §2, PAY_PER_REQUEST, projection ALL, SSE default, PITR by parameter (billed; ask first), Retain policies only for prod, no TTL (no idempotency keys in v1).
- **HttpApi:** stage `$default`, full `/v1/...` paths, CORS exact origin (never `*`), headers `Content-Type, X-Coordinator-Key, X-Volunteer-Id, X-Volunteer-Token`; default throttle rate 10 / burst 20, allocation route 1 / 2, public POSTs 5; JSON access log with only requestId, routeKey, status, latency, integrationError, responseLength (no headers/IP); a `$default` catch-all route returns the error envelope. The 64 KB body limit is enforced in code (HTTP API allows 10 MB).
- **Functions (5, grouped by privilege):**
| Function | Routes | DynamoDB actions | SSM |
|---|---|---|---|
| ReadFn | public GETs, health | GetItem, Query | yes (contact visibility) |
| IntakeFn | POST donors, volunteers (public); POST donations, shelters, shelter requests, volunteer token replace/revoke (coordinator-only; token routes PROPOSED, DEC-019) | PutItem, UpdateItem, ConditionCheckItem | yes |
| AllocationFn | POST allocations/run | GetItem, Query, PutItem, UpdateItem, ConditionCheckItem | yes |
| TaskFn | claim, release, status | GetItem, UpdateItem, PutItem, ConditionCheckItem | no |
| AdminFn | GET audit, dashboard | GetItem, Query | yes |
  Trade-off: 17 per-route functions give finest IAM but 17 roles/log groups and slow `sam local`; one function gives a union-privilege role; 5 grouped functions match real privilege differences. Backend must expose five entrypoints (e.g. `backend/src/handlers/{read,intake,allocation,tasks,admin}.ts`).
- **IAM:** inline statements, Resource = table ARN + `/index/*`; no `Scan`, `DeleteItem`, `dynamodb:*`, or SAM convenience policies (they include Scan). `TransactWriteItems` needs PutItem/UpdateItem/ConditionCheckItem. SSM: `ssm:GetParameter` on one parameter ARN. Optional: explicit Deny of update/delete on `AUDIT#*` via `dynamodb:LeadingKeys` (verify syntax). Optional reserved concurrency 1 on AllocationFn reduces contention but is not a correctness guarantee (may be rejected on low-quota accounts; verify).
- **Logs:** explicit log group per function with retention (default is never-expire), API access log group.
- **Build:** `BuildMethod: esbuild`; blocked until `backend/package.json` exists.
- **Outside the template:** the SSM SecureString (cannot be created by CloudFormation), budgets (separate `infra/bootstrap-budget.yaml`).

## 4. Local development (PLANNED, untested)
- `infra/docker-compose.yml`: DynamoDB Local (pinned image tag, never `latest`) on network `warmroute-net`, container `warmroute-ddb`, `-sharedDb`; volume vs in-memory is open (D17).
- `sam local start-api --template infra/template.yaml --docker-network warmroute-net --env-vars infra/local/env.json --warm-containers EAGER --port 3000`. Lambda containers reach the DB at `http://warmroute-ddb:8000`; host scripts and tests at `http://localhost:8000`. Dummy credentials `local/local`.
- Vite dev server proxies `/v1` to `localhost:3000` (sam local does not reliably emulate CORS).
- `infra/scripts/create-local-table.mjs` builds the table **from `template.yaml`** (no drift), is idempotent, supports `--reset`, and refuses to run unless `DYNAMODB_ENDPOINT` is a local host.
- Env contract with backend: `TABLE_NAME=WarmRoute-local`; `DYNAMODB_ENDPOINT` set locally → build client with that endpoint and dummy credentials, otherwise default chain; secret order `COORDINATOR_KEY` env (local) else SSM. Committed: `.env.example`, `infra/local/env.example.json`. Gitignored: `.env`, real `env.json`, `.aws-sam/`.
- Not proven locally: throttling, capacity, hot partitions, GSI eventual consistency, real transaction-conflict behaviour, TTL, API throttling, alarms, authorizers. Local concurrency tests prove condition expressions only.
- Seed script (labelled SEED DATA): owner is `backend/` or `tests/` (D16), not `infra/`.

## 5. Secrets and config
Volunteer tokens (DEC-002) are not AWS secrets: they are generated by the backend, returned once, and only their SHA-256 hash is stored in the DynamoDB `Volunteer` item. No additional AWS service is needed for them. The header names `X-Volunteer-Id` / `X-Volunteer-Token` are proposed in DEC-002.
Local: `openssl rand -base64 32` into gitignored `.env`; gitleaks pre-commit recommended (not installed). Cloud: SecureString `/warmroute/<stage>/coordinator-key`, created manually once (needs your approval), cached ~5 min in module scope. Compare via SHA-256 + `crypto.timingSafeEqual`; never log key or headers. Limitation to state: one shared coordinator identity.

## 6. CloudWatch plan
One structured JSON line per request (requestId, route, status, durationMs, errorCode; no PII/bodies/headers/key). Built-in metrics: Lambda Errors/Throttles/Duration, API 4xx/5xx/Latency, DynamoDB ThrottledRequests/SystemErrors/ConditionalCheckFailedRequests/TransactionConflict. EMF custom metrics kept few: ClaimConflict, InsufficientInventory, AllocationsCreated, InvalidStateTransition. About 6 alarms to one SNS topic (Lambda errors, API 5xx, DDB throttles, p95 latency > 2 s, Lambda throttles, request-volume abuse threshold). Alarm on rates, never on a single expected claim conflict. Data invariants are enforced by tests, not CloudWatch. One dashboard.

## 7. Cost and guardrails (estimates only)
Lambda ~$0.20/M requests (arm64, free tier 1M); HTTP API ~$1/M; DynamoDB on-demand ~$0.625/M writes, $0.125/M reads (transactions 2×); logs ~$0.50/GB; alarms beyond 10 at $0.10; PITR ~$0.20/GB-month; SSM standard free. Demo-scale expectation: cents to about $1/month (estimate). Worst case is bounded by throttles: sustained 10 rps for 30 days ≈ 26M requests ≈ $26 API + ~$5–10 Lambda + DynamoDB. Guardrails: budget stack with 50/80/100% alerts (not a hard cap, alerts lag hours), route throttles, 14-day log retention, on-demand billing, teardown after the event, no NAT/WAF/CloudFront/Secrets Manager without approval.

## 8. Validation (blocked until `template.yaml` exists; none of the tools is installed)
`sam validate --lint`; `cfn-lint`; `checkov` on the `sam build` output; `sam build`; `sam local invoke/start-api`; manual IAM diff and a script asserting no wildcard actions. Expected checkov findings to accept with documented reasons in `docs/decisions.md`: PITR, CMK, DLQ, VPC, code signing, X-Ray, reserved concurrency.

## 9. Staged deployment guide (ONLY after your explicit approval of each stage)
0 account hygiene (sandbox account, SSO profile with MFA, no root keys, region D1) → 1 all local gates green with real results → 2 budget stack → 3 create SSM secret → 4 `sam deploy --no-execute-changeset`, inspect change set, then execute (`CAPABILITY_IAM`, no account IDs in `samconfig.toml`) → 5 smoke tests incl. double-claim against real API → 6 observability check (confirm SNS subscription) → 7 frontend hosting (separate approval) → 8 teardown (`sam delete`, delete parameter). Rollback: CloudFormation auto-rolls back failed creates; `ROLLBACK_COMPLETE` stacks must be deleted before redeploy. No CI deploys until U12, then OIDC only.

## 10. Design issues found in v1 drafts (all addressed in data-model v2 / api-contract v2)
Request not addressable by id; sparse inventory index not atomic; hot GSI partitions (audit) → day buckets; GSI staleness → conditions on base items and consistent re-reads; allocation run vs 30 s limit → 25 cap and per-allocation transactions; counters would conflict → none; claim lacked volunteer check and idempotency; transaction/size limits → donation cap 20; unindexed filter combinations → one filter at a time; cursor tampering → validated, bound cursor; public writes spam-prone → coordinator-only request creation (proposal); GSI/table prefix confusion → renamed; single-table IAM cannot restrict by entity (accepted trade-off); Idempotency-Key deferred; task expiry via explicit release, not TTL.

## 11. AWS-engineer decisions
D1 region/envs; D3 function granularity (5 grouped, needs backend agreement); D4 runtime: UNRESOLVED (DEC-021; `sam init` in SAM CLI 1.175.0 lists nodejs24.x and nodejs26.x, which does not prove Lambda availability; verify before pinning); D8 frontend hosting (keep local for demo); D9 contact visibility via coordinator key; D10 PITR off for throwaway dev stack; D11 throttle values; D12 monthly budget amount and alert email (suggest $10); D14 manual weather entry (UNRESOLVED with DEC-011); D17 DynamoDB Local volume vs in-memory.

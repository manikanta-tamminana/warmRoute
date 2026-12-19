# Submission checklist — WarmRoute (Winter Hacks 2026)

**Event rules and deadline were NOT verified** (no access to the official page in this session). Check the official rules before submitting; the items below are the package prepared.

## Prepared text
- **Title:** WarmRoute — Winter Relief Coordination and Delivery Platform
- **Short description:** Coordinates winter-relief donations, shelter requests, urgency-ranked allocation and volunteer deliveries, with atomic duplicate-claim prevention built on DynamoDB conditional transactions.
- **Problem:** Winter relief is fragmented; donors, shelters and volunteers lack shared, trustworthy state, so stock is double-promised and deliveries are duplicated or missed.
- **Solution / features:** coordinator-entered donations → category inventory; shelter registry with capacity/occupancy; requests with severity; explainable integer urgency score and deterministic greedy partial allocation; delivery tasks; volunteer claim (exactly one winner), in-transit, delivered; audit trail; live dashboard; hashed per-volunteer tokens with revoke/replace.
- **Stack:** React, Vite, TypeScript, Tailwind; Node.js/TypeScript Lambda-style handlers; DynamoDB single table (AWS SDK v3); AWS SAM; DynamoDB Local, Docker, SAM CLI, cfn-lint.
- **AWS usage (accurate):** the infrastructure is defined with AWS SAM (HTTP API, 5 Lambda functions, DynamoDB table, SSM, CloudWatch log groups). It is validated with `sam validate --lint`/`cfn-lint`, built with `sam build`, and run locally with `sam local start-api` and DynamoDB Local. **It has not been deployed to AWS.**
- **Known limitations:** see README and PROJECT_STATE.
- **AI-use disclosure:** the code and docs were produced with Claude Code (AI assistant) under the owner's direction; disclose per event rules if required.

## Checklist
- [x] Code runs locally; 96 unit/integration + 30 browser e2e tests pass (executed, docs/test-report.md); real-AWS untested
- [x] README, setup guide, architecture, API contract, data model, decisions, testing strategy
- [x] Demo script and shot list
- [ ] Demo video recorded (< 3 min) — owner action
- [ ] Public repository / push (`origin` has only the first commit; branch `feature/mvp-implementation` not pushed) — owner action
- [ ] Confirm event rules, deadline, required form fields, eligibility declarations — owner action
- [ ] Screenshots for the submission (scratch screenshots exist from the browser check but are not committed; capture fresh ones)
- [ ] Optional: real AWS deployment (needs approval, account, budget)

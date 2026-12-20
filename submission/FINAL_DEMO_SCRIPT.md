# Final demo video script — target 2:40 (hard limit 3:00)

**AWS must be visible on screen**, so run the demo **through SAM local** (Lambda handlers in Docker), not the plain Node server.

## Setup (do before recording, ~3 min)
```bash
cd warmRoute && git checkout main
npm install && cp .env.example .env      # set COORDINATOR_KEY (never show .env on screen)
npm run db:up && npm run reset           # DynamoDB Local + SEED DATA; note volunteer ids/tokens in .local/seed-volunteers.json (keep off screen)
bash infra/scripts/sam-local.sh          # terminal A: sam build + sam local start-api (:3000) — leave visible
# If port 8000 is taken by another project, use 8010 for BOTH steps (the DynamoDB script and sam-local.sh read DDB_PORT),
# and set DYNAMODB_ENDPOINT=http://localhost:8010 for `npm run reset`:
#   export DDB_PORT=8010 DYNAMODB_ENDPOINT=http://localhost:8010
npm run dev:frontend                     # terminal B: UI on http://localhost:5173 (proxies /v1 to SAM local)
```
Windows: (1) browser as **coordinator** (sign in with the key *before* recording, so the key is never typed on camera); (2) two more browser windows/profiles signed in as seed volunteers **Asha** and **Ben** (sign in before recording; the page only shows the public id). Terminal A (SAM) on one side so Lambda invocation logs scroll visibly. Do one dry rehearsal; `npm run reset` between takes.
Never show: `.env`, the sign-in page with a typed secret, `.local/seed-volunteers.json`, token reveal screens.

## Shot list
| Time | On screen | What to do |
|---|---|---|
| 0:00–0:15 | Dashboard (coordinator) | Problem: relief supplies, shelters and volunteers are coordinated by messages and spreadsheets; two volunteers can take the same delivery. |
| 0:15–0:35 | Dashboard, nav bar | Four roles: donors, shelters, coordinators, volunteers. One workflow from donation to delivered. |
| 0:35–1:10 | Inventory → Requests | Register a donation (e.g. 40 Blankets & bedding): available/allocated numbers update. Requests page: create a CRITICAL blanket request for a crowded shelter; open "Score breakdown" (severity, shortfall, occupancy, waiting). |
| 1:10–1:35 | Allocation | Click "Preview (dry run)", then "Run allocation" → confirm. Point at partial fulfilment / "INSUFFICIENT_INVENTORY" and the delivery tasks created. |
| 1:35–2:05 | Volunteer windows side by side (Asha, Ben) | Both press **Claim** on the same delivery at the same moment. One success message, one "already claimed" (HTTP 409). Say: one DynamoDB transaction guarded by `status = OPEN`. Show the SAM terminal logging the Lambda invocations. Winner presses Start transit → Mark delivered. |
| 2:05–2:25 | Deliveries → Inventory history | Lifecycle with timestamps; audit events (who claimed, when) in inventory history / dashboard recent activity. |
| 2:25–2:40 | Terminal A (SAM) + `infra/template.yaml` | "These requests are running in AWS Lambda containers via SAM CLI against DynamoDB Local. The template defines the HTTP API, five functions, the DynamoDB table and per-function IAM. It is validated and built locally; I have not deployed it to AWS." End on the dashboard: completed deliveries and volunteer activity updated. |

Optional (only if time allows, otherwise skip): show `node tests/sam/lambda-claim-race.mjs 25` output `{"200":1,"409":24}`.

## Narration (natural, ~330 words; adjust pace to fit 2:40)
> Every winter, people donate blankets, coats and food, and shelters need them — but the coordination is mostly messages and spreadsheets. Who has stock? Which shelter needs it most? And when a delivery is posted, how do you stop two volunteers from showing up for the same one?
>
> I built WarmRoute to answer that. There are four roles: donors, shelters, coordinators and volunteers, and one workflow: a donation becomes inventory, a shelter files a request, the coordinator runs an allocation, that creates a delivery, and a volunteer claims and completes it.
>
> Here I register a donation of forty blankets — inventory updates straight away. Now a critical request from a crowded shelter. Every request gets an urgency score from severity, how much is still missing, how full the shelter is, and how long it has waited — and you can open the breakdown to see exactly why.
>
> I preview the allocation first, then run it. Stock is limited, so the most urgent request is served first and others get partial fulfilment or a clear "not enough inventory" reason. Each allocation creates a delivery task.
>
> This is the part I care about most. Asha and Ben both press Claim on the same delivery at the same instant. One succeeds; the other gets a conflict. That's not a UI check — the claim is one DynamoDB transaction with a condition that the task is still open, so only one can ever commit. I also ran a twenty-five-way race through the Lambda containers: one winner, twenty-four conflicts.
>
> The winner marks it in transit, then delivered, and every step is in the audit history.
>
> On AWS: the API is a set of Lambda handlers behind an HTTP API, defined with AWS SAM, with a DynamoDB table. What you're seeing runs locally through the SAM CLI in Lambda containers against DynamoDB Local. I haven't deployed it to the cloud, and I want to be clear about that. The dashboard now shows the completed delivery and volunteer activity. Thanks for watching.

## Recording checklist
- [ ] Screen recording at 1080p, browser zoom ~110%, notifications off.
- [ ] Total length ≤ 3:00 (aim 2:40). Upload to YouTube as **Public or Unlisted**; open the link in a private/incognito window to confirm it plays signed out.
- [ ] No `.env`, tokens, coordinator key or personal data visible.
- [ ] AWS visibly shown (SAM terminal + template), and no claim of cloud deployment.

# Demo script (< 3 minutes) and shot list

Prep: `npm run reset`, start backend + frontend, open two browser windows (coordinator; volunteer in a private window) and have volunteer Asha and Ben credentials from `.local/seed-volunteers.json` ready. Only claims that the running app actually supports are made.

| Time | Screen | Say / do |
|---|---|---|
| 0:00–0:20 | Title / Dashboard | "Winter relief is fragmented: donors, shelters and volunteers don't see each other's state. WarmRoute turns donations into inventory, allocates by explainable urgency, and lets volunteers claim deliveries — safely." Show dashboard numbers (all from the database). |
| 0:20–0:50 | Inventory | Register a donation (e.g. 40 BLANKETS_BEDDING). Inventory and dashboard update. |
| 0:50–1:15 | Requests | Create a CRITICAL blanket request for a crowded shelter; expand the urgency breakdown (severity, shortfall, occupancy, waiting; integer score). |
| 1:15–1:45 | Allocation | Preview, then run. Show partial fulfilment and "insufficient inventory" reason; deliveries generated. |
| 1:45–2:20 | Volunteer (two windows) | Asha and Ben press Claim on the same delivery at the same time: exactly one succeeds, the other sees "already claimed" (HTTP 409). Winner: Start transit → Mark delivered. |
| 2:20–2:40 | Dashboard / Deliveries | Completed deliveries and delivered units update; delivery timeline shows timestamps. |
| 2:40–3:00 | Architecture slide | "DynamoDB conditional writes and transactions guarantee one winner; Lambda + HTTP API defined in SAM, run locally with SAM CLI and DynamoDB Local — not deployed to AWS. 54 automated tests incl. 25-way claim race." Impact: faster, fairer, auditable relief — no invented statistics. |

Recording: no recording tool was used in this session; record with QuickTime/OBS following the table. Do not edit in claims that are not shown on screen.

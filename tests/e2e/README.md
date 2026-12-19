# Browser scripts (manual, not part of `npm test`)

Playwright-core scripts used for the 2026-12-19 manual browser check (headless Google Chrome). They are exploratory scripts, **not** a maintained automated suite, and are excluded from lint.
Prerequisites: backend + frontend running, `npm run reset` done (they read `.env` and `.local/seed-volunteers.json`), and `npm i --no-save playwright-core`.
- `browser-tour.mjs` visits every page signed out and as coordinator, prints text, saves screenshots to `./shots`, logs console/network errors.
- `browser-claim-race.mjs` assumes an OPEN 25-unit BLANKETS_BEDDING task for a "Riverside" shelter exists (edit the selector for other data); three browser contexts click Claim at once, then the winner advances the delivery. Written for a specific demo state and will need adjusting; a proper end-to-end suite belongs to the testing phase.

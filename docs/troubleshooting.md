# Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `npm run db:up` fails | Docker not running. Start Docker Desktop. Port 8000 busy: `DDB_PORT=8001 npm run db:up` and set `DYNAMODB_ENDPOINT` in `.env`. |
| Backend: `Refusing to manage tables: DYNAMODB_ENDPOINT is not a local DynamoDB endpoint` | Safeguard. Use `http://localhost:8000`. |
| API 500 / `ResourceNotFoundException` in the API log | Table missing (DynamoDB Local is in-memory and loses data on stop). Run `npm run reset`. |
| Every coordinator call returns 401 | `COORDINATOR_KEY` missing in `.env` (fails closed) or the browser holds an old key: Sign out and sign in again after restarting the backend. |
| UI shows "Cannot reach the WarmRoute API" | Backend not running on :3000, or `VITE_API_BASE_URL` points elsewhere. The dev server proxies `/v1` to :3000. |
| Volunteer claim returns 401 | Token was revoked/replaced, or id/token mistyped. The coordinator can replace it on **Volunteers admin**. Tokens are shown once; the seed prints them and saves `.local/seed-volunteers.json`. |
| A delivery is stuck CLAIMED (volunteer vanished) | Coordinator: **Deliveries → Unassign** returns it to OPEN. |
| Allocation skips a request with `INVALID_SCORING_INPUT` | The shelter lacks valid capacity/occupancy; update the shelter. |
| Tests fail to connect | `npm run db:up` first. Tests refuse non-local endpoints. |
| `sam build` cannot find `@warmroute/shared` | Run through `bash infra/scripts/sam-local.sh` (it bundles with esbuild first via `npm run bundle -w backend`). |
| `sam local` first start is slow | It pulls the Lambda container image once. |
| Node warnings about engine | Project targets Node 22 (`.nvmrc`); Node 26 also ran the tests and local server here. |
| `npm run test:e2e` fails to launch the browser | Needs Google Chrome at `/Applications/Google Chrome.app` or set `CHROME_PATH`. |
| e2e tests fail on a stack with old data | Run through `npm run test:e2e` (it resets the table first); the suite assumes the seed baseline. |

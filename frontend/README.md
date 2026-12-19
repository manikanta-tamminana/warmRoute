# WarmRoute frontend

React 18 + Vite + TypeScript (strict) + Tailwind CSS v3. Talks to the backend only through the HTTP API in `docs/api-contract.md`; types and Zod schemas come from `@warmroute/shared`.

## Run
```
# from the repo root, once
npm install
# backend on :3000 (see root scripts), then
npm run dev -w frontend        # http://localhost:5173, /v1 is proxied to http://localhost:3000
npm run typecheck -w frontend
npm run build -w frontend
```
Set `VITE_API_BASE_URL` (see `.env.example`) to call an API on another origin; leave it empty to use the dev proxy.

## Auth
Sign in page: coordinator key (validated with `GET /v1/dashboard`) or volunteer id + token. Credentials are kept in `sessionStorage` only and are never logged. Public pages (inventory, shelters, requests, deliveries) work without signing in.

## Layout
`src/api/client.ts` typed fetch wrapper; `src/auth/*` session and context; `src/hooks/useAsync.ts` data hook; `src/pages/*`; `src/components/*`.

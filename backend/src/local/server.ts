/** Local HTTP server for development: same router as the Lambda functions, plain node:http. */
import { createServer } from 'node:http';
import { LIMITS } from '@warmroute/shared';
import { loadConfig } from '../config.js';
import { jsonLogger } from '../context.js';
import { createDocClient } from '../db.js';
import { handle } from '../router.js';
import { ensureTable } from './table.js';
import { loadDotEnv } from './env.js';

const MAX_DRAIN_BYTES = 10 * 1024 * 1024;
loadDotEnv();
const config = loadConfig();
const doc = createDocClient(config);
const port = Number(process.env.PORT ?? 3000);
const ctx = { doc, config, now: () => new Date(), log: jsonLogger };

if (!config.coordinatorKey) console.warn('COORDINATOR_KEY is not set: every coordinator operation will fail closed.');
await ensureTable(config);

const origin = config.corsOrigin ?? 'http://localhost:5173';
const cors = {
  'access-control-allow-origin': origin,
  'access-control-allow-headers': 'Content-Type, X-Coordinator-Key, X-Volunteer-Id, X-Volunteer-Token',
  'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  vary: 'Origin',
};

createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors).end();
    return;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size <= LIMITS.bodyMaxBytes) chunks.push(c as Buffer);
    else if (size > MAX_DRAIN_BYTES) {
      req.destroy(); // refuse to keep reading an absurdly large upload
      break;
    }
    // Between the limit and MAX_DRAIN_BYTES the rest is read and discarded so the client can finish
    // sending and still receive the 413 instead of a connection reset.
  }
  const url = new URL(req.url ?? '/', 'http://localhost');
  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v[0] : v;
  const out = await handle(ctx, {
    method: req.method ?? 'GET',
    path: url.pathname,
    headers,
    query: Object.fromEntries(url.searchParams),
    // Over the limit: hand the router a body one byte over so it answers 413 PAYLOAD_TOO_LARGE (after auth).
    body: size > LIMITS.bodyMaxBytes ? 'x'.repeat(LIMITS.bodyMaxBytes + 1) : chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined,
  });
  res.writeHead(out.status, { ...cors, 'content-type': 'application/json' });
  res.end(out.body === undefined ? undefined : JSON.stringify(out.body));
}).listen(port, () => console.log(`WarmRoute API listening on http://localhost:${port} (table ${config.tableName}, ${config.dynamoEndpoint ?? 'AWS'})`));

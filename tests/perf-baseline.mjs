// Local latency baseline (NOT a capacity claim): node server + DynamoDB Local in Docker on one laptop.
// Usage: node tests/perf-baseline.mjs   (needs the API on :3000 and a seeded table)
import { readFileSync } from 'node:fs';
const key = readFileSync(new URL('../.env', import.meta.url), 'utf8').match(/^COORDINATOR_KEY=(.*)$/m)[1];
const API = process.env.API ?? 'http://localhost:3000';
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];
async function bench(name, total, conc, fn) {
  const lat = []; let errors = 0; let next = 0; const t0 = performance.now();
  await Promise.all(Array.from({ length: conc }, async () => {
    while (next < total) { const i = next++; const s = performance.now(); try { const ok = await fn(i); if (!ok) errors++; } catch { errors++; } lat.push(performance.now() - s); }
  }));
  const secs = (performance.now() - t0) / 1000; lat.sort((a, b) => a - b);
  console.log(JSON.stringify({ name, total, concurrency: conc, rps: Math.round(total / secs), p50: +pct(lat, 50).toFixed(1), p95: +pct(lat, 95).toFixed(1), p99: +pct(lat, 99).toFixed(1), max: +lat[lat.length - 1].toFixed(1), errors }));
}
const H = { 'x-coordinator-key': key };
const get = (p, h = {}) => fetch(API + p, { headers: h }).then((r) => r.status);
await bench('GET /v1/health', 2000, 20, async () => (await get('/v1/health')) === 200);
await bench('GET /v1/tasks?status=OPEN', 500, 10, async () => (await get('/v1/tasks?status=OPEN&limit=25')) === 200);
await bench('GET /v1/inventory/summary', 300, 10, async () => (await get('/v1/inventory/summary')) === 200);
await bench('GET /v1/dashboard (coordinator)', 200, 5, async () => (await get('/v1/dashboard', H)) === 200);
const vols = [];
for (let i = 0; i < 40; i++) vols.push(await fetch(API + '/v1/volunteers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'P' + i, contact: 'c' }) }).then((r) => r.json()));
const task = (await fetch(API + '/v1/tasks?status=OPEN&limit=1').then((r) => r.json())).items[0];
let wins = 0;
await bench('POST claim (1 task, 40 volunteers; 1x200, rest 409)', 40, 40, async (i) => { const r = await fetch(`${API}/v1/tasks/${task.taskId}/claim`, { method: 'POST', headers: { 'x-volunteer-id': vols[i].volunteerId, 'x-volunteer-token': vols[i].token } }); if (r.status === 200) wins++; return r.status === 200 || r.status === 409; });
console.log(JSON.stringify({ claimWinners: wins }));
await bench('POST /v1/allocations/run (dry run)', 100, 4, async () => (await fetch(API + '/v1/allocations/run', { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: '{"dryRun":true}' })).status === 200);

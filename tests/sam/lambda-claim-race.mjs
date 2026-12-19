// Manual verification against `bash infra/scripts/sam-local.sh` (real Lambda containers + DynamoDB Local).
// Usage: node tests/sam/lambda-claim-race.mjs [N=25]   (reads COORDINATOR_KEY from .env)
import { readFileSync } from 'node:fs';
const key = readFileSync(new URL('../../.env', import.meta.url), 'utf8').match(/^COORDINATOR_KEY=(.*)$/m)[1];
const API = process.env.API ?? 'http://127.0.0.1:3000';
const N = Number(process.argv[2] ?? 25);
const call = async (m, p, { body, h = {} } = {}) => {
  const res = await fetch(API + p, { method: m, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...h }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); return { status: res.status, body: t ? JSON.parse(t) : undefined };
};
const C = { 'x-coordinator-key': key };
const t0 = Date.now();
const donor = (await call('POST', '/v1/donors', { body: { name: 'SAM Donor', contact: 'sam@example.test' }, h: C })).body.donorId;
await call('POST', '/v1/donations', { body: { donorId: donor, items: [{ category: 'FOOD', unit: 'u', quantity: 5 }] }, h: C });
const shelter = (await call('POST', '/v1/shelters', { body: { name: 'SAM Shelter', address: 'a', capacity: 10, occupants: 9, contact: 'c' }, h: C })).body.shelterId;
const req = (await call('POST', `/v1/shelters/${shelter}/requests`, { body: { category: 'FOOD', quantity: 5, severity: 'CRITICAL' }, h: C })).body.requestId;
await call('POST', '/v1/allocations/run', { body: {}, h: C });
const task = (await call('GET', '/v1/tasks?status=OPEN&limit=100')).body.items.find((t) => t.requestId === req);
if (!task) throw new Error('no task created');
const vols = await Promise.all(Array.from({ length: N }, (_, i) => call('POST', '/v1/volunteers', { body: { name: 'V' + i, contact: 'c' } }).then((r) => r.body)));
const res = await Promise.all(vols.map((v) => call('POST', `/v1/tasks/${task.taskId}/claim`, { h: { 'x-volunteer-id': v.volunteerId, 'x-volunteer-token': v.token } })));
const tally = res.reduce((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {});
const final = (await call('GET', `/v1/tasks/${task.taskId}`)).body;
const winner = res.findIndex((r) => r.status === 200);
const events = (await call('GET', `/v1/audit?entityType=TASK&entityId=${task.taskId}`, { h: C })).body.items.filter((e) => e.action === 'TASK_CLAIMED').length;
const bad = [];
if (tally[200] !== 1) bad.push('expected exactly one 200');
if (tally[409] !== N - 1) bad.push('expected N-1 conflicts');
if (final.claimedBy !== vols[winner]?.volunteerId) bad.push('owner mismatch');
if (events !== 1) bad.push('expected one TASK_CLAIMED audit event');
console.log(JSON.stringify({ N, statusTally: tally, finalStatus: final.status, claimEvents: events, seconds: (Date.now() - t0) / 1000, ok: bad.length === 0, problems: bad }));
process.exit(bad.length ? 1 : 0);

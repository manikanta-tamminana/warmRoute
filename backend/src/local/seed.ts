/**
 * SEED DATA generator for local demos. Everything created here is fictional sample data
 * (made-up organisations and example.test addresses). It writes through the same API router
 * the app uses, against DynamoDB Local only.
 *
 *   npm run seed            create the table if needed and add sample data
 *   npm run reset           drop and recreate the local table, then seed
 *   --no-allocate           do not run the initial allocation
 *
 * Volunteer tokens are shown once: they are printed and saved to .local/seed-volunteers.json
 * (git-ignored) so the demo can sign in.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfig } from '../config.js';
import { silentLogger } from '../context.js';
import { createDocClient } from '../db.js';
import { handle } from '../router.js';
import { loadDotEnv } from './env.js';
import { assertLocal, ensureTable } from './table.js';

loadDotEnv();
const config = loadConfig();
assertLocal(config);
if (!config.coordinatorKey) throw new Error('COORDINATOR_KEY must be set (see .env.example)');
const reset = process.argv.includes('--reset');
await ensureTable(config, { reset });

const ctx = { doc: createDocClient(config), config, now: () => new Date(), log: silentLogger };
async function api(method: string, path: string, body?: unknown, opts: { coordinator?: boolean } = { coordinator: true }) {
  const headers: Record<string, string> = body !== undefined ? { 'content-type': 'application/json' } : {};
  if (opts.coordinator !== false) headers['x-coordinator-key'] = config.coordinatorKey!;
  const res = await handle(ctx, { method, path, headers, query: {}, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

console.log('Seeding SEED DATA (fictional sample records) into', config.tableName, 'at', config.dynamoEndpoint);

const donors = [] as string[];
for (const name of ['Northside Community Pantry', 'Harbor Outfitters Co-op', 'Maple Street Church Drive']) {
  donors.push((await api('POST', '/v1/donors', { name, contact: 'donations@example.test' })).donorId);
}
const donate = (donorId: string, items: { category: string; unit: string; quantity: number }[]) =>
  api('POST', '/v1/donations', { donorId, items });
await donate(donors[0]!, [{ category: 'FOOD', unit: 'meals', quantity: 200 }, { category: 'DRINKING_WATER', unit: 'bottles', quantity: 150 }]);
await donate(donors[1]!, [{ category: 'BLANKETS_BEDDING', unit: 'blankets', quantity: 60 }, { category: 'CLOTHING', unit: 'coats', quantity: 80 }, { category: 'HEATING_SUPPLIES', unit: 'heaters', quantity: 20 }]);
await donate(donors[2]!, [{ category: 'HYGIENE_SANITATION', unit: 'kits', quantity: 100 }, { category: 'FOOD', unit: 'meals', quantity: 100 }]);

const shelters = [
  { name: 'Riverside Warming Center', address: '14 River Rd (sample)', capacity: 120, occupants: 118 },
  { name: 'St. Anne Family Shelter', address: '220 Oak Ave (sample)', capacity: 60, occupants: 41 },
  { name: 'Eastgate Overnight Lodge', address: '9 Eastgate Blvd (sample)', capacity: 90, occupants: 30 },
  { name: 'Veterans Hall Emergency Beds', address: '501 Union St (sample)', capacity: 45, occupants: 44 },
];
const sid: string[] = [];
for (const s of shelters) sid.push((await api('POST', '/v1/shelters', { ...s, contact: 'manager@example.test' })).shelterId);

const note = 'SEED DATA';
const requests = [
  [0, 'BLANKETS_BEDDING', 50, 'CRITICAL'], // together with request 4 asks for more blankets than exist (60)
  [0, 'FOOD', 120, 'HIGH'],
  [1, 'DRINKING_WATER', 80, 'MEDIUM'],
  [1, 'CLOTHING', 40, 'HIGH'],
  [2, 'BLANKETS_BEDDING', 40, 'LOW'],
  [3, 'HEATING_SUPPLIES', 30, 'CRITICAL'], // only 20 heaters exist: partial fulfilment
  [2, 'HYGIENE_SANITATION', 60, 'MEDIUM'],
  [3, 'FOOD', 250, 'MEDIUM'], // exceeds remaining food: insufficient inventory
] as const;
for (const [i, category, quantity, severity] of requests) {
  await api('POST', `/v1/shelters/${sid[i]}/requests`, { category, quantity, severity, note });
}

const volunteers: { name: string; volunteerId: string; token: string }[] = [];
for (const name of ['Asha (sample volunteer)', 'Ben (sample volunteer)', 'Carla (sample volunteer)']) {
  const v = await api('POST', '/v1/volunteers', { name, contact: 'volunteer@example.test' }, { coordinator: false });
  volunteers.push({ name, volunteerId: v.volunteerId, token: v.token });
}

if (!process.argv.includes('--no-allocate')) {
  const run = await api('POST', '/v1/allocations/run', {});
  console.log(`Initial allocation: ${run.totals.allocations} allocation(s), ${run.totals.unitsAllocated} units; ${run.skipped.length} request(s) not fully served`);
}

const dir = resolve(process.cwd(), '../.local');
mkdirSync(dir, { recursive: true });
writeFileSync(resolve(dir, 'seed-volunteers.json'), JSON.stringify(volunteers, null, 2), { mode: 0o600 });
console.log('\nSeed volunteers (token shown once; also saved to .local/seed-volunteers.json, git-ignored):');
for (const v of volunteers) console.log(`  ${v.name}\n    id:    ${v.volunteerId}\n    token: ${v.token}`);

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { donate, makeEnv, mkDonor, mkRequest, mkShelter, mkVolunteer, type Env } from '../helpers/env.js';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.teardown(); });

async function walk(path: string, query: Record<string, string>, coordinator = false, key = 'items'): Promise<any[]> {
  const out: any[] = []; let cursor: string | undefined; let pages = 0;
  do {
    const r = await env.call('GET', path, { coordinator, query: { ...query, ...(cursor ? { cursor } : {}) } });
    expect(r.status).toBe(200);
    out.push(...r.body[key]); cursor = r.body.nextCursor ?? undefined; pages++;
  } while (cursor && pages < 50);
  expect(cursor).toBeUndefined();
  return out;
}

describe('pagination', () => {
  it('walks every filtered list with cursors: no duplicates, no gaps, newest-first ordering where documented', async () => {
    const sh = await mkShelter(env);
    await donate(env, [{ category: 'FOOD', quantity: 500 }]);
    const reqIds: string[] = [];
    for (let i = 0; i < 12; i++) reqIds.push(await mkRequest(env, sh, { quantity: 2 }));
    await env.coord('POST', '/v1/allocations/run', {});
    for (let i = 0; i < 11; i++) await donate(env, [{ category: 'FOOD', quantity: 1 }]);

    const tasks = await walk('/v1/tasks', { status: 'OPEN', limit: '5' });
    expect(tasks).toHaveLength(12);
    expect(new Set(tasks.map((t) => t.taskId)).size).toBe(12);
    const times = tasks.map((t) => t.createdAt); expect([...times].sort().reverse()).toEqual(times);

    const reqs = await walk('/v1/requests', { status: 'ALLOCATED', limit: '4' });
    expect(new Set(reqs.map((r) => r.requestId))).toEqual(new Set(reqIds));
    const byShelter = await walk('/v1/requests', { shelterId: sh, limit: '3' });
    expect(byShelter).toHaveLength(12);

    const lots = await walk('/v1/inventory', { category: 'FOOD', limit: '5' });
    expect(lots).toHaveLength(12);
    expect(new Set(lots.map((l) => l.lotId)).size).toBe(12);
    const avail = await walk('/v1/inventory', { category: 'FOOD', availableOnly: 'true', limit: '3' });
    expect(avail.every((l) => l.quantityAvailable > 0)).toBe(true); // filtered pages may be short but must finish
    expect(avail).toHaveLength(12); // first lot (500) still has stock after 24 units allocated

    const audit = await walk('/v1/audit', { entityType: 'REQUEST', entityId: reqIds[0]!, limit: '1' }, true);
    expect(audit.map((a) => a.action)).toEqual(['REQUEST_ALLOCATED', 'REQUEST_CREATED']);
  });

  it('paginates volunteers, shelters and donors', async () => {
    for (let i = 0; i < 6; i++) await mkVolunteer(env, `PV${i}`);
    expect((await walk('/v1/volunteers', { limit: '2' }, true)).length).toBeGreaterThanOrEqual(6);
    for (let i = 0; i < 5; i++) await mkShelter(env, { name: `PS${i}` });
    expect((await walk('/v1/shelters', { limit: '2' })).length).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < 4; i++) await mkDonor(env, `PD${i}`);
    expect((await walk('/v1/donors', { limit: '2' }, true)).length).toBeGreaterThanOrEqual(4);
  });

  it('rejects out-of-range limits and cursors reused on a different query', async () => {
    for (const limit of ['0', '101', '-1', 'abc', '1.5']) expect([limit, (await env.call('GET', '/v1/tasks', { query: { status: 'OPEN', limit } })).status]).toEqual([limit, 400]);
    const p = await env.call('GET', '/v1/tasks', { query: { status: 'OPEN', limit: '1' } });
    expect(p.body.nextCursor).toBeTruthy();
    expect((await env.call('GET', '/v1/requests', { query: { status: 'OPEN', cursor: p.body.nextCursor } })).status).toBe(400);
    expect((await env.call('GET', '/v1/tasks', { query: { status: 'CLAIMED', cursor: p.body.nextCursor } })).status).toBe(400);
    expect((await env.call('GET', '/v1/tasks', { query: { status: 'OPEN', volunteerId: 'x' } })).status).toBe(400);
  });
});

describe('limits and odd input', () => {
  it('enforces documented boundaries exactly', async () => {
    const donor = await mkDonor(env);
    const item = (i: number) => ({ category: 'FOOD', unit: 'u', quantity: i + 1 });
    expect((await env.coord('POST', '/v1/donations', { donorId: donor, items: Array.from({ length: 20 }, (_, i) => item(i)) })).status).toBe(201);
    expect((await env.coord('POST', '/v1/donations', { donorId: donor, items: Array.from({ length: 21 }, (_, i) => item(i)) })).status).toBe(400);
    expect((await env.coord('POST', '/v1/donations', { donorId: donor, items: [{ category: 'FOOD', unit: 'u', quantity: 100000 }] })).status).toBe(201);
    expect((await env.coord('POST', '/v1/donations', { donorId: donor, items: [{ category: 'FOOD', unit: 'u', quantity: 100001 }] })).status).toBe(400);
    expect((await env.coord('POST', '/v1/donors', { name: 'x'.repeat(200), contact: 'c' })).status).toBe(201);
    expect((await env.coord('POST', '/v1/donors', { name: 'x'.repeat(201), contact: 'c' })).status).toBe(400);
    const sh = await mkShelter(env);
    expect((await env.coord('POST', `/v1/shelters/${sh}/requests`, { category: 'FOOD', quantity: 1, severity: 'LOW', note: 'n'.repeat(500) })).status).toBe(201);
    expect((await env.coord('POST', `/v1/shelters/${sh}/requests`, { category: 'FOOD', quantity: 1, severity: 'LOW', note: 'n'.repeat(501) })).status).toBe(400);
    expect((await env.coord('POST', '/v1/shelters', { name: 'a', address: 'b', capacity: 10000, occupants: 10000, contact: 'c' })).status).toBe(201);
    expect((await env.coord('POST', '/v1/shelters', { name: 'a', address: 'b', capacity: 10001, occupants: 0, contact: 'c' })).status).toBe(400);
  });

  it('handles non-object, null, array and typed-wrong bodies with 400, never 500', async () => {
    for (const raw of ['[]', 'null', '"str"', '12', 'true', '{"name":null,"contact":null}', '{"name":["a"],"contact":{"x":1}}', '{"name":"a","contact":"b","__proto__":{"admin":true}}']) {
      const r = await env.call('POST', '/v1/donors', { coordinator: true, rawBody: raw });
      expect([raw, r.status]).toEqual([raw, 400]);
    }
    expect((await env.coord('POST', '/v1/donations', { donorId: 5, items: 'x' })).status).toBe(400);
    expect((await env.call('POST', '/v1/donors', { coordinator: true })).status).toBe(400); // missing body
  });

  it('stores unicode and markup-like text verbatim as data (escaping is the renderer\'s job) and trims whitespace', async () => {
    const name = '  Zoë 🧤 <script>alert(1)</script> "quoted" \' ; DROP TABLE  ';
    const id = (await env.coord('POST', '/v1/shelters', { name, address: 'a', capacity: 5, occupants: 1, contact: 'c' })).body.shelterId;
    expect((await env.call('GET', `/v1/shelters/${id}`)).body.name).toBe(name.trim());
    expect((await env.coord('POST', '/v1/donors', { name: '   ', contact: 'c' })).status).toBe(400);
    expect((await env.coord('POST', '/v1/shelters', { name: 'x', address: 'a', capacity: 5, occupants: 1.5, contact: 'c' })).status).toBe(400);
    expect((await env.coord('POST', '/v1/shelters', { name: 'x', address: 'a', capacity: '5', occupants: 1, contact: 'c' })).status).toBe(400);
  });

  it('routing edge cases return the standard envelope', async () => {
    expect((await env.call('GET', '/v1/health/')).status).toBe(200);
    for (const p of ['/v1//health', '/v1/tasks/../x', '/', '/v2/health', '/v1/shelters/%00', '/v1/tasks/01HZX0000000000000000000AA/claim/extra']) {
      const r = await env.call('GET', p);
      expect([p, r.status === 404 || r.status === 400 || r.status === 405]).toEqual([p, true]);
      expect(r.body.error.requestId).toBeTruthy();
    }
    expect((await env.call('PUT', '/v1/shelters')).status).toBe(405);
  });

  it('documents (does not hide) the absence of an idempotency key: replaying a donation creates a second one', async () => {
    const donor = await mkDonor(env);
    const body = { donorId: donor, items: [{ category: 'HYGIENE_SANITATION', unit: 'kit', quantity: 4 }] };
    const a = await env.coord('POST', '/v1/donations', body); const b = await env.coord('POST', '/v1/donations', body);
    expect(a.body.donation.donationId).not.toBe(b.body.donation.donationId);
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { donate, makeEnv, mkDonor, mkRequest, mkShelter, mkVolunteer, COORDINATOR_KEY, type Env } from '../helpers/env.js';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.teardown(); });

const donation = (donorId: string) => ({ donorId, items: [{ category: 'FOOD', unit: 'kg', quantity: 5 }] });

describe('coordinator authorization', () => {
  it('rejects missing and invalid coordinator keys on protected endpoints (fail closed)', async () => {
    const donor = await mkDonor(env);
    const shelter = await mkShelter(env);
    const protectedCalls: [string, string, unknown][] = [
      ['POST', '/v1/donations', donation(donor)],
      ['POST', `/v1/shelters/${shelter}/requests`, { category: 'FOOD', quantity: 1, severity: 'LOW' }],
      ['POST', '/v1/shelters', { name: 'x', address: 'y', capacity: 1, occupants: 0, contact: 'z' }],
      ['PATCH', `/v1/shelters/${shelter}`, { occupants: 1 }],
      ['POST', '/v1/allocations/run', {}],
      ['GET', '/v1/dashboard', undefined], ['GET', '/v1/audit', undefined], ['GET', '/v1/volunteers', undefined],
      ['GET', '/v1/donors', undefined], ['POST', '/v1/donors', { name: 'a', contact: 'b' }],
      ['POST', `/v1/volunteers/${donor}/token`, undefined], ['DELETE', `/v1/volunteers/${donor}/token`, undefined],
    ];
    for (const [m, p, body] of protectedCalls) {
      const none = await env.call(m, p, body !== undefined ? { body } : {});
      const wrong = await env.call(m, p, { coordinator: 'wrong-key', ...(body !== undefined ? { body } : {}) });
      expect([m, p, none.status]).toEqual([m, p, 401]);
      expect([m, p, wrong.status]).toEqual([m, p, 401]);
      expect(none.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('unauthorized donation attempts create no inventory', async () => {
    const before = (await env.call('GET', '/v1/inventory/summary')).body.rows.reduce((s: number, r: any) => s + r.quantityTotal, 0);
    const donor = await mkDonor(env);
    await env.call('POST', '/v1/donations', { body: donation(donor) });
    await env.call('POST', '/v1/donations', { coordinator: 'nope', body: donation(donor) });
    const after = (await env.call('GET', '/v1/inventory/summary')).body.rows.reduce((s: number, r: any) => s + r.quantityTotal, 0);
    expect(after).toBe(before);
  });

  it('an invalid coordinator key is rejected even on public endpoints', async () => {
    expect((await env.call('GET', '/v1/shelters', { coordinator: 'wrong' })).status).toBe(401);
  });

  it('fails closed when no coordinator secret is configured', async () => {
    const e = await makeEnv();
    try {
      e.ctx.config.coordinatorKey = undefined;
      const r = await e.call('GET', '/v1/dashboard', { headers: { 'x-coordinator-key': '' } });
      expect(r.status).toBe(401);
      const r2 = await e.call('GET', '/v1/dashboard', { headers: { 'x-coordinator-key': COORDINATOR_KEY } });
      expect(r2.status).toBe(401);
    } finally { await e.teardown(); }
  });
});

describe('volunteer authentication', () => {
  it('rejects missing, unknown and wrong credentials with the same 401', async () => {
    await donate(env, [{ category: 'FOOD', quantity: 5 }]);
    await mkRequest(env, await mkShelter(env), { quantity: 5 });
    await env.coord('POST', '/v1/allocations/run', {});
    const taskId = (await env.call('GET', '/v1/tasks', { query: { status: 'OPEN' } })).body.items[0].taskId;
    const v = await mkVolunteer(env);
    const attempts: Record<string, string>[] = [
      {}, { 'x-volunteer-id': v.id }, { 'x-volunteer-token': v.token },
      { 'x-volunteer-id': v.id, 'x-volunteer-token': 'wrong' },
      { 'x-volunteer-id': '01HZX0000000000000000000AA', 'x-volunteer-token': v.token },
      { 'x-coordinator-key': COORDINATOR_KEY }, // the coordinator secret grants nothing on volunteer actions
    ];
    const bodies = new Set<string>();
    for (const headers of attempts) {
      const r = await env.call('POST', `/v1/tasks/${taskId}/claim`, { headers });
      expect(r.status).toBe(401);
      bodies.add(JSON.stringify({ ...r.body.error, requestId: undefined }));
    }
    expect(bodies.size).toBe(1); // no enumeration: identical error for every failure
    expect((await env.call('GET', `/v1/tasks/${taskId}`)).body.status).toBe('OPEN');
  });

  it('replaced and revoked tokens stop working immediately; replacement restores access', async () => {
    const v = await mkVolunteer(env);
    const me = (t: string) => env.volunteer(v.id, t)('POST', '/v1/tasks/01HZX0000000000000000000AA/claim');
    expect((await me(v.token)).status).toBe(404); // authenticated (task unknown)
    const replaced = await env.coord('POST', `/v1/volunteers/${v.id}/token`);
    expect(replaced.status).toBe(200);
    expect((await me(v.token)).status).toBe(401); // old token dead
    expect((await me(replaced.body.token)).status).toBe(404);
    expect((await env.coord('DELETE', `/v1/volunteers/${v.id}/token`)).status).toBe(204);
    expect((await env.coord('DELETE', `/v1/volunteers/${v.id}/token`)).status).toBe(204); // idempotent
    expect((await me(replaced.body.token)).status).toBe(401);
    const again = await env.coord('POST', `/v1/volunteers/${v.id}/token`);
    expect((await me(again.body.token)).status).toBe(404);
    expect((await env.coord('POST', '/v1/volunteers/01HZX0000000000000000000AA/token')).status).toBe(404);
  });
});

describe('secret and PII exposure', () => {
  it('never stores plaintext tokens, never returns tokens or hashes after creation', async () => {
    const v = await mkVolunteer(env, 'Exposure Test');
    const raw = await env.scanAll();
    const stored = raw.find((i) => i.volunteerId === v.id)!;
    expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(raw)).not.toContain(v.token);
    expect(v.token.length).toBeGreaterThanOrEqual(43); // 256 bits base64url

    const listing = await env.coord('GET', '/v1/volunteers');
    const text = JSON.stringify(listing.body);
    expect(text).not.toContain(v.token);
    expect(text).not.toContain(stored.tokenHash);
    expect(text).not.toContain('tokenHash');
    expect(listing.body.items.find((x: any) => x.volunteerId === v.id).hasActiveToken).toBe(true);

    const everything = JSON.stringify([
      (await env.coord('GET', '/v1/audit')).body, (await env.coord('GET', '/v1/dashboard')).body,
      (await env.call('GET', '/v1/tasks')).body, (await env.call('GET', '/v1/shelters')).body,
    ]);
    expect(everything).not.toContain(v.token);
    expect(everything).not.toContain(stored.tokenHash);
    expect(everything).not.toContain(COORDINATOR_KEY);
    expect(everything).not.toContain('@example.test'); // no contact data in these views
  });

  it('error responses never leak stack traces, table names or keys', async () => {
    const r = await env.call('GET', '/v1/requests/TASK%23x');
    expect(r.status).toBe(400);
    const text = JSON.stringify({ ...r.body.error, requestId: undefined });
    expect(text).not.toMatch(/stack|WarmRouteTest|\bPK\b|\bSK\b|at \w+ \(/);
  });
});

describe('input hardening', () => {
  it('rejects non-JSON, malformed JSON, unknown fields, wrong content type and oversize bodies', async () => {
    const donor = await mkDonor(env);
    expect((await env.call('POST', '/v1/donations', { coordinator: true, rawBody: '{bad' })).status).toBe(400);
    expect((await env.call('POST', '/v1/donations', { coordinator: true, headers: { 'content-type': 'text/plain' }, rawBody: JSON.stringify(donation(donor)) })).status).toBe(400);
    expect((await env.call('POST', '/v1/donations', { coordinator: true, body: { ...donation(donor), extra: 1 } })).status).toBe(400);
    expect((await env.call('POST', '/v1/donors', { coordinator: true, rawBody: JSON.stringify({ name: 'x'.repeat(70_000), contact: 'c' }) })).status).toBe(413);
  });
  it('maps unknown routes to 404 and wrong methods to 405 in the standard envelope', async () => {
    const nf = await env.call('GET', '/v1/nope');
    expect(nf.status).toBe(404);
    expect(nf.body.error.code).toBe('NOT_FOUND');
    expect((await env.call('DELETE', '/v1/tasks')).status).toBe(405);
  });
  it('rejects tampered cursors', async () => {
    expect((await env.call('GET', '/v1/shelters', { query: { cursor: 'garbage' } })).status).toBe(400);
    const forged = Buffer.from(JSON.stringify({ k: 'shelters', key: { PK: 'TASK#x', SK: 'META' } })).toString('base64url');
    expect((await env.call('GET', '/v1/shelters', { query: { cursor: forged } })).status).toBe(400);
  });
  it('paginates with a cursor', async () => {
    for (let i = 0; i < 3; i++) await mkShelter(env, { name: `Page ${i}` });
    const p1 = await env.call('GET', '/v1/shelters', { query: { limit: '2' } });
    expect(p1.body.items).toHaveLength(2);
    expect(p1.body.nextCursor).toBeTruthy();
    const p2 = await env.call('GET', '/v1/shelters', { query: { limit: '2', cursor: p1.body.nextCursor } });
    expect(p2.body.items.length).toBeGreaterThan(0);
    expect(p2.body.items[0].shelterId).not.toBe(p1.body.items[0].shelterId);
  });
});

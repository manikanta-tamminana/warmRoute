import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkInvariants, donate, makeEnv, mkRequest, mkShelter, mkVolunteer, type Env } from '../helpers/env.js';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.teardown(); });

describe('request cancellation', () => {
  it('cancels an untouched OPEN request, removes it from active lists, and audits it', async () => {
    const id = await mkRequest(env, await mkShelter(env), { quantity: 5 });
    expect((await env.call('POST', `/v1/requests/${id}/cancel`)).status).toBe(401);
    const r = await env.coord('POST', `/v1/requests/${id}/cancel`);
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('CANCELLED');
    expect(r.body.urgency).toBeNull();
    const open = await env.call('GET', '/v1/requests', { query: { status: 'OPEN' } });
    expect(open.body.items.some((x: any) => x.requestId === id)).toBe(false);
    expect((await env.coord('POST', `/v1/requests/${id}/cancel`)).status).toBe(409); // already cancelled
    const audit = (await env.coord('GET', '/v1/audit', undefined, { entityType: 'REQUEST', entityId: id })).body.items.map((e: any) => e.action);
    expect(audit).toEqual(['REQUEST_CANCELLED', 'REQUEST_CREATED']);
    // A cancelled request is never allocated.
    await donate(env, [{ category: 'FOOD', quantity: 10 }]);
    expect((await env.coord('POST', '/v1/allocations/run', {})).body.totals.allocations).toBe(0);
  });
  it('refuses to cancel a request that already has allocated stock; 404 for unknown', async () => {
    await donate(env, [{ category: 'CLOTHING', quantity: 3 }]);
    const id = await mkRequest(env, await mkShelter(env), { category: 'CLOTHING', quantity: 3 });
    await env.coord('POST', '/v1/allocations/run', {});
    expect((await env.coord('POST', `/v1/requests/${id}/cancel`)).status).toBe(409);
    expect((await env.call('GET', `/v1/requests/${id}`)).body.status).toBe('ALLOCATED');
    expect((await env.coord('POST', '/v1/requests/01HZX0000000000000000000AA/cancel')).status).toBe(404);
    expect(await checkInvariants(env)).toEqual([]);
  });
});

describe('coordinator task recovery', () => {
  it('unassigns a claimed/in-transit task so another volunteer can claim it', async () => {
    const e = await makeEnv();
    try {
      await donate(e, [{ category: 'FOOD', quantity: 5 }]);
      await mkRequest(e, await mkShelter(e), { quantity: 5 });
      await e.coord('POST', '/v1/allocations/run', {});
      const id = (await e.call('GET', '/v1/tasks', { query: { status: 'OPEN' } })).body.items[0].taskId;
      expect((await e.coord('POST', `/v1/tasks/${id}/unassign`)).status).toBe(409); // OPEN: nothing to unassign
      const a = await mkVolunteer(e, 'A'); const b = await mkVolunteer(e, 'B');
      await e.volunteer(a.id, a.token)('POST', `/v1/tasks/${id}/claim`);
      await e.volunteer(a.id, a.token)('POST', `/v1/tasks/${id}/status`, { status: 'IN_TRANSIT' });
      expect((await e.call('POST', `/v1/tasks/${id}/unassign`)).status).toBe(401);
      const un = await e.coord('POST', `/v1/tasks/${id}/unassign`);
      expect(un.body).toMatchObject({ status: 'OPEN', claimedBy: null, claimedAt: null, inTransitAt: null });
      // The previous owner can no longer advance it; the other volunteer can claim and finish.
      expect((await e.volunteer(a.id, a.token)('POST', `/v1/tasks/${id}/status`, { status: 'DELIVERED' })).status).toBe(403);
      expect((await e.volunteer(b.id, b.token)('POST', `/v1/tasks/${id}/claim`)).body.claimedBy).toBe(b.id);
      const actions = (await e.coord('GET', '/v1/audit', undefined, { entityType: 'TASK', entityId: id })).body.items.map((x: any) => x.action);
      expect(actions).toContain('TASK_UNASSIGNED');
      expect(await checkInvariants(e)).toEqual([]);
    } finally { await e.teardown(); }
  });
  it('cannot unassign a delivered task', async () => {
    const e = await makeEnv();
    try {
      await donate(e, [{ category: 'FOOD', quantity: 5 }]);
      await mkRequest(e, await mkShelter(e), { quantity: 5 });
      await e.coord('POST', '/v1/allocations/run', {});
      const id = (await e.call('GET', '/v1/tasks', { query: { status: 'OPEN' } })).body.items[0].taskId;
      const a = await mkVolunteer(e); const va = e.volunteer(a.id, a.token);
      await va('POST', `/v1/tasks/${id}/claim`); await va('POST', `/v1/tasks/${id}/status`, { status: 'IN_TRANSIT' }); await va('POST', `/v1/tasks/${id}/status`, { status: 'DELIVERED' });
      expect((await e.coord('POST', `/v1/tasks/${id}/unassign`)).status).toBe(409);
      expect((await e.call('GET', `/v1/tasks/${id}`)).body.status).toBe('DELIVERED');
    } finally { await e.teardown(); }
  });
});

describe('dashboard volunteer activity and allocated stock', () => {
  it('reports allocated quantities and per-volunteer activity from real data', async () => {
    const e = await makeEnv();
    try {
      const empty = (await e.coord('GET', '/v1/dashboard')).body;
      expect(empty.volunteers).toEqual({ registered: 0, withActiveToken: 0, activeNow: 0 });
      expect(empty.volunteerActivity).toEqual([]);
      await donate(e, [{ category: 'FOOD', quantity: 30 }]);
      const sh = await mkShelter(e);
      await mkRequest(e, sh, { quantity: 10 }); await mkRequest(e, sh, { quantity: 10 });
      await e.coord('POST', '/v1/allocations/run', {});
      const tasks = (await e.call('GET', '/v1/tasks', { query: { status: 'OPEN' } })).body.items;
      const a = await mkVolunteer(e, 'Alice'); const b = await mkVolunteer(e, 'Bob'); await mkVolunteer(e, 'Idle');
      const va = e.volunteer(a.id, a.token);
      await va('POST', `/v1/tasks/${tasks[0].taskId}/claim`); await va('POST', `/v1/tasks/${tasks[0].taskId}/status`, { status: 'IN_TRANSIT' }); await va('POST', `/v1/tasks/${tasks[0].taskId}/status`, { status: 'DELIVERED' });
      await e.volunteer(b.id, b.token)('POST', `/v1/tasks/${tasks[1].taskId}/claim`);
      await e.coord('DELETE', `/v1/volunteers/${a.id}/token`);
      const d = (await e.coord('GET', '/v1/dashboard')).body;
      expect(d.volunteers).toEqual({ registered: 3, withActiveToken: 2, activeNow: 1 });
      expect(d.volunteerActivity).toEqual([
        { volunteerId: a.id, name: 'Alice', claimed: 0, inTransit: 0, delivered: 1 },
        { volunteerId: b.id, name: 'Bob', claimed: 1, inTransit: 0, delivered: 0 },
      ]);
      const food = d.inventory.find((r: any) => r.category === 'FOOD');
      expect(food).toMatchObject({ quantityTotal: 30, quantityAvailable: 10, quantityAllocated: 20 });
      expect(d).toMatchObject({ allocatedUnits: 20, deliveredUnits: 10, completedDeliveries: 1, activeDeliveries: 1 });
    } finally { await e.teardown(); }
  });
});

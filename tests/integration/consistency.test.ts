import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CATEGORIES } from '@warmroute/shared';
import { checkInvariants, donate, makeEnv, mkRequest, mkShelter, mkVolunteer, type Env } from '../helpers/env.js';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.teardown(); });

describe('dashboard and audit consistency against the raw table', () => {
  it('every dashboard figure equals the value recomputed from stored items after a mixed workload', async () => {
    const [s1, s2] = [await mkShelter(env, { occupants: 90 }), await mkShelter(env, { occupants: 10 })];
    await donate(env, [{ category: 'FOOD', quantity: 50 }, { category: 'CLOTHING', quantity: 20 }, { category: 'DRINKING_WATER', quantity: 5 }]);
    const r1 = await mkRequest(env, s1, { quantity: 30, severity: 'CRITICAL' });
    await mkRequest(env, s2, { category: 'CLOTHING', quantity: 30, severity: 'LOW' });
    await mkRequest(env, s2, { category: 'HEATING_SUPPLIES', quantity: 3 });
    const cancelMe = await mkRequest(env, s1, { category: 'BLANKETS_BEDDING', quantity: 4 });
    await env.coord('POST', `/v1/requests/${cancelMe}/cancel`);
    await env.coord('POST', '/v1/allocations/run', {});
    const [a, b] = [await mkVolunteer(env, 'A'), await mkVolunteer(env, 'B')];
    const tasks = (await env.call('GET', '/v1/tasks', { query: { status: 'OPEN' } })).body.items as any[];
    const foodTask = tasks.find((t) => t.requestId === r1);
    const va = env.volunteer(a.id, a.token);
    await va('POST', `/v1/tasks/${foodTask.taskId}/claim`); await va('POST', `/v1/tasks/${foodTask.taskId}/status`, { status: 'IN_TRANSIT' }); await va('POST', `/v1/tasks/${foodTask.taskId}/status`, { status: 'DELIVERED' });
    const other = tasks.find((t) => t.taskId !== foodTask.taskId);
    await env.volunteer(b.id, b.token)('POST', `/v1/tasks/${other.taskId}/claim`);

    const d = (await env.coord('GET', '/v1/dashboard')).body;
    const items = await env.scanAll();
    const of = (e: string) => items.filter((i) => i.entity === e);
    const sum = (xs: any[], f: string) => xs.reduce((s, x) => s + x[f], 0);
    expect(d.donatedUnits).toBe(sum(of('InventoryLot'), 'quantityTotal'));
    expect(d.availableUnits).toBe(sum(of('InventoryLot'), 'quantityAvailable'));
    expect(d.allocatedUnits).toBe(sum(of('SupplyRequest'), 'quantityAllocated'));
    expect(d.deliveredUnits).toBe(sum(of('DeliveryTask').filter((t) => t.status === 'DELIVERED'), 'quantity'));
    expect(d.shelters).toBe(of('Shelter').length);
    expect(d.pendingRequests).toBe(of('SupplyRequest').filter((r) => ['OPEN', 'PARTIALLY_ALLOCATED'].includes(r.status)).length);
    for (const s of ['OPEN', 'CLAIMED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED']) expect(d.tasks[s]).toBe(of('DeliveryTask').filter((t) => t.status === s).length);
    expect(d.activeDeliveries + d.completedDeliveries).toBe(of('DeliveryTask').length);
    for (const c of CATEGORIES) {
      const lots = of('InventoryLot').filter((l) => l.category === c);
      expect(d.inventory.find((r: any) => r.category === c)).toMatchObject({ quantityTotal: sum(lots, 'quantityTotal'), quantityAvailable: sum(lots, 'quantityAvailable'), quantityAllocated: sum(lots, 'quantityTotal') - sum(lots, 'quantityAvailable'), lots: lots.length });
    }
    expect(d.topRequests.length).toBeLessThanOrEqual(5);
    expect(d.topRequests.map((r: any) => r.urgency.score)).toEqual([...d.topRequests.map((r: any) => r.urgency.score)].sort((x: number, y: number) => y - x));
    expect(d.volunteerActivity).toEqual(expect.arrayContaining([expect.objectContaining({ volunteerId: a.id, delivered: 1 }), expect.objectContaining({ volunteerId: b.id, claimed: 1 })]));
    expect(await checkInvariants(env)).toEqual([]);
  });

  it('every committed state change has audit events; allocation events share one correlation id; failures write none', async () => {
    const e = await makeEnv();
    try {
      await donate(e, [{ category: 'FOOD', quantity: 10 }]);
      const sh = await mkShelter(e); const req = await mkRequest(e, sh, { quantity: 10 });
      const before = (await e.scanAll()).filter((i) => i.entity === 'AuditEvent').length;
      const run = (await e.coord('POST', '/v1/allocations/run', {})).body;
      const events = (await e.scanAll()).filter((i) => i.entity === 'AuditEvent');
      const allocEvents = events.filter((x) => ['ALLOCATION_CREATED', 'REQUEST_ALLOCATED', 'LOT_ALLOCATED', 'TASK_CREATED'].includes(x.action));
      expect(allocEvents).toHaveLength(4);
      expect(new Set(allocEvents.map((x) => x.correlationId)).size).toBe(1);
      expect(events.length - before).toBe(5); // 4 entity events + the run record event
      expect(run.runId).toBeTruthy();

      // A battery of failing operations adds nothing to the audit table.
      const taskId = (await e.call('GET', '/v1/tasks', { query: { status: 'OPEN' } })).body.items[0].taskId;
      const v = await mkVolunteer(e); const w = await mkVolunteer(e);
      await e.volunteer(v.id, v.token)('POST', `/v1/tasks/${taskId}/claim`);
      const base = (await e.scanAll()).filter((i) => i.entity === 'AuditEvent').length;
      await e.volunteer(w.id, w.token)('POST', `/v1/tasks/${taskId}/claim`);                      // 409
      await e.volunteer(w.id, w.token)('POST', `/v1/tasks/${taskId}/status`, { status: 'IN_TRANSIT' }); // 403
      await e.volunteer(v.id, v.token)('POST', `/v1/tasks/${taskId}/status`, { status: 'DELIVERED' });  // 409
      await e.volunteer(v.id, 'bad')('POST', `/v1/tasks/${taskId}/claim`);                         // 401
      await e.coord('POST', `/v1/requests/${req}/cancel`);                                         // 409
      await e.call('POST', '/v1/donations', { body: {} });                                         // 401
      await e.coord('POST', '/v1/donations', { donorId: 'nope', items: [] });                      // 400
      await e.coord('PATCH', `/v1/shelters/${sh}`, { occupants: 9999 });                           // 400
      expect((await e.scanAll()).filter((i) => i.entity === 'AuditEvent').length).toBe(base);
      // Idempotent repeat claim by the owner writes none either (covered in tasks.test.ts); audit stays immutable: no updates.
      const claimEv = (await e.scanAll()).filter((i) => i.action === 'TASK_CLAIMED');
      expect(claimEv).toHaveLength(1);
    } finally { await e.teardown(); }
  });

  it('inventory movements are fully traceable through LOT audit events', async () => {
    const e = await makeEnv();
    try {
      const d = await donate(e, [{ category: 'FOOD', quantity: 20 }]);
      const lotId = d.lots[0]!.lotId;
      await mkRequest(e, await mkShelter(e), { quantity: 12 });
      await e.coord('POST', '/v1/allocations/run', {});
      const trail = (await e.coord('GET', '/v1/audit', undefined, { entityType: 'LOT', entityId: lotId })).body.items;
      expect(trail.map((x: any) => x.action)).toEqual(['LOT_ALLOCATED', 'LOT_RECEIVED']);
      expect(trail[1].summary).toContain('20');
      expect(trail[0].summary).toContain('12');
      expect((await e.coord('GET', '/v1/audit', undefined, { entityType: 'LOT' })).body.items.length).toBe(2);
    } finally { await e.teardown(); }
  });
});

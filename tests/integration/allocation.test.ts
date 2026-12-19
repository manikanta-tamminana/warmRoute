import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkInvariants, donate, makeEnv, mkRequest, mkShelter, type Env } from '../helpers/env.js';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.teardown(); });

describe('donations and inventory', () => {
  it('registers a donation and exposes available inventory by category', async () => {
    await donate(env, [{ category: 'FOOD', unit: 'kg', quantity: 40 }, { category: 'BLANKETS_BEDDING', quantity: 15 }]);
    const food = await env.call('GET', '/v1/inventory', { query: { category: 'FOOD', availableOnly: 'true' } });
    expect(food.status).toBe(200);
    expect(food.body.items).toHaveLength(1);
    expect(food.body.items[0]).toMatchObject({ category: 'FOOD', quantityTotal: 40, quantityAvailable: 40, unit: 'kg' });
    const summary = await env.call('GET', '/v1/inventory/summary');
    expect(summary.body.rows.find((r: any) => r.category === 'BLANKETS_BEDDING').quantityAvailable).toBe(15);
    expect(await checkInvariants(env)).toEqual([]);
  });

  it('writes audit events for the donation and each lot, sharing a correlation id', async () => {
    const d = await donate(env, [{ category: 'CLOTHING', quantity: 7 }]);
    const events = (await env.scanAll()).filter((i) => i.entity === 'AuditEvent' && [d.donation.donationId, d.lots[0]!.lotId].includes(i.entityId));
    expect(events.map((e) => e.action).sort()).toEqual(['DONATION_REGISTERED', 'LOT_RECEIVED']);
    expect(new Set(events.map((e) => e.correlationId)).size).toBe(1);
  });

  it('rejects invalid donation bodies and unknown donors without writing anything', async () => {
    const before = (await env.scanAll()).length;
    const bad = await env.coord('POST', '/v1/donations', { donorId: '01HZX0000000000000000000AA', items: [{ category: 'FOOD', unit: 'kg', quantity: 5 }] });
    expect(bad.status).toBe(400);
    const bad2 = await env.coord('POST', '/v1/donations', { donorId: 'x', items: [{ category: 'MEDICINE', unit: 'kg', quantity: -1 }] });
    expect(bad2.status).toBe(400);
    expect(bad2.body.error.code).toBe('VALIDATION_ERROR');
    expect((await env.scanAll()).length).toBe(before);
  });
});

describe('shelters', () => {
  it('hides contact from public reads and shows it to the coordinator', async () => {
    const id = await mkShelter(env, { name: 'Contact Test' });
    const pub = await env.call('GET', `/v1/shelters/${id}`);
    expect(pub.body.contact).toBeUndefined();
    expect(JSON.stringify(pub.body)).not.toContain('shelter@example.test');
    const priv = await env.coord('GET', `/v1/shelters/${id}`);
    expect(priv.body.contact).toBe('shelter@example.test');
    const list = await env.call('GET', '/v1/shelters');
    expect(JSON.stringify(list.body)).not.toContain('shelter@example.test');
  });

  it('updates occupancy and enforces occupants <= capacity (including merged updates)', async () => {
    const id = await mkShelter(env, { capacity: 20, occupants: 5 });
    expect((await env.coord('PATCH', `/v1/shelters/${id}`, { occupants: 18 })).body.occupants).toBe(18);
    expect((await env.coord('PATCH', `/v1/shelters/${id}`, { occupants: 21 })).status).toBe(400);
    expect((await env.coord('PATCH', `/v1/shelters/${id}`, { capacity: 10 })).status).toBe(400); // 18 > 10
    expect((await env.coord('PATCH', `/v1/shelters/${id}`, { capacity: 0 })).status).toBe(400);
    expect((await env.coord('PATCH', `/v1/shelters/${id}`, { occupants: -1 })).status).toBe(400);
    expect((await env.call('PATCH', `/v1/shelters/${id}`, { body: { occupants: 1 } })).status).toBe(401);
  });
});

describe('allocation engine', () => {
  it('allocates by urgency, supports partial fulfilment and never oversells', async () => {
    const e = await makeEnv();
    try {
      await donate(e, [{ category: 'FOOD', quantity: 100 }]);
      const crowded = await mkShelter(e, { name: 'Crowded', capacity: 100, occupants: 100 });
      const quiet = await mkShelter(e, { name: 'Quiet', capacity: 100, occupants: 10 });
      const urgent = await mkRequest(e, crowded, { category: 'FOOD', quantity: 70, severity: 'CRITICAL' });
      const lessUrgent = await mkRequest(e, quiet, { category: 'FOOD', quantity: 70, severity: 'LOW' });

      const dry = await e.coord('POST', '/v1/allocations/run', { dryRun: true });
      expect(dry.status).toBe(200);
      expect(dry.body.dryRun).toBe(true);
      expect(dry.body.runId).toBeNull();
      const before = (await e.scanAll()).length;

      const run = await e.coord('POST', '/v1/allocations/run', {});
      expect(run.status).toBe(200);
      expect(run.body.allocations.map((a: any) => [a.requestId, a.quantity])).toEqual([[urgent, 70], [lessUrgent, 30]]);
      expect(run.body.allocations[0].scoreBreakdown).toHaveLength(4);
      expect(run.body.totals.unitsAllocated).toBe(100);
      const sum = run.body.allocations[0].scoreBreakdown.reduce((s: number, c: any) => s + c.contribution, 0);
      expect(run.body.allocations[0].score).toBe(Math.floor(sum / 100));
      const second = run.body.requests.find((r: any) => r.requestId === lessUrgent);
      expect(second).toMatchObject({ outcome: 'PARTIALLY_ALLOCATED', allocatedThisRun: 30, remainingAfterRun: 40, reason: 'INSUFFICIENT_INVENTORY' });
      expect(before).toBeLessThan((await e.scanAll()).length);

      const r1 = await e.call('GET', `/v1/requests/${urgent}`);
      expect(r1.body).toMatchObject({ status: 'ALLOCATED', quantityAllocated: 70, remaining: 0 });
      const r2 = await e.call('GET', `/v1/requests/${lessUrgent}`);
      expect(r2.body).toMatchObject({ status: 'PARTIALLY_ALLOCATED', quantityAllocated: 30, remaining: 40 });
      expect((await e.call('GET', '/v1/tasks', { query: { status: 'OPEN' } })).body.items).toHaveLength(2);
      expect((await e.call('GET', `/v1/requests/${urgent}/allocations`)).body.items).toHaveLength(1);
      expect(await checkInvariants(e)).toEqual([]);

      // Inventory is exhausted: a second run allocates nothing and creates no tasks.
      const again = await e.coord('POST', '/v1/allocations/run', {});
      expect(again.body.totals.allocations).toBe(0);
      expect(again.body.skipped).toEqual([{ requestId: lessUrgent, reason: 'INSUFFICIENT_INVENTORY' }]);

      // More stock arrives: the partially allocated request is completed by the next run.
      await donate(e, [{ category: 'FOOD', quantity: 100 }]);
      const third = await e.coord('POST', '/v1/allocations/run', {});
      expect(third.body.allocations.map((a: any) => a.quantity)).toEqual([40]);
      expect((await e.call('GET', `/v1/requests/${lessUrgent}`)).body.status).toBe('ALLOCATED');
      expect(await checkInvariants(e)).toEqual([]);

      const hist = await e.coord('GET', '/v1/allocations/runs');
      expect(hist.body.items.length).toBe(3);
    } finally { await e.teardown(); }
  });

  it('draws from several lots oldest-first and is deterministic on score ties', async () => {
    const e = await makeEnv();
    try {
      const l1 = await donate(e, [{ category: 'CLOTHING', quantity: 5 }]);
      await new Promise((r) => setTimeout(r, 5));
      const l2 = await donate(e, [{ category: 'CLOTHING', quantity: 5 }]);
      const sh = await mkShelter(e);
      const first = await mkRequest(e, sh, { category: 'CLOTHING', quantity: 4, severity: 'HIGH' });
      await new Promise((r) => setTimeout(r, 5));
      const second = await mkRequest(e, sh, { category: 'CLOTHING', quantity: 4, severity: 'HIGH' });
      e.clock.now = new Date(); // freeze: the two requests tie on score except waiting time
      const run = await e.coord('POST', '/v1/allocations/run', {});
      expect(run.body.requests.map((r: any) => r.requestId)).toEqual([first, second]); // older request first
      expect(run.body.allocations.map((a: any) => [a.lotId, a.quantity])).toEqual([
        [l1.lots[0]!.lotId, 4], [l1.lots[0]!.lotId, 1], [l2.lots[0]!.lotId, 3],
      ]);
      expect(await checkInvariants(e)).toEqual([]);
    } finally { await e.teardown(); }
  });

  it('keeps categories separate and skips requests with no stock', async () => {
    const e = await makeEnv();
    try {
      await donate(e, [{ category: 'FOOD', quantity: 10 }]);
      const sh = await mkShelter(e);
      const water = await mkRequest(e, sh, { category: 'DRINKING_WATER', quantity: 5 });
      const run = await e.coord('POST', '/v1/allocations/run', {});
      expect(run.body.totals.allocations).toBe(0);
      expect(run.body.skipped).toEqual([{ requestId: water, reason: 'INSUFFICIENT_INVENTORY' }]);
      expect((await e.call('GET', `/v1/requests/${water}`)).body.status).toBe('OPEN');
    } finally { await e.teardown(); }
  });

  it('rejects scoring when shelter occupancy data is invalid and reports it', async () => {
    const e = await makeEnv();
    try {
      await donate(e, [{ category: 'FOOD', quantity: 10 }]);
      const sh = await mkShelter(e);
      const req = await mkRequest(e, sh, { quantity: 5 });
      // Corrupt the stored shelter (bypassing the API) to simulate missing occupancy.
      const { UpdateCommand } = await import('@aws-sdk/lib-dynamodb');
      await e.ctx.doc.send(new UpdateCommand({ TableName: e.config.tableName, Key: { PK: `SHELTER#${sh}`, SK: 'META' }, UpdateExpression: 'REMOVE occupants' }));
      const run = await e.coord('POST', '/v1/allocations/run', {});
      expect(run.body.skipped).toEqual([expect.objectContaining({ requestId: req, reason: 'INVALID_SCORING_INPUT' })]);
      expect(run.body.totals.allocations).toBe(0);
    } finally { await e.teardown(); }
  });

  it('caps a run at 25 allocations and reports truncation', async () => {
    const e = await makeEnv();
    try {
      await donate(e, [{ category: 'FOOD', quantity: 1000 }]);
      const sh = await mkShelter(e);
      for (let i = 0; i < 27; i++) await mkRequest(e, sh, { quantity: 1 });
      const run = await e.coord('POST', '/v1/allocations/run', {});
      expect(run.body.truncated).toBe(true);
      expect(run.body.allocations).toHaveLength(25);
      const next = await e.coord('POST', '/v1/allocations/run', {});
      expect(next.body.allocations).toHaveLength(2);
      expect(await checkInvariants(e)).toEqual([]);
    } finally { await e.teardown(); }
  });

  it('concurrent allocation runs never oversell or over-allocate', async () => {
    const e = await makeEnv();
    try {
      await donate(e, [{ category: 'FOOD', quantity: 50 }]);
      const sh = await mkShelter(e);
      for (let i = 0; i < 6; i++) await mkRequest(e, sh, { quantity: 20, severity: 'HIGH' });
      const results = await Promise.all(Array.from({ length: 4 }, () => e.coord('POST', '/v1/allocations/run', {})));
      for (const r of results) expect(r.status).toBe(200);
      const lots = (await e.scanAll()).filter((i) => i.entity === 'InventoryLot');
      expect(lots[0]!.quantityAvailable).toBe(0);
      const allocated = (await e.scanAll()).filter((i) => i.entity === 'Allocation').reduce((s, a) => s + a.quantity, 0);
      expect(allocated).toBe(50);
      expect(await checkInvariants(e)).toEqual([]);
    } finally { await e.teardown(); }
  });
});

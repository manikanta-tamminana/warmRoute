import { afterAll, describe, expect, it } from 'vitest';
import { checkInvariants, donate, makeEnv, mkRequest, mkShelter, mkVolunteer, type Env } from '../helpers/env.js';

const envs: Env[] = [];
const fresh = async () => { const e = await makeEnv(); envs.push(e); return e; };
afterAll(async () => { await Promise.all(envs.map((e) => e.teardown())); });

async function openTasks(e: Env, quantities: number[]) {
  const sh = await mkShelter(e);
  for (const q of quantities) await donate(e, [{ category: 'FOOD', quantity: q }]);
  const req = await mkRequest(e, sh, { quantity: quantities.reduce((a, b) => a + b, 0) });
  await e.coord('POST', '/v1/allocations/run', {});
  const tasks = (await e.call('GET', '/v1/tasks', { query: { status: 'OPEN' } })).body.items as any[];
  return { req, tasks };
}

describe('extra concurrency scenarios (DynamoDB Local)', () => {
  it('double-submitted DELIVERED: exactly one succeeds and the request is credited once', async () => {
    const e = await fresh();
    const { req, tasks } = await openTasks(e, [8]);
    const v = await mkVolunteer(e); const call = e.volunteer(v.id, v.token);
    await call('POST', `/v1/tasks/${tasks[0].taskId}/claim`); await call('POST', `/v1/tasks/${tasks[0].taskId}/status`, { status: 'IN_TRANSIT' });
    const res = await Promise.all(Array.from({ length: 6 }, () => call('POST', `/v1/tasks/${tasks[0].taskId}/status`, { status: 'DELIVERED' })));
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
    expect(res.filter((r) => r.status === 409)).toHaveLength(5);
    expect((await e.call('GET', `/v1/requests/${req}`)).body).toMatchObject({ quantityDelivered: 8, status: 'FULFILLED' });
    expect(await checkInvariants(e)).toEqual([]);
  });

  it('two volunteers delivering two tasks of one request at once: both credited (CAS retry), no lost update', async () => {
    const e = await fresh();
    const { req, tasks } = await openTasks(e, [5, 7]);
    expect(tasks).toHaveLength(2);
    const [a, b] = await Promise.all([mkVolunteer(e), mkVolunteer(e)]);
    const va = e.volunteer(a.id, a.token), vb = e.volunteer(b.id, b.token);
    await va('POST', `/v1/tasks/${tasks[0].taskId}/claim`); await vb('POST', `/v1/tasks/${tasks[1].taskId}/claim`);
    await va('POST', `/v1/tasks/${tasks[0].taskId}/status`, { status: 'IN_TRANSIT' }); await vb('POST', `/v1/tasks/${tasks[1].taskId}/status`, { status: 'IN_TRANSIT' });
    const res = await Promise.all([va('POST', `/v1/tasks/${tasks[0].taskId}/status`, { status: 'DELIVERED' }), vb('POST', `/v1/tasks/${tasks[1].taskId}/status`, { status: 'DELIVERED' })]);
    expect(res.map((r) => r.status)).toEqual([200, 200]);
    expect((await e.call('GET', `/v1/requests/${req}`)).body).toMatchObject({ quantityDelivered: 12, status: 'FULFILLED' });
    expect(await checkInvariants(e)).toEqual([]);
  });

  it('many volunteers delivering many tasks of one request concurrently: sum is exact', async () => {
    const e = await fresh();
    const { req, tasks } = await openTasks(e, [1, 2, 3, 4, 5, 6]);
    const vols = await Promise.all(tasks.map(() => mkVolunteer(e)));
    await Promise.all(tasks.map((t, i) => e.volunteer(vols[i]!.id, vols[i]!.token)('POST', `/v1/tasks/${t.taskId}/claim`)));
    await Promise.all(tasks.map((t, i) => e.volunteer(vols[i]!.id, vols[i]!.token)('POST', `/v1/tasks/${t.taskId}/status`, { status: 'IN_TRANSIT' })));
    const res = await Promise.all(tasks.map((t, i) => e.volunteer(vols[i]!.id, vols[i]!.token)('POST', `/v1/tasks/${t.taskId}/status`, { status: 'DELIVERED' })));
    // Regression: with 3 retries one of six contenders got 503; deliveries now retry up to 10 times with backoff.
    expect(res.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
    const ok = res.length;
    const delivered = (await e.scanAll()).filter((i) => i.entity === 'DeliveryTask' && i.status === 'DELIVERED');
    expect(delivered).toHaveLength(ok);
    expect(await checkInvariants(e)).toEqual([]);
    expect((await e.call('GET', `/v1/requests/${req}`)).body).toMatchObject({ quantityDelivered: 21, status: 'FULFILLED' });
  });

  it('claim racing a coordinator unassign never leaves inconsistent ownership', async () => {
    const e = await fresh();
    const { tasks } = await openTasks(e, [5]);
    const [a, b] = await Promise.all([mkVolunteer(e), mkVolunteer(e)]);
    await e.volunteer(a.id, a.token)('POST', `/v1/tasks/${tasks[0].taskId}/claim`);
    await Promise.all([
      e.coord('POST', `/v1/tasks/${tasks[0].taskId}/unassign`),
      e.volunteer(b.id, b.token)('POST', `/v1/tasks/${tasks[0].taskId}/claim`),
      e.volunteer(a.id, a.token)('POST', `/v1/tasks/${tasks[0].taskId}/status`, { status: 'IN_TRANSIT' }),
    ]);
    expect(await checkInvariants(e)).toEqual([]);
    const t = (await e.call('GET', `/v1/tasks/${tasks[0].taskId}`)).body;
    expect(['OPEN', 'CLAIMED', 'IN_TRANSIT']).toContain(t.status);
    if (t.status !== 'OPEN') expect([a.id, b.id]).toContain(t.claimedBy);
  });

  it('claims racing a token revocation: at most one claimer, and a revoked token never wins after revocation', async () => {
    const e = await fresh();
    const { tasks } = await openTasks(e, [5]);
    const vols = await Promise.all(Array.from({ length: 6 }, () => mkVolunteer(e)));
    const results = await Promise.all([
      ...vols.map((v) => e.volunteer(v.id, v.token)('POST', `/v1/tasks/${tasks[0].taskId}/claim`)),
      e.coord('DELETE', `/v1/volunteers/${vols[0]!.id}/token`),
    ]);
    expect(results.filter((r) => r.status === 200 && r.body.taskId)).toHaveLength(1);
    expect(results.some((r) => r.status >= 500)).toBe(false);
    // After revocation completes, the revoked volunteer cannot do anything.
    expect((await e.volunteer(vols[0]!.id, vols[0]!.token)('POST', `/v1/tasks/${tasks[0].taskId}/claim`)).status).toBe(401);
    expect(await checkInvariants(e)).toEqual([]);
  });

  it('cancel racing allocation: a request is either cancelled with nothing allocated, or allocated and not cancelled', async () => {
    for (let round = 0; round < 5; round++) {
      const e = await fresh();
      await donate(e, [{ category: 'FOOD', quantity: 10 }]);
      const id = await mkRequest(e, await mkShelter(e), { quantity: 10 });
      const [c, run] = await Promise.all([e.coord('POST', `/v1/requests/${id}/cancel`), e.coord('POST', '/v1/allocations/run', {})]);
      expect(run.status).toBe(200);
      const r = (await e.call('GET', `/v1/requests/${id}`)).body;
      const tasks = (await e.scanAll()).filter((i) => i.entity === 'DeliveryTask' && i.requestId === id);
      if (r.status === 'CANCELLED') { expect(c.status).toBe(200); expect(r.quantityAllocated).toBe(0); expect(tasks).toHaveLength(0); }
      else { expect(c.status).toBe(409); expect(r.status).toBe('ALLOCATED'); expect(tasks).toHaveLength(1); }
      expect(await checkInvariants(e)).toEqual([]);
    }
  });

  it('30 concurrent donations: inventory totals are exact', async () => {
    const e = await fresh();
    const donor = (await e.coord('POST', '/v1/donors', { name: 'D', contact: 'c' })).body.donorId;
    const res = await Promise.all(Array.from({ length: 30 }, (_, i) => e.coord('POST', '/v1/donations', { donorId: donor, items: [{ category: 'CLOTHING', unit: 'u', quantity: i + 1 }] })));
    expect(res.every((r) => r.status === 201)).toBe(true);
    const row = (await e.call('GET', '/v1/inventory/summary')).body.rows.find((r: any) => r.category === 'CLOTHING');
    expect(row).toMatchObject({ quantityTotal: 465, quantityAvailable: 465, lots: 30 });
  });

  it('concurrent shelter updates never violate occupants <= capacity', async () => {
    const e = await fresh();
    const id = await mkShelter(e, { capacity: 50, occupants: 10 });
    const res = await Promise.all([
      ...Array.from({ length: 8 }, (_, i) => e.coord('PATCH', `/v1/shelters/${id}`, { occupants: 10 + i * 5 })),
      ...Array.from({ length: 4 }, (_, i) => e.coord('PATCH', `/v1/shelters/${id}`, { capacity: 20 + i * 10 })),
    ]);
    expect(res.every((r) => [200, 400, 503].includes(r.status))).toBe(true);
    const s = (await e.scanAll()).find((i) => i.entity === 'Shelter')!;
    expect(s.occupants).toBeLessThanOrEqual(s.capacity);
  });

  it('heavy contention: 8 concurrent allocation runs over 40 requests keep every invariant', async () => {
    const e = await fresh();
    await donate(e, [{ category: 'FOOD', quantity: 300 }, { category: 'CLOTHING', quantity: 100 }]);
    const sh = await mkShelter(e);
    for (let i = 0; i < 40; i++) await mkRequest(e, sh, { category: i % 2 ? 'FOOD' : 'CLOTHING', quantity: 15 + i, severity: (['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const)[i % 4] });
    const results = await Promise.all(Array.from({ length: 8 }, () => e.coord('POST', '/v1/allocations/run', {})));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(await checkInvariants(e)).toEqual([]);
    const lots = (await e.scanAll()).filter((i) => i.entity === 'InventoryLot');
    expect(lots.every((l) => l.quantityAvailable >= 0)).toBe(true);
  }, 60_000);
});

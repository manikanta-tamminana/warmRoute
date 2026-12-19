import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkInvariants, donate, makeEnv, mkRequest, mkShelter, mkVolunteer, type Env } from '../helpers/env.js';

let env: Env;
let taskId: string;
let requestId: string;
beforeAll(async () => {
  env = await makeEnv();
  await donate(env, [{ category: 'FOOD', quantity: 30 }]);
  const sh = await mkShelter(env);
  requestId = await mkRequest(env, sh, { quantity: 30 });
  await env.coord('POST', '/v1/allocations/run', {});
  taskId = (await env.call('GET', '/v1/tasks', { query: { status: 'OPEN' } })).body.items[0].taskId;
});
afterAll(async () => { await env.teardown(); });

const events = async (id: string) => (await env.scanAll()).filter((i) => i.entity === 'AuditEvent' && i.entityId === id);

describe('delivery lifecycle', () => {
  it('claim is exclusive, idempotent for the owner, and rejects everyone else', async () => {
    const a = await mkVolunteer(env, 'A');
    const b = await mkVolunteer(env, 'B');
    const va = env.volunteer(a.id, a.token);
    const vb = env.volunteer(b.id, b.token);

    const claimed = await va('POST', `/v1/tasks/${taskId}/claim`);
    expect(claimed.status).toBe(200);
    expect(claimed.body).toMatchObject({ status: 'CLAIMED', claimedBy: a.id });
    expect(claimed.body.claimedAt).toBeTruthy();

    const other = await vb('POST', `/v1/tasks/${taskId}/claim`);
    expect(other.status).toBe(409);
    expect(other.body.error.code).toBe('TASK_ALREADY_CLAIMED');

    const before = (await events(taskId)).length;
    const repeat = await va('POST', `/v1/tasks/${taskId}/claim`);
    expect(repeat.status).toBe(200);
    expect(repeat.body.claimedAt).toBe(claimed.body.claimedAt);
    expect((await events(taskId)).length).toBe(before); // no duplicate audit event

    // Non-owner cannot advance or release
    expect((await vb('POST', `/v1/tasks/${taskId}/status`, { status: 'IN_TRANSIT' })).status).toBe(403);
    expect((await vb('POST', `/v1/tasks/${taskId}/release`)).status).toBe(403);
    // No skipping states, no regression
    expect((await va('POST', `/v1/tasks/${taskId}/status`, { status: 'DELIVERED' })).body.error.code).toBe('INVALID_STATE_TRANSITION');

    const transit = await va('POST', `/v1/tasks/${taskId}/status`, { status: 'IN_TRANSIT' });
    expect(transit.status).toBe(200);
    expect(transit.body.inTransitAt).toBeTruthy();
    // Repeat claim must not regress IN_TRANSIT
    const again = await va('POST', `/v1/tasks/${taskId}/claim`);
    expect(again.status).toBe(200);
    expect(again.body.status).toBe('IN_TRANSIT');
    expect((await va('POST', `/v1/tasks/${taskId}/release`)).status).toBe(409);
    expect((await va('POST', `/v1/tasks/${taskId}/status`, { status: 'IN_TRANSIT' })).status).toBe(409);

    const done = await va('POST', `/v1/tasks/${taskId}/status`, { status: 'DELIVERED' });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: 'DELIVERED', claimedBy: a.id });
    expect(done.body.deliveredAt).toBeTruthy();
    expect((await va('POST', `/v1/tasks/${taskId}/claim`)).body.status).toBe('DELIVERED');
    expect((await va('POST', `/v1/tasks/${taskId}/status`, { status: 'IN_TRANSIT' })).status).toBe(409);

    // Request fulfilled, history visible, audit trail complete
    expect((await env.call('GET', `/v1/requests/${requestId}`)).body).toMatchObject({ status: 'FULFILLED', quantityDelivered: 30 });
    expect((await env.call('GET', '/v1/tasks', { query: { volunteerId: a.id } })).body.items.map((t: any) => t.taskId)).toEqual([taskId]);
    expect((await events(taskId)).map((e) => e.action).sort()).toEqual(['TASK_CLAIMED', 'TASK_CREATED', 'TASK_DELIVERED', 'TASK_IN_TRANSIT']);
    expect(await checkInvariants(env)).toEqual([]);
  });

  it('release returns a claimed task to OPEN for others to claim', async () => {
    const e = await makeEnv();
    try {
      await donate(e, [{ category: 'FOOD', quantity: 5 }]);
      await mkRequest(e, await mkShelter(e), { quantity: 5 });
      await e.coord('POST', '/v1/allocations/run', {});
      const id = (await e.call('GET', '/v1/tasks', { query: { status: 'OPEN' } })).body.items[0].taskId;
      const a = await mkVolunteer(e); const b = await mkVolunteer(e);
      await e.volunteer(a.id, a.token)('POST', `/v1/tasks/${id}/claim`);
      const rel = await e.volunteer(a.id, a.token)('POST', `/v1/tasks/${id}/release`);
      expect(rel.body).toMatchObject({ status: 'OPEN', claimedBy: null, claimedAt: null });
      expect((await e.call('GET', '/v1/tasks', { query: { volunteerId: a.id } })).body.items).toHaveLength(0);
      expect((await e.volunteer(b.id, b.token)('POST', `/v1/tasks/${id}/claim`)).body.claimedBy).toBe(b.id);
      expect(await checkInvariants(e)).toEqual([]);
    } finally { await e.teardown(); }
  });

  it('returns 404 for unknown tasks and 400 for malformed ids', async () => {
    const v = await mkVolunteer(env);
    expect((await env.volunteer(v.id, v.token)('POST', '/v1/tasks/01HZX0000000000000000000AA/claim')).status).toBe(404);
    expect((await env.volunteer(v.id, v.token)('POST', '/v1/tasks/TASK%23x/claim')).status).toBe(400);
  });
});

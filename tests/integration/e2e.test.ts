import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeEnv, mkVolunteer, type Env } from '../helpers/env.js';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.teardown(); });

describe('end-to-end API workflow (in-process handlers over DynamoDB Local)', () => {
  it('donation -> inventory -> request -> allocation -> delivery -> claim race -> completion -> dashboard', async () => {
    const dash0 = (await env.coord('GET', '/v1/dashboard')).body;
    expect(dash0).toMatchObject({ donatedUnits: 0, availableUnits: 0, shelters: 0, pendingRequests: 0, completedDeliveries: 0 });

    const donor = (await env.coord('POST', '/v1/donors', { name: 'Seed Donor', contact: 'd@example.test' })).body.donorId;
    expect((await env.coord('POST', '/v1/donations', { donorId: donor, items: [{ category: 'BLANKETS_BEDDING', unit: 'blankets', quantity: 40 }, { category: 'FOOD', unit: 'meals', quantity: 100 }] })).status).toBe(201);
    expect((await env.call('GET', '/v1/inventory', { query: { category: 'BLANKETS_BEDDING' } })).body.items[0].quantityAvailable).toBe(40);

    const shelter = (await env.coord('POST', '/v1/shelters', { name: 'North Hall', address: '12 Pine Rd', capacity: 80, occupants: 76, contact: 'n@example.test' })).body.shelterId;
    const req = (await env.coord('POST', `/v1/shelters/${shelter}/requests`, { category: 'BLANKETS_BEDDING', quantity: 60, severity: 'CRITICAL' })).body;
    expect(req.urgency.score).toBeGreaterThan(0);
    expect(req.urgency.breakdown).toHaveLength(4);

    const run = (await env.coord('POST', '/v1/allocations/run', {})).body;
    expect(run.totals).toMatchObject({ allocations: 1, unitsAllocated: 40 });
    expect(run.requests[0]).toMatchObject({ outcome: 'PARTIALLY_ALLOCATED', remainingAfterRun: 20, reason: 'INSUFFICIENT_INVENTORY' });

    const task = (await env.call('GET', '/v1/tasks', { query: { status: 'OPEN' } })).body.items[0];
    expect(task).toMatchObject({ category: 'BLANKETS_BEDDING', quantity: 40, status: 'OPEN' });

    const [a, b] = await Promise.all([mkVolunteer(env, 'Asha'), mkVolunteer(env, 'Ben')]);
    const race = await Promise.all([a, b].map((v) => env.volunteer(v.id, v.token)('POST', `/v1/tasks/${task.taskId}/claim`)));
    expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = [a, b][race.findIndex((r) => r.status === 200)]!;
    const w = env.volunteer(winner.id, winner.token);
    expect((await w('POST', `/v1/tasks/${task.taskId}/status`, { status: 'IN_TRANSIT' })).body.status).toBe('IN_TRANSIT');
    expect((await w('POST', `/v1/tasks/${task.taskId}/status`, { status: 'DELIVERED' })).body.status).toBe('DELIVERED');

    const dash = (await env.coord('GET', '/v1/dashboard')).body;
    expect(dash).toMatchObject({
      donatedUnits: 140, availableUnits: 100, shelters: 1, pendingRequests: 1, allocatedUnits: 40, deliveredUnits: 40,
      activeDeliveries: 0, completedDeliveries: 1,
    });
    expect(dash.tasks.DELIVERED).toBe(1);
    expect(dash.recentActivity.length).toBeGreaterThan(5);
    const audit = (await env.coord('GET', '/v1/audit', undefined, { entityType: 'TASK', entityId: task.taskId })).body;
    expect(audit.items.map((e: any) => e.action)).toEqual(['TASK_DELIVERED', 'TASK_IN_TRANSIT', 'TASK_CLAIMED', 'TASK_CREATED']);
    expect((await env.call('GET', `/v1/requests/${req.requestId}`)).body).toMatchObject({ status: 'PARTIALLY_ALLOCATED', quantityDelivered: 40, remaining: 20 });
  });
});

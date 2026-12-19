import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkInvariants, donate, makeEnv, mkRequest, mkShelter, mkVolunteer, type Env } from '../helpers/env.js';

/**
 * Verified on DynamoDB Local only. This proves the condition expressions and error mapping;
 * it does NOT prove real-AWS TransactionConflict behaviour (documented in docs/testing-strategy.md).
 */
let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.teardown(); });

async function freshTask(): Promise<string> {
  await donate(env, [{ category: 'FOOD', quantity: 5 }]);
  const rq = await mkRequest(env, await mkShelter(env), { quantity: 5 });
  await env.coord('POST', '/v1/allocations/run', {});
  const all = (await env.call('GET', '/v1/tasks', { query: { status: 'OPEN' } })).body.items as any[];
  return all.find((t) => t.requestId === rq).taskId;
}

describe('concurrent volunteer claims', () => {
  it.each([2, 10, 25])('exactly one of %i simultaneous claimers wins; the rest get 409; no 5xx', async (n) => {
    const taskId = await freshTask();
    const vols = await Promise.all(Array.from({ length: n }, (_, i) => mkVolunteer(env, `V${i}`)));
    const results = await Promise.all(vols.map((v) => env.volunteer(v.id, v.token)('POST', `/v1/tasks/${taskId}/claim`)));

    const winners = results.filter((r) => r.status === 200);
    const losers = results.filter((r) => r.status === 409);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(n - 1);
    expect(losers.every((r) => r.body.error.code === 'TASK_ALREADY_CLAIMED')).toBe(true);
    expect(results.some((r) => r.status >= 500)).toBe(false);

    const winnerId = winners[0]!.body.claimedBy as string;
    const stored = (await env.call('GET', `/v1/tasks/${taskId}`)).body;
    expect(stored).toMatchObject({ status: 'CLAIMED', claimedBy: winnerId });

    const claimEvents = (await env.scanAll()).filter((i) => i.entity === 'AuditEvent' && i.entityId === taskId && i.action === 'TASK_CLAIMED');
    expect(claimEvents).toHaveLength(1);
    expect(claimEvents[0]!.actor).toBe(`volunteer:${winnerId}`);

    // The winner re-claims repeatedly and concurrently: still 200, no state change, no new events.
    const w = vols.find((v) => v.id === winnerId)!;
    const repeats = await Promise.all(Array.from({ length: 5 }, () => env.volunteer(w.id, w.token)('POST', `/v1/tasks/${taskId}/claim`)));
    expect(repeats.every((r) => r.status === 200 && r.body.status === 'CLAIMED')).toBe(true);
    const after = (await env.scanAll()).filter((i) => i.entity === 'AuditEvent' && i.entityId === taskId && i.action === 'TASK_CLAIMED');
    expect(after).toHaveLength(1);
    expect(await checkInvariants(env)).toEqual([]);
  });

  it('a late claim cannot regress an IN_TRANSIT task', async () => {
    const taskId = await freshTask();
    const [a, b] = await Promise.all([mkVolunteer(env), mkVolunteer(env)]);
    await env.volunteer(a.id, a.token)('POST', `/v1/tasks/${taskId}/claim`);
    await env.volunteer(a.id, a.token)('POST', `/v1/tasks/${taskId}/status`, { status: 'IN_TRANSIT' });
    const [late, mine] = await Promise.all([
      env.volunteer(b.id, b.token)('POST', `/v1/tasks/${taskId}/claim`),
      env.volunteer(a.id, a.token)('POST', `/v1/tasks/${taskId}/claim`),
    ]);
    expect(late.status).toBe(409);
    expect(mine.body.status).toBe('IN_TRANSIT');
    expect((await env.call('GET', `/v1/tasks/${taskId}`)).body.status).toBe('IN_TRANSIT');
  });

  it('a token revoked before the claim cannot win', async () => {
    const taskId = await freshTask();
    const a = await mkVolunteer(env);
    expect((await env.coord('DELETE', `/v1/volunteers/${a.id}/token`)).status).toBe(204);
    expect((await env.volunteer(a.id, a.token)('POST', `/v1/tasks/${taskId}/claim`)).status).toBe(401);
    expect((await env.call('GET', `/v1/tasks/${taskId}`)).body.status).toBe('OPEN');
  });
});

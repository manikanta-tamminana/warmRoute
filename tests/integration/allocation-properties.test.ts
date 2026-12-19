import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CATEGORIES } from '@warmroute/shared';
import { checkInvariants, makeEnv, mkShelter, type Env } from '../helpers/env.js';

let env: Env;
let shelters: string[] = [];
beforeAll(async () => {
  env = await makeEnv();
  shelters = [
    await mkShelter(env, { name: 'S1', capacity: 100, occupants: 95 }),
    await mkShelter(env, { name: 'S2', capacity: 50, occupants: 5 }),
    await mkShelter(env, { name: 'S3', capacity: 10, occupants: 10 }),
  ];
});
afterAll(async () => { await env.teardown(); });

const sev = fc.constantFrom('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
const scenario = fc.record({
  donations: fc.array(fc.record({ category: fc.constantFrom(...CATEGORIES), quantity: fc.integer({ min: 1, max: 60 }) }), { minLength: 1, maxLength: 5 }),
  requests: fc.array(fc.record({ shelter: fc.integer({ min: 0, max: 2 }), category: fc.constantFrom(...CATEGORIES), quantity: fc.integer({ min: 1, max: 80 }), severity: sev }), { minLength: 1, maxLength: 6 }),
  lateDonation: fc.record({ category: fc.constantFrom(...CATEGORIES), quantity: fc.integer({ min: 1, max: 40 }) }),
  runs: fc.integer({ min: 1, max: 3 }),
});

describe('allocation invariants under random scenarios (fast-check, DynamoDB Local)', () => {
  it('never oversells, never over-allocates, stays deterministic, and keeps I1-I5 after every run', async () => {
    await fc.assert(fc.asyncProperty(scenario, async (sc) => {
      const donor = (await env.coord('POST', '/v1/donors', { name: 'P', contact: 'p@example.test' })).body.donorId;
      await env.coord('POST', '/v1/donations', { donorId: donor, items: sc.donations.map((d) => ({ ...d, unit: 'u' })) });
      for (const r of sc.requests) {
        const res = await env.coord('POST', `/v1/shelters/${shelters[r.shelter]}/requests`, { category: r.category, quantity: r.quantity, severity: r.severity });
        expect(res.status).toBe(201);
      }
      for (let i = 0; i < sc.runs; i++) {
        const dry1 = (await env.coord('POST', '/v1/allocations/run', { dryRun: true })).body;
        const dry2 = (await env.coord('POST', '/v1/allocations/run', { dryRun: true })).body;
        const strip = (d: any) => ({ ...d, ranAt: undefined, allocations: d.allocations.map((a: any) => ({ ...a, createdAt: undefined })) });
        // Same stored state, same ordering: dry runs agree except for the clock-driven waiting component.
        expect(dry1.requests.map((r: any) => r.requestId)).toEqual(dry2.requests.map((r: any) => r.requestId));
        expect(strip(dry1).totals).toEqual(strip(dry2).totals);
        const live = await env.coord('POST', '/v1/allocations/run', {});
        expect(live.status).toBe(200);
        expect(await checkInvariants(env)).toEqual([]);
        if (i === 0) await env.coord('POST', '/v1/donations', { donorId: donor, items: [{ ...sc.lateDonation, unit: 'u' }] });
      }
      const all = await env.scanAll();
      for (const c of CATEGORIES) {
        const donated = all.filter((x) => x.entity === 'InventoryLot' && x.category === c).reduce((s, l) => s + l.quantityTotal, 0);
        const allocated = all.filter((x) => x.entity === 'Allocation' && x.category === c).reduce((s, a) => s + a.quantity, 0);
        expect(allocated).toBeLessThanOrEqual(donated);
      }
      // Every request is internally consistent with its status.
      for (const r of all.filter((x) => x.entity === 'SupplyRequest')) {
        const expected = r.quantityAllocated === 0 ? 'OPEN' : r.quantityAllocated === r.quantityRequested ? 'ALLOCATED' : 'PARTIALLY_ALLOCATED';
        expect(r.status).toBe(expected);
        expect(r.GSI1PK).toBe(`REQSTATUS#${r.status}`);
      }
    }), { numRuns: 12 });
  }, 120_000);
});

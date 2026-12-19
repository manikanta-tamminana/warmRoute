import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SEVERITIES } from '@warmroute/shared';
import { scoreRequest, type ScoringInput } from '@warmroute/backend/scoring';

const NOW = new Date('2026-06-01T00:00:00.000Z');
const sevRank = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 } as const;

const input = fc.record({
  severity: fc.constantFrom(...SEVERITIES),
  quantityRequested: fc.integer({ min: 1, max: 100_000 }),
  allocFrac: fc.double({ min: 0, max: 1, noNaN: true }),
  capacity: fc.integer({ min: 1, max: 10_000 }),
  occupants: fc.integer({ min: 0, max: 20_000 }),
  waitHours: fc.integer({ min: 0, max: 24 * 30 }),
}).map((r): ScoringInput => ({
  severity: r.severity,
  quantityRequested: r.quantityRequested,
  quantityAllocated: Math.floor(r.quantityRequested * r.allocFrac),
  capacity: r.capacity,
  occupants: r.occupants,
  createdAt: new Date(NOW.getTime() - r.waitHours * 3_600_000).toISOString(),
  now: NOW,
}));

describe('scoring properties (fast-check)', () => {
  it('score and every factor are integers in 0..100; contributions reconcile exactly', () => {
    fc.assert(fc.property(input, (i) => {
      const r = scoreRequest(i);
      expect(Number.isInteger(r.score)).toBe(true);
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
      for (const c of r.breakdown) {
        expect(Number.isInteger(c.value) && c.value >= 0 && c.value <= 100).toBe(true);
        expect(c.contribution).toBe(c.value * c.weight);
      }
      expect(r.breakdown.reduce((s, c) => s + c.weight, 0)).toBe(100);
      expect(r.score).toBe(Math.floor(r.breakdown.reduce((s, c) => s + c.contribution, 0) / 100));
    }), { numRuns: 500 });
  });

  it('is deterministic and independent of object identity', () => {
    fc.assert(fc.property(input, (i) => { expect(scoreRequest(i)).toEqual(scoreRequest({ ...i, now: new Date(i.now.getTime()) })); }), { numRuns: 200 });
  });

  it('is monotone: higher severity, more occupancy, longer wait => never lower; more allocated => never higher', () => {
    fc.assert(fc.property(input, fc.integer({ min: 0, max: 5000 }), fc.integer({ min: 0, max: 200 }), (i, extraOcc, extraHours) => {
      const base = scoreRequest(i).score;
      expect(scoreRequest({ ...i, occupants: (i.occupants as number) + extraOcc }).score).toBeGreaterThanOrEqual(base);
      const older = new Date(Date.parse(i.createdAt) - extraHours * 3_600_000).toISOString();
      expect(scoreRequest({ ...i, createdAt: older }).score).toBeGreaterThanOrEqual(base);
      const more = Math.min(i.quantityRequested, i.quantityAllocated + 1 + extraOcc);
      expect(scoreRequest({ ...i, quantityAllocated: more }).score).toBeLessThanOrEqual(base);
      const bumped = SEVERITIES[Math.min(3, sevRank[i.severity] + 1)]!;
      expect(scoreRequest({ ...i, severity: bumped }).score).toBeGreaterThanOrEqual(base);
    }), { numRuns: 300 });
  });

  it('matches an independent BigInt reference implementation', () => {
    const pts = { LOW: 25n, MEDIUM: 50n, HIGH: 75n, CRITICAL: 100n };
    fc.assert(fc.property(input, (i) => {
      const req = BigInt(i.quantityRequested), alloc = BigInt(i.quantityAllocated as number);
      const D = ((req - alloc) * 100n) / req;
      let O = (BigInt(i.occupants as number) * 100n) / BigInt(i.capacity as number); if (O > 100n) O = 100n;
      const ms = BigInt(Math.min(Math.max(NOW.getTime() - Date.parse(i.createdAt), 0), 48 * 3_600_000));
      let W = (ms * 100n) / (48n * 3_600_000n); if (W > 100n) W = 100n;
      const ref = (30n * pts[i.severity] + 25n * D + 25n * O + 20n * W) / 100n;
      expect(BigInt(scoreRequest(i).score)).toBe(ref);
    }), { numRuns: 500 });
  });
});

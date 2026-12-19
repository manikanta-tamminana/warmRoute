import { describe, expect, it } from 'vitest';
import { scoreRequest, ScoringInputError, WEIGHTS, type ScoringInput } from '@warmroute/backend/scoring';

const NOW = new Date('2026-01-10T12:00:00.000Z');
const base: ScoringInput = {
  severity: 'MEDIUM', quantityRequested: 100, quantityAllocated: 0, occupants: 50, capacity: 100,
  createdAt: '2026-01-10T12:00:00.000Z', now: NOW,
};

describe('urgency scoring (engineering-default formula, DEC-024)', () => {
  it('weights are integers summing to 100', () => {
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('computes a hand-checked score: MEDIUM, 100% shortfall, 50% occupancy, 0h wait', () => {
    // N=50, D=100, O=50, W=0  -> (30*50 + 25*100 + 25*50 + 20*0)/100 = (1500+2500+1250)/100 = 52.5 -> 52
    const r = scoreRequest(base);
    expect(r.score).toBe(52);
    expect(r.breakdown.map((c) => [c.component, c.value, c.weight, c.contribution])).toEqual([
      ['SEVERITY', 50, 30, 1500], ['SHORTFALL', 100, 25, 2500], ['OCCUPANCY', 50, 25, 1250], ['WAITING', 0, 20, 0],
    ]);
  });

  it('floors exactly once, on the weighted sum', () => {
    const r = scoreRequest(base);
    const sum = r.breakdown.reduce((s, c) => s + c.contribution, 0);
    expect(r.score).toBe(Math.floor(sum / 100));
  });

  it('CRITICAL, fully short, full shelter, 48h wait scores 100', () => {
    const r = scoreRequest({ ...base, severity: 'CRITICAL', occupants: 100, createdAt: '2026-01-08T12:00:00.000Z' });
    expect(r.score).toBe(100);
  });

  it('severity levels map to 25/50/75/100', () => {
    const v = (s: ScoringInput['severity']) => scoreRequest({ ...base, severity: s }).breakdown[0]!.value;
    expect([v('LOW'), v('MEDIUM'), v('HIGH'), v('CRITICAL')]).toEqual([25, 50, 75, 100]);
  });

  it('shortfall shrinks as allocation grows (floor division)', () => {
    expect(scoreRequest({ ...base, quantityAllocated: 1, quantityRequested: 3 }).breakdown[1]!.value).toBe(66);
    expect(scoreRequest({ ...base, quantityAllocated: 100 }).breakdown[1]!.value).toBe(0);
  });

  it('occupancy is capped at 100 and floored', () => {
    expect(scoreRequest({ ...base, occupants: 33, capacity: 100 }).breakdown[2]!.value).toBe(33);
    expect(scoreRequest({ ...base, occupants: 200, capacity: 100 }).breakdown[2]!.value).toBe(100);
  });

  it('waiting time is capped at 48h and measured from the captured run time', () => {
    const wait = (iso: string) => scoreRequest({ ...base, createdAt: iso }).breakdown[3]!.value;
    expect(wait('2026-01-09T12:00:00.000Z')).toBe(50); // 24h
    expect(wait('2026-01-01T12:00:00.000Z')).toBe(100); // far beyond cap
    expect(wait('2026-01-10T13:00:00.000Z')).toBe(0); // createdAt in the future never goes negative
  });

  it('is deterministic for identical inputs', () => {
    expect(scoreRequest(base)).toEqual(scoreRequest({ ...base }));
  });

  it('rejects missing occupancy instead of treating it as zero', () => {
    expect(() => scoreRequest({ ...base, occupants: undefined })).toThrow(ScoringInputError);
    expect(() => scoreRequest({ ...base, occupants: null })).toThrow(ScoringInputError);
    expect(() => scoreRequest({ ...base, capacity: 0 })).toThrow(ScoringInputError);
  });

  it.each([
    ['negative occupants', { occupants: -1 }],
    ['fractional quantity', { quantityRequested: 1.5 }],
    ['over-allocated', { quantityAllocated: 101 }],
    ['unknown severity', { severity: 'EXTREME' as never }],
    ['bad timestamp', { createdAt: 'not-a-date' }],
  ])('rejects invalid input: %s', (_n, patch) => {
    expect(() => scoreRequest({ ...base, ...patch })).toThrow(ScoringInputError);
  });
});

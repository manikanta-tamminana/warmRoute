/**
 * Urgency scoring (DEC-024, engineering decision: formula adopted to complete the MVP; it was
 * proposed and reviewed but NOT explicitly approved by the owner).
 *
 *   S = floor((30*N + 25*D + 25*O + 20*W) / 100)
 *   N = severity points   LOW 25, MEDIUM 50, HIGH 75, CRITICAL 100
 *   D = floor((requested - allocated) * 100 / requested)         supply shortfall
 *   O = min(100, floor(occupants * 100 / capacity))               shelter occupancy
 *   W = min(100, floor(min(elapsed, 48h) * 100 / 48h))            waiting time
 *
 * All arithmetic is on integers (elapsed time is whole milliseconds), so results are exact
 * and reproducible. The floor is applied once, on the weighted sum.
 */
import type { ScoreComponent, ScoreResult, Severity } from '@warmroute/shared';

export const SCORING_CONFIG_VERSION = 'v1-engineering-default';
export const WEIGHTS = { SEVERITY: 30, SHORTFALL: 25, OCCUPANCY: 25, WAITING: 20 } as const;
export const SEVERITY_POINTS: Record<Severity, number> = {
  LOW: 25,
  MEDIUM: 50,
  HIGH: 75,
  CRITICAL: 100,
};
const WAIT_CAP_MS = 48 * 60 * 60 * 1000;

export class ScoringInputError extends Error {}

export interface ScoringInput {
  severity: Severity;
  quantityRequested: number;
  quantityAllocated: number;
  /** Shelter headcount; undefined/null is rejected, never treated as zero. */
  occupants: number | null | undefined;
  capacity: number | null | undefined;
  createdAt: string;
  /** One captured UTC instant per allocation run. */
  now: Date;
}

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

export function scoreRequest(input: ScoringInput): ScoreResult {
  const { severity, quantityRequested, quantityAllocated, occupants, capacity } = input;
  if (!(severity in SEVERITY_POINTS)) throw new ScoringInputError('unknown severity');
  if (!isInt(quantityRequested) || quantityRequested < 1)
    throw new ScoringInputError('quantityRequested must be a positive integer');
  if (!isInt(quantityAllocated) || quantityAllocated < 0 || quantityAllocated > quantityRequested)
    throw new ScoringInputError('quantityAllocated out of range');
  if (!isInt(capacity) || capacity < 1) throw new ScoringInputError('shelter capacity missing or invalid');
  if (!isInt(occupants) || occupants < 0) throw new ScoringInputError('shelter occupancy missing or invalid');
  const created = Date.parse(input.createdAt);
  if (Number.isNaN(created)) throw new ScoringInputError('createdAt is not a valid timestamp');

  const elapsedMs = Math.min(Math.max(input.now.getTime() - created, 0), WAIT_CAP_MS);

  const values = {
    SEVERITY: SEVERITY_POINTS[severity],
    SHORTFALL: Math.floor(((quantityRequested - quantityAllocated) * 100) / quantityRequested),
    OCCUPANCY: Math.min(100, Math.floor((occupants * 100) / capacity)),
    WAITING: Math.min(100, Math.floor((elapsedMs * 100) / WAIT_CAP_MS)),
  } as const;

  const order = ['SEVERITY', 'SHORTFALL', 'OCCUPANCY', 'WAITING'] as const;
  const breakdown: ScoreComponent[] = order.map((component) => ({
    component,
    value: values[component],
    weight: WEIGHTS[component],
    // value * weight, i.e. points scaled by 100; score = floor(sum(contribution) / 100).
    contribution: values[component] * WEIGHTS[component],
  }));
  const total = breakdown.reduce((sum, c) => sum + c.contribution, 0);
  return { score: Math.floor(total / 100), breakdown, scoringConfigVersion: SCORING_CONFIG_VERSION };
}

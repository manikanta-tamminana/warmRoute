/**
 * Allocation engine (DEC-006: deterministic greedy partial fulfilment).
 * Each allocation is ONE DynamoDB transaction: lot decrement (conditional, never negative),
 * request compare-and-set, allocation + delivery task puts, and audit events. A run as a whole
 * is not atomic; every allocation in it is.
 */
import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import {
  CATEGORIES,
  LIMITS,
  type Allocation,
  type AllocationRunRecord,
  type AllocationRunResult,
  type Category,
  type RunRequestSummary,
  type ScoreResult,
  type SkipReason,
} from '@warmroute/shared';
import type { Ctx } from '../context.js';
import { gsi, key, strip } from '../keys.js';
import { scoreRequest, ScoringInputError } from '../scoring.js';
import { iso, newId, queryAll, queryPage } from '../util.js';
import { auditPut, type TransactItem } from './audit.js';
import { getRequestItem } from './requests.js';

const TABLE = (ctx: Ctx) => ctx.config.tableName;
type Item = Record<string, unknown>;
const MAX_ATTEMPTS = 3;

interface Candidate {
  item: Item;
  requestId: string;
  shelterId: string;
  category: Category;
  score: ScoreResult;
  createdAt: string;
}

/** Deterministic order: score desc, createdAt asc, requestId asc. */
export function compareCandidates(a: Candidate, b: Candidate): number {
  if (b.score.score !== a.score.score) return b.score.score - a.score.score;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.requestId < b.requestId ? -1 : a.requestId > b.requestId ? 1 : 0;
}

type StepResult =
  | { kind: 'allocated'; allocation: Allocation; remaining: number }
  | { kind: 'lot-empty' }
  | { kind: 'not-allocatable' }
  | { kind: 'done' }
  | { kind: 'conflict' };

async function allocateFromLot(
  ctx: Ctx,
  c: Candidate,
  lotId: string,
  correlationId: string,
): Promise<StepResult> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const req = await getRequestItem(ctx, c.requestId); // consistent read before every try
    const status = req.status as string;
    if (status !== 'OPEN' && status !== 'PARTIALLY_ALLOCATED') return { kind: 'not-allocatable' };
    const requested = req.quantityRequested as number;
    const prevAllocated = req.quantityAllocated as number;
    const need = requested - prevAllocated;
    if (need <= 0) return { kind: 'done' };

    const lotRes = await ctx.doc.send(new GetCommand({ TableName: TABLE(ctx), Key: key.lot(lotId), ConsistentRead: true }));
    const available = (lotRes.Item?.quantityAvailable as number | undefined) ?? 0;
    if (available <= 0) return { kind: 'lot-empty' };

    const qty = Math.min(need, available);
    const newAllocated = prevAllocated + qty;
    const newStatus = newAllocated === requested ? 'ALLOCATED' : 'PARTIALLY_ALLOCATED';
    const createdAt = iso(ctx);
    const allocationId = newId(ctx);
    const taskId = newId(ctx);
    const allocation: Allocation = {
      allocationId,
      requestId: c.requestId,
      lotId,
      shelterId: c.shelterId,
      category: c.category,
      quantity: qty,
      score: c.score.score,
      scoreBreakdown: c.score.breakdown,
      scoringConfigVersion: c.score.scoringConfigVersion,
      createdAt,
    };
    const actor = 'coordinator';
    const items: TransactItem[] = [
      {
        Update: {
          TableName: TABLE(ctx),
          Key: key.lot(lotId),
          // Atomic conditional decrement: inventory can never go negative (no read-then-write).
          UpdateExpression: 'ADD quantityAvailable :neg',
          ConditionExpression: 'quantityAvailable >= :q',
          ExpressionAttributeValues: { ':neg': -qty, ':q': qty },
        },
      },
      {
        Update: {
          TableName: TABLE(ctx),
          Key: key.request(c.requestId),
          UpdateExpression: 'SET quantityAllocated = :new, #st = :st, GSI1PK = :g',
          // Compare-and-set: the new status depends on the value we just read.
          ConditionExpression: 'quantityAllocated = :prev AND (#st = :open OR #st = :partial)',
          ExpressionAttributeNames: { '#st': 'status' },
          ExpressionAttributeValues: {
            ':new': newAllocated,
            ':prev': prevAllocated,
            ':st': newStatus,
            ':g': gsi.reqStatus(newStatus),
            ':open': 'OPEN',
            ':partial': 'PARTIALLY_ALLOCATED',
          },
        },
      },
      {
        Put: {
          TableName: TABLE(ctx),
          Item: { ...key.allocation(c.requestId, allocationId), entity: 'Allocation', ...allocation },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      {
        Put: {
          TableName: TABLE(ctx),
          Item: {
            ...key.task(taskId),
            GSI1PK: gsi.taskStatus('OPEN'),
            GSI1SK: `${createdAt}#${taskId}`,
            entity: 'DeliveryTask',
            taskId,
            allocationId,
            requestId: c.requestId,
            shelterId: c.shelterId,
            lotId,
            category: c.category,
            quantity: qty,
            status: 'OPEN',
            claimedBy: null,
            claimedAt: null,
            inTransitAt: null,
            deliveredAt: null,
            createdAt,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      auditPut(ctx, { entityType: 'ALLOCATION', entityId: allocationId, action: 'ALLOCATION_CREATED', actor, summary: `Allocated ${qty} ${c.category} (score ${c.score.score})`, correlationId }),
      auditPut(ctx, { entityType: 'REQUEST', entityId: c.requestId, action: 'REQUEST_ALLOCATED', actor, summary: `Allocated ${newAllocated}/${requested}; status ${newStatus}`, correlationId }),
      auditPut(ctx, { entityType: 'LOT', entityId: lotId, action: 'LOT_ALLOCATED', actor, summary: `Reserved ${qty} for delivery`, correlationId }),
      auditPut(ctx, { entityType: 'TASK', entityId: taskId, action: 'TASK_CREATED', actor, summary: `Delivery task created for ${qty} ${c.category}`, correlationId }),
    ];
    try {
      await ctx.doc.send(new TransactWriteCommand({ TransactItems: items }));
      return { kind: 'allocated', allocation, remaining: requested - newAllocated };
    } catch (err) {
      if (err instanceof Error && err.name === 'TransactionCanceledException') continue; // fresh re-read, bounded
      throw err;
    }
  }
  return { kind: 'conflict' };
}

export async function runAllocation(
  ctx: Ctx,
  opts: { dryRun: boolean },
  correlationId: string,
): Promise<AllocationRunResult> {
  const runNow = ctx.now(); // single captured UTC instant for all scoring in this run
  const ranAt = runNow.toISOString();
  const skipped: AllocationRunResult['skipped'] = [];
  const summaries: RunRequestSummary[] = [];
  const allocations: Allocation[] = [];
  let truncated = false;

  // 1. Read eligible requests (index read; each request is re-read consistently before writing).
  const active = (
    await Promise.all(
      (['OPEN', 'PARTIALLY_ALLOCATED'] as const).map((s) => queryAll(ctx, { index: 'GSI1', pk: gsi.reqStatus(s) })),
    )
  ).flatMap((r) => r.items);

  // 2. Validate scoring inputs and score.
  const shelters = new Map<string, Item | undefined>();
  const candidates: Candidate[] = [];
  for (const item of active) {
    const requestId = item.requestId as string;
    const shelterId = item.shelterId as string;
    const category = item.category as Category;
    if (!shelters.has(shelterId)) {
      const res = await ctx.doc.send(new GetCommand({ TableName: TABLE(ctx), Key: key.shelter(shelterId), ConsistentRead: true }));
      shelters.set(shelterId, res.Item);
    }
    const shelter = shelters.get(shelterId);
    try {
      if (!shelter) throw new ScoringInputError('shelter missing');
      const score = scoreRequest({
        severity: item.severity as never,
        quantityRequested: item.quantityRequested as number,
        quantityAllocated: item.quantityAllocated as number,
        occupants: shelter.occupants as number,
        capacity: shelter.capacity as number,
        createdAt: item.createdAt as string,
        now: runNow,
      });
      candidates.push({ item, requestId, shelterId, category, score, createdAt: item.createdAt as string });
    } catch (e) {
      if (!(e instanceof ScoringInputError)) throw e;
      skipped.push({ requestId, reason: 'INVALID_SCORING_INPUT', detail: e.message });
      summaries.push({ requestId, shelterId, category, score: null, scoreBreakdown: [], allocatedThisRun: 0, remainingAfterRun: (item.quantityRequested as number) - (item.quantityAllocated as number), outcome: 'SKIPPED', reason: 'INVALID_SCORING_INPUT' });
    }
  }

  // 3. Deterministic ordering.
  candidates.sort(compareCandidates);

  // 4. Inventory per category (oldest lot first = GSI1SK order).
  const lots = new Map<Category, { lotId: string; available: number }[]>();
  for (const category of CATEGORIES) {
    if (!candidates.some((c) => c.category === category)) continue;
    const res = await queryAll(ctx, { index: 'GSI1', pk: gsi.invCat(category) });
    lots.set(
      category,
      res.items
        .filter((l) => (l.quantityAvailable as number) > 0)
        .map((l) => ({ lotId: l.lotId as string, available: l.quantityAvailable as number })),
    );
  }

  // 5. Greedy allocation.
  for (const c of candidates) {
    const requested = c.item.quantityRequested as number;
    let remaining = requested - (c.item.quantityAllocated as number);
    let allocatedThisRun = 0;
    let reason: SkipReason | undefined;

    for (const lot of lots.get(c.category) ?? []) {
      if (remaining <= 0) break;
      if (allocations.length >= LIMITS.allocationsPerRun) {
        truncated = true;
        reason = 'RUN_CAP_REACHED';
        break;
      }
      if (opts.dryRun) {
        const qty = Math.min(remaining, lot.available);
        if (qty <= 0) continue;
        lot.available -= qty;
        remaining -= qty;
        allocatedThisRun += qty;
        allocations.push({
          allocationId: 'dry-run', requestId: c.requestId, lotId: lot.lotId, shelterId: c.shelterId, category: c.category,
          quantity: qty, score: c.score.score, scoreBreakdown: c.score.breakdown, scoringConfigVersion: c.score.scoringConfigVersion, createdAt: ranAt,
        });
        continue;
      }
      const step = await allocateFromLot(ctx, c, lot.lotId, correlationId);
      if (step.kind === 'allocated') {
        allocations.push(step.allocation);
        remaining = step.remaining;
        allocatedThisRun += step.allocation.quantity;
        lot.available -= step.allocation.quantity;
      } else if (step.kind === 'lot-empty') {
        lot.available = 0;
      } else if (step.kind === 'not-allocatable') {
        reason = 'REQUEST_NOT_ALLOCATABLE';
        break;
      } else if (step.kind === 'conflict') {
        reason = 'CONFLICT';
        break;
      } else break;
    }

    if (remaining > 0 && !reason) reason = 'INSUFFICIENT_INVENTORY';
    const outcome: RunRequestSummary['outcome'] =
      remaining === 0 ? 'FULLY_ALLOCATED' : allocatedThisRun > 0 ? 'PARTIALLY_ALLOCATED' : 'SKIPPED';
    summaries.push({
      requestId: c.requestId, shelterId: c.shelterId, category: c.category, score: c.score.score, scoreBreakdown: c.score.breakdown,
      allocatedThisRun, remainingAfterRun: remaining, outcome, ...(remaining > 0 && reason ? { reason } : {}),
    });
    if (remaining > 0 && reason) skipped.push({ requestId: c.requestId, reason });
  }

  const totals = {
    requestsConsidered: active.length,
    allocations: allocations.length,
    unitsAllocated: allocations.reduce((s, a) => s + a.quantity, 0),
  };
  let runId: string | null = null;
  if (!opts.dryRun) {
    runId = newId(ctx);
    const record: AllocationRunRecord = { runId, ranAt, totals, truncated, allocations, skipped: skipped.slice(0, 100) };
    await ctx.doc.send(
      new TransactWriteCommand({
        TransactItems: [
          { Put: { TableName: TABLE(ctx), Item: { ...key.run(runId), GSI1PK: gsi.runs, GSI1SK: `${ranAt}#${runId}`, entity: 'AllocationRun', ...record }, ConditionExpression: 'attribute_not_exists(PK)' } },
          auditPut(ctx, { entityType: 'RUN', entityId: runId, action: 'ALLOCATION_RUN', actor: 'coordinator', summary: `Run allocated ${totals.unitsAllocated} units in ${totals.allocations} allocation(s)`, correlationId }),
        ],
      }),
    );
  }
  return { runId, dryRun: opts.dryRun, ranAt, allocations, requests: summaries, skipped, truncated, totals };
}

export async function listRuns(ctx: Ctx, limit: number, cursor?: string) {
  const page = await queryPage(ctx, { kind: 'runs', index: 'GSI1', pk: gsi.runs, limit, forward: false, ...(cursor ? { cursor } : {}) });
  return { items: page.items.map((i) => strip<AllocationRunRecord>(i)), nextCursor: page.nextCursor };
}


/** Delivery task lifecycle: OPEN -> CLAIMED -> IN_TRANSIT -> DELIVERED (release: CLAIMED -> OPEN). */
import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { DeliveryTask, TaskStatus } from '@warmroute/shared';
import type { Ctx } from '../context.js';
import { conflict, forbidden, notFound, unauthorized, unavailable } from '../errors.js';
import { gsi, key, strip } from '../keys.js';
import { iso, queryPage, sleep } from '../util.js';
import { auditPut, type TransactItem } from './audit.js';

const TABLE = (ctx: Ctx) => ctx.config.tableName;
type Item = Record<string, unknown>;
const MAX_ATTEMPTS = 3;
/** DELIVERED contends on the request's delivered-quantity compare-and-set, so it gets a larger (still bounded) budget. */
const MAX_DELIVER_ATTEMPTS = 10;

export const toTask = (i: Item) => strip<DeliveryTask>(i);

async function getTaskItem(ctx: Ctx, taskId: string): Promise<Item> {
  const res = await ctx.doc.send(new GetCommand({ TableName: TABLE(ctx), Key: key.task(taskId), ConsistentRead: true }));
  if (!res.Item) throw notFound('Task');
  return res.Item;
}
export async function getTask(ctx: Ctx, taskId: string) {
  return toTask(await getTaskItem(ctx, taskId));
}

export async function listTasks(
  ctx: Ctx,
  opts: { status?: TaskStatus; volunteerId?: string; limit: number; cursor?: string },
) {
  const cursor = opts.cursor ? { cursor: opts.cursor } : {};
  if (opts.volunteerId) {
    const page = await queryPage(ctx, { kind: 'task-vol', index: 'GSI2', pk: gsi.taskVol(opts.volunteerId), limit: opts.limit, forward: false, ...cursor });
    return { items: page.items.map(toTask), nextCursor: page.nextCursor };
  }
  if (opts.status) {
    const page = await queryPage(ctx, { kind: 'task-status', index: 'GSI1', pk: gsi.taskStatus(opts.status), limit: opts.limit, forward: false, ...cursor });
    return { items: page.items.map(toTask), nextCursor: page.nextCursor };
  }
  const pages = await Promise.all(
    (['OPEN', 'CLAIMED', 'IN_TRANSIT', 'DELIVERED'] as const).map((s) =>
      queryPage(ctx, { kind: 'task-status', index: 'GSI1', pk: gsi.taskStatus(s), limit: opts.limit, forward: false }),
    ),
  );
  const merged = pages.flatMap((p) => p.items).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return { items: merged.slice(0, opts.limit).map(toTask), nextCursor: null };
}

interface Cancel {
  reasons: string[];
}
function cancellation(err: unknown): Cancel | null {
  if (!(err instanceof Error) || err.name !== 'TransactionCanceledException') return null;
  const reasons = (err as unknown as { CancellationReasons?: { Code?: string }[] }).CancellationReasons ?? [];
  return { reasons: reasons.map((r) => r.Code ?? 'None') };
}

/** ConditionCheck that the presented token is still the active one (revocation is atomic with the write). */
const tokenCheck = (ctx: Ctx, volunteerId: string, presentedHash: string): TransactItem => ({
  ConditionCheck: {
    TableName: TABLE(ctx),
    Key: key.volunteer(volunteerId),
    ConditionExpression: 'tokenHash = :h',
    ExpressionAttributeValues: { ':h': presentedHash },
  },
});

export interface Caller {
  volunteerId: string;
  presentedHash: string;
}

/**
 * Claim. Exactly one concurrent caller commits (condition `status = OPEN`). A repeat claim by
 * the current owner is a read-only 200 and never regresses status or writes audit events.
 */
export async function claimTask(ctx: Ctx, taskId: string, caller: Caller, correlationId: string): Promise<DeliveryTask> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const task = await getTaskItem(ctx, taskId);
    const status = task.status as TaskStatus;
    if (task.claimedBy === caller.volunteerId && status !== 'OPEN' && status !== 'CANCELLED') return toTask(task);
    if (status === 'CANCELLED') throw conflict('INVALID_STATE_TRANSITION', 'Task is cancelled');
    if (status !== 'OPEN') throw conflict('TASK_ALREADY_CLAIMED', 'Task is already claimed');

    const now = iso(ctx);
    try {
      await ctx.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            tokenCheck(ctx, caller.volunteerId, caller.presentedHash),
            {
              Update: {
                TableName: TABLE(ctx),
                Key: key.task(taskId),
                UpdateExpression: 'SET #st = :claimed, claimedBy = :v, claimedAt = :now, GSI1PK = :g1, GSI2PK = :g2, GSI2SK = :g2sk',
                ConditionExpression: '#st = :open',
                ExpressionAttributeNames: { '#st': 'status' },
                ExpressionAttributeValues: {
                  ':claimed': 'CLAIMED', ':open': 'OPEN', ':v': caller.volunteerId, ':now': now,
                  ':g1': gsi.taskStatus('CLAIMED'), ':g2': gsi.taskVol(caller.volunteerId), ':g2sk': `${now}#${taskId}`,
                },
              },
            },
            auditPut(ctx, { entityType: 'TASK', entityId: taskId, action: 'TASK_CLAIMED', actor: `volunteer:${caller.volunteerId}`, summary: 'Task claimed', correlationId }),
          ],
        }),
      );
      return toTask(await getTaskItem(ctx, taskId));
    } catch (err) {
      const c = cancellation(err);
      if (!c) throw err;
      if (c.reasons[0] === 'ConditionalCheckFailed') throw unauthorized(); // token revoked/replaced
      if (c.reasons.includes('TransactionConflict')) await sleep(10 * (attempt + 1) + Math.floor(Math.random() * 10));
      // Task condition failed or conflict: loop re-reads and returns a definitive 200/409.
    }
  }
  throw unavailable();
}

export async function releaseTask(ctx: Ctx, taskId: string, caller: Caller, correlationId: string): Promise<DeliveryTask> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const task = await getTaskItem(ctx, taskId);
    if (task.claimedBy !== caller.volunteerId) throw forbidden('Task is not claimed by you');
    if (task.status !== 'CLAIMED') throw conflict('INVALID_STATE_TRANSITION', `Cannot release a ${String(task.status)} task`);
    try {
      await ctx.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            tokenCheck(ctx, caller.volunteerId, caller.presentedHash),
            {
              Update: {
                TableName: TABLE(ctx),
                Key: key.task(taskId),
                UpdateExpression: 'SET #st = :open, claimedBy = :null, claimedAt = :null, GSI1PK = :g1 REMOVE GSI2PK, GSI2SK',
                ConditionExpression: '#st = :claimed AND claimedBy = :v',
                ExpressionAttributeNames: { '#st': 'status' },
                ExpressionAttributeValues: { ':open': 'OPEN', ':claimed': 'CLAIMED', ':null': null, ':v': caller.volunteerId, ':g1': gsi.taskStatus('OPEN') },
              },
            },
            auditPut(ctx, { entityType: 'TASK', entityId: taskId, action: 'TASK_RELEASED', actor: `volunteer:${caller.volunteerId}`, summary: 'Task released to OPEN', correlationId }),
          ],
        }),
      );
      return toTask(await getTaskItem(ctx, taskId));
    } catch (err) {
      const c = cancellation(err);
      if (!c) throw err;
      if (c.reasons[0] === 'ConditionalCheckFailed') throw unauthorized();
    }
  }
  throw unavailable();
}

const NEXT: Record<'IN_TRANSIT' | 'DELIVERED', TaskStatus> = { IN_TRANSIT: 'CLAIMED', DELIVERED: 'IN_TRANSIT' };

/** CLAIMED -> IN_TRANSIT -> DELIVERED, claimer only. DELIVERED also advances the request. */
export async function advanceTask(
  ctx: Ctx,
  taskId: string,
  target: 'IN_TRANSIT' | 'DELIVERED',
  caller: Caller,
  correlationId: string,
): Promise<DeliveryTask> {
  const expected = NEXT[target];
  const attempts = target === 'DELIVERED' ? MAX_DELIVER_ATTEMPTS : MAX_ATTEMPTS;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const task = await getTaskItem(ctx, taskId);
    if (task.claimedBy !== caller.volunteerId) throw forbidden('Task is not claimed by you');
    if (task.status !== expected) throw conflict('INVALID_STATE_TRANSITION', `Cannot move a ${String(task.status)} task to ${target}`);
    const now = iso(ctx);
    const actor = `volunteer:${caller.volunteerId}`;
    const items: TransactItem[] = [
      tokenCheck(ctx, caller.volunteerId, caller.presentedHash),
      {
        Update: {
          TableName: TABLE(ctx),
          Key: key.task(taskId),
          UpdateExpression: `SET #st = :target, GSI1PK = :g1, ${target === 'IN_TRANSIT' ? 'inTransitAt' : 'deliveredAt'} = :now`,
          ConditionExpression: 'claimedBy = :v AND #st = :expected',
          ExpressionAttributeNames: { '#st': 'status' },
          ExpressionAttributeValues: { ':target': target, ':expected': expected, ':v': caller.volunteerId, ':now': now, ':g1': gsi.taskStatus(target) },
        },
      },
      auditPut(ctx, { entityType: 'TASK', entityId: taskId, action: `TASK_${target}`, actor, summary: `Task moved to ${target}`, correlationId }),
    ];
    if (target === 'DELIVERED') {
      const req = await ctx.doc.send(new GetCommand({ TableName: TABLE(ctx), Key: key.request(task.requestId as string), ConsistentRead: true }));
      const prev = (req.Item?.quantityDelivered as number | undefined) ?? 0;
      const total = (req.Item?.quantityRequested as number | undefined) ?? 0;
      const delivered = prev + (task.quantity as number);
      const fulfilled = delivered === total;
      items.push(
        {
          Update: {
            TableName: TABLE(ctx),
            Key: key.request(task.requestId as string),
            UpdateExpression: fulfilled
              ? 'SET quantityDelivered = :new, #st = :ful, GSI1PK = :g'
              : 'SET quantityDelivered = :new',
            ConditionExpression: 'quantityDelivered = :prev',
            ExpressionAttributeNames: fulfilled ? { '#st': 'status' } : undefined,
            ExpressionAttributeValues: {
              ':new': delivered, ':prev': prev,
              ...(fulfilled ? { ':ful': 'FULFILLED', ':g': gsi.reqStatus('FULFILLED') } : {}),
            },
          },
        },
        auditPut(ctx, { entityType: 'REQUEST', entityId: task.requestId as string, action: 'REQUEST_DELIVERY_RECORDED', actor, summary: `Delivered ${delivered}/${total}${fulfilled ? '; fulfilled' : ''}`, correlationId }),
      );
    }
    try {
      await ctx.doc.send(new TransactWriteCommand({ TransactItems: items }));
      return toTask(await getTaskItem(ctx, taskId));
    } catch (err) {
      const c = cancellation(err);
      if (!c) throw err;
      if (c.reasons[0] === 'ConditionalCheckFailed') throw unauthorized();
      await sleep(5 + Math.floor(Math.random() * 15 * (attempt + 1))); // jittered backoff on contention
    }
  }
  throw unavailable();
}

/**
 * Recovery path (coordinator): return a CLAIMED or IN_TRANSIT task to OPEN, e.g. when its volunteer
 * is unreachable or their token was revoked (DEC-029). Guarded by the current status.
 */
export async function unassignTask(ctx: Ctx, taskId: string, correlationId: string): Promise<DeliveryTask> {
  const task = await getTaskItem(ctx, taskId);
  const previous = task.claimedBy as string | null;
  try {
    await ctx.doc.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Update: {
              TableName: TABLE(ctx),
              Key: key.task(taskId),
              UpdateExpression: 'SET #st = :open, claimedBy = :null, claimedAt = :null, inTransitAt = :null, GSI1PK = :g1 REMOVE GSI2PK, GSI2SK',
              ConditionExpression: '(#st = :claimed OR #st = :transit) AND claimedBy = :prev',
              ExpressionAttributeNames: { '#st': 'status' },
              ExpressionAttributeValues: { ':open': 'OPEN', ':claimed': 'CLAIMED', ':transit': 'IN_TRANSIT', ':null': null, ':prev': previous, ':g1': gsi.taskStatus('OPEN') },
            },
          },
          auditPut(ctx, { entityType: 'TASK', entityId: taskId, action: 'TASK_UNASSIGNED', actor: 'coordinator', summary: `Coordinator returned task to OPEN (was held by volunteer:${previous ?? 'none'})`, correlationId }),
        ],
      }),
    );
  } catch (err) {
    if (cancellation(err)) throw conflict('INVALID_STATE_TRANSITION', 'Only a CLAIMED or IN_TRANSIT task can be unassigned');
    throw err;
  }
  return toTask(await getTaskItem(ctx, taskId));
}

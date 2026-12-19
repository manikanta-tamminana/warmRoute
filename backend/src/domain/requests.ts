import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { Allocation, RequestCreate, RequestStatus, SupplyRequest } from '@warmroute/shared';
import type { Ctx } from '../context.js';
import { conflict, notFound } from '../errors.js';
import { gsi, key, strip } from '../keys.js';
import { scoreRequest, ScoringInputError } from '../scoring.js';
import { iso, newId, queryPage } from '../util.js';
import { auditPut } from './audit.js';
import { getShelterItem } from './shelters.js';

const TABLE = (ctx: Ctx) => ctx.config.tableName;
type Item = Record<string, unknown>;
const ACTIVE = new Set<RequestStatus>(['OPEN', 'PARTIALLY_ALLOCATED']);

/** Live urgency for an active request; null when the shelter data is unusable (never silently 0). */
export function urgencyFor(req: SupplyRequest, shelter: Item | undefined, now: Date) {
  if (!ACTIVE.has(req.status) || !shelter) return null;
  try {
    return scoreRequest({
      severity: req.severity,
      quantityRequested: req.quantityRequested,
      quantityAllocated: req.quantityAllocated,
      occupants: shelter.occupants as number,
      capacity: shelter.capacity as number,
      createdAt: req.createdAt,
      now,
    });
  } catch (e) {
    if (e instanceof ScoringInputError) return null;
    throw e;
  }
}

export function toRequest(item: Item): SupplyRequest {
  const r = strip<SupplyRequest>(item);
  return { ...r, remaining: r.quantityRequested - r.quantityAllocated };
}

export async function createRequest(ctx: Ctx, shelterId: string, input: RequestCreate, correlationId: string) {
  await getShelterItem(ctx, shelterId); // 404 if the shelter does not exist
  const requestId = newId(ctx);
  const createdAt = iso(ctx);
  const item = {
    ...key.request(requestId),
    GSI1PK: gsi.reqStatus('OPEN'),
    GSI1SK: `${createdAt}#${requestId}`,
    GSI2PK: gsi.reqShelter(shelterId),
    GSI2SK: `${createdAt}#${requestId}`,
    entity: 'SupplyRequest',
    requestId,
    shelterId,
    category: input.category,
    severity: input.severity,
    quantityRequested: input.quantity,
    quantityAllocated: 0,
    quantityDelivered: 0,
    status: 'OPEN',
    ...(input.note ? { note: input.note } : {}),
    createdAt,
  };
  await ctx.doc.send(
    new TransactWriteCommand({
      TransactItems: [
        { ConditionCheck: { TableName: TABLE(ctx), Key: key.shelter(shelterId), ConditionExpression: 'attribute_exists(PK)' } },
        { Put: { TableName: TABLE(ctx), Item: item, ConditionExpression: 'attribute_not_exists(PK)' } },
        auditPut(ctx, {
          entityType: 'REQUEST',
          entityId: requestId,
          action: 'REQUEST_CREATED',
          actor: 'coordinator',
          summary: `Request for ${input.quantity} ${input.category} (${input.severity})`,
          correlationId,
        }),
      ],
    }),
  );
  const req = toRequest(item);
  const shelter = await getShelterItem(ctx, shelterId);
  return { ...req, urgency: urgencyFor(req, shelter, ctx.now()) };
}

export async function getRequestItem(ctx: Ctx, requestId: string): Promise<Item> {
  const res = await ctx.doc.send(new GetCommand({ TableName: TABLE(ctx), Key: key.request(requestId), ConsistentRead: true }));
  if (!res.Item) throw notFound('Request');
  return res.Item;
}

async function withUrgency(ctx: Ctx, items: Item[]): Promise<SupplyRequest[]> {
  const shelters = new Map<string, Item | undefined>();
  const now = ctx.now();
  const out: SupplyRequest[] = [];
  for (const it of items) {
    const req = toRequest(it);
    if (!shelters.has(req.shelterId)) {
      shelters.set(req.shelterId, await getShelterItem(ctx, req.shelterId).catch(() => undefined));
    }
    out.push({ ...req, urgency: urgencyFor(req, shelters.get(req.shelterId), now) });
  }
  return out;
}

export async function getRequest(ctx: Ctx, requestId: string) {
  return (await withUrgency(ctx, [await getRequestItem(ctx, requestId)]))[0]!;
}

export async function listRequests(
  ctx: Ctx,
  opts: { status?: RequestStatus; shelterId?: string; limit: number; cursor?: string },
) {
  const cursor = opts.cursor ? { cursor: opts.cursor } : {};
  if (opts.shelterId) {
    const page = await queryPage(ctx, {
      kind: 'req-shelter', index: 'GSI2', pk: gsi.reqShelter(opts.shelterId), limit: opts.limit, forward: false, ...cursor,
    });
    return { items: await withUrgency(ctx, page.items), nextCursor: page.nextCursor };
  }
  if (opts.status) {
    const page = await queryPage(ctx, {
      kind: 'req-status', index: 'GSI1', pk: gsi.reqStatus(opts.status), limit: opts.limit, forward: false, ...cursor,
    });
    return { items: await withUrgency(ctx, page.items), nextCursor: page.nextCursor };
  }
  // Unfiltered: newest first across the active statuses is not indexable in one query;
  // the contract requires one filter at a time, so default to OPEN + PARTIALLY_ALLOCATED merged.
  const pages = await Promise.all(
    (['OPEN', 'PARTIALLY_ALLOCATED', 'ALLOCATED', 'FULFILLED'] as const).map((s) =>
      queryPage(ctx, { kind: 'req-status', index: 'GSI1', pk: gsi.reqStatus(s), limit: opts.limit, forward: false }),
    ),
  );
  const merged = pages.flatMap((p) => p.items).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return { items: await withUrgency(ctx, merged.slice(0, opts.limit)), nextCursor: null };
}

export async function listRequestAllocations(ctx: Ctx, requestId: string, limit: number, cursor?: string) {
  await getRequestItem(ctx, requestId);
  const page = await queryPage(ctx, {
    kind: 'req-alloc', pk: `REQ#${requestId}`, skPrefix: 'ALLOC#', limit, ...(cursor ? { cursor } : {}),
  });
  return { items: page.items.map((i) => strip<Allocation>(i)), nextCursor: page.nextCursor };
}

/**
 * Coordinator cancels a request that has received nothing yet. A request with allocated stock
 * cannot be cancelled in v1 (that would require returning inventory); the condition enforces it.
 */
export async function cancelRequest(ctx: Ctx, requestId: string, correlationId: string): Promise<SupplyRequest> {
  await getRequestItem(ctx, requestId); // 404 when unknown
  try {
    await ctx.doc.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Update: {
              TableName: TABLE(ctx),
              Key: key.request(requestId),
              UpdateExpression: 'SET #st = :c, GSI1PK = :g',
              ConditionExpression: '#st = :open AND quantityAllocated = :zero',
              ExpressionAttributeNames: { '#st': 'status' },
              ExpressionAttributeValues: { ':c': 'CANCELLED', ':open': 'OPEN', ':zero': 0, ':g': gsi.reqStatus('CANCELLED') },
            },
          },
          auditPut(ctx, { entityType: 'REQUEST', entityId: requestId, action: 'REQUEST_CANCELLED', actor: 'coordinator', summary: 'Request cancelled before any allocation', correlationId }),
        ],
      }),
    );
  } catch (err) {
    if (err instanceof Error && err.name === 'TransactionCanceledException')
      throw conflict('INVALID_STATE_TRANSITION', 'Only an OPEN request with nothing allocated can be cancelled');
    throw err;
  }
  return getRequest(ctx, requestId);
}

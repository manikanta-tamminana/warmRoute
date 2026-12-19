import { ulid } from 'ulid';
import { QueryCommand, type QueryCommandInput } from '@aws-sdk/lib-dynamodb';
import type { Ctx } from './context.js';
import { badRequest, unavailable } from './errors.js';

export const newId = (ctx: Ctx): string => ulid(ctx.now().getTime());
export const iso = (ctx: Ctx): string => ctx.now().toISOString();

type Item = Record<string, unknown>;

/** Opaque, query-bound cursor. It wraps DynamoDB's LastEvaluatedKey and is validated on decode. */
export function encodeCursor(kind: string, key: Item | undefined): string | null {
  return key ? Buffer.from(JSON.stringify({ k: kind, key })).toString('base64url') : null;
}

export function decodeCursor(kind: string, pk: string, cursor: string | undefined): Item | undefined {
  if (!cursor) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      k?: string;
      key?: Record<string, unknown>;
    };
    const keyObj = parsed.key;
    const ok =
      parsed.k === kind &&
      keyObj &&
      typeof keyObj === 'object' &&
      Object.values(keyObj).every((v) => typeof v === 'string') &&
      (keyObj.PK === pk || keyObj.GSI1PK === pk || keyObj.GSI2PK === pk);
    if (!ok) throw new Error('bad cursor');
    return keyObj;
  } catch {
    throw badRequest('Invalid cursor', [{ field: 'cursor', issue: 'invalid or foreign cursor' }]);
  }
}

export interface PageOpts {
  kind: string;
  index?: 'GSI1' | 'GSI2';
  pk: string;
  skPrefix?: string;
  limit: number;
  cursor?: string;
  forward?: boolean;
  filter?: { expression: string; values: Item; names?: Record<string, string> };
}

/** One DynamoDB Query page. A page may hold fewer than `limit` items when a filter is used. */
export async function queryPage(ctx: Ctx, o: PageOpts): Promise<{ items: Item[]; nextCursor: string | null }> {
  const pkAttr = o.index ? `${o.index}PK` : 'PK';
  const skAttr = o.index ? `${o.index}SK` : 'SK';
  const input: QueryCommandInput = {
    TableName: ctx.config.tableName,
    ...(o.index ? { IndexName: o.index } : {}),
    KeyConditionExpression: o.skPrefix
      ? '#pk = :pk AND begins_with(#sk, :sk)'
      : '#pk = :pk',
    ExpressionAttributeNames: { '#pk': pkAttr, ...(o.skPrefix ? { '#sk': skAttr } : {}), ...o.filter?.names },
    ExpressionAttributeValues: {
      ':pk': o.pk,
      ...(o.skPrefix ? { ':sk': o.skPrefix } : {}),
      ...o.filter?.values,
    },
    ...(o.filter ? { FilterExpression: o.filter.expression } : {}),
    Limit: o.limit,
    ScanIndexForward: o.forward ?? true,
    ExclusiveStartKey: decodeCursor(o.kind, o.pk, o.cursor),
  };
  try {
    const res = await ctx.doc.send(new QueryCommand(input));
    return {
      items: (res.Items ?? []) as Item[],
      nextCursor: encodeCursor(o.kind, res.LastEvaluatedKey),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'ValidationException' && o.cursor)
      throw badRequest('Invalid cursor', [{ field: 'cursor', issue: 'invalid or foreign cursor' }]);
    throw err;
  }
}

/** Read every item of a bounded query (used by dashboard/allocation); stops at `max` items. */
export async function queryAll(
  ctx: Ctx,
  o: Omit<PageOpts, 'kind' | 'limit' | 'cursor'>,
  max = 500,
): Promise<{ items: Item[]; truncated: boolean }> {
  const items: Item[] = [];
  let cursor: string | undefined;
  do {
    const page = await queryPage(ctx, { ...o, kind: 'all', limit: Math.min(100, max - items.length), ...(cursor ? { cursor } : {}) });
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor && items.length < max);
  return { items, truncated: Boolean(cursor) };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Error names DynamoDB uses for throttling; mapped to 503 by the error handler. */
export function isThrottle(err: unknown): boolean {
  const n = err instanceof Error ? err.name : '';
  return n === 'ProvisionedThroughputExceededException' || n === 'ThrottlingException' || n === 'RequestLimitExceeded';
}

export function throwUnavailableIfThrottled(err: unknown): void {
  if (isThrottle(err)) throw unavailable();
}

import { type TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import type { AuditEvent } from '@warmroute/shared';
import type { Ctx } from '../context.js';
import { auditPk, gsi, strip } from '../keys.js';
import { iso, newId, queryPage } from '../util.js';

export type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

export interface AuditInput {
  entityType: string;
  entityId: string;
  action: string;
  actor: string;
  /** Human-readable, never contains PII, tokens or hashes. */
  summary: string;
  correlationId: string;
}

/** Immutable audit event as a transaction item (never updated or deleted by any code path). */
export function auditPut(ctx: Ctx, e: AuditInput): TransactItem {
  const ts = iso(ctx);
  const eventId = newId(ctx);
  return {
    Put: {
      TableName: ctx.config.tableName,
      Item: {
        PK: auditPk(e.entityType, e.entityId),
        SK: `${ts}#${eventId}`,
        GSI1PK: gsi.auditDay(ts.slice(0, 10)),
        GSI1SK: `${ts}#${eventId}`,
        entity: 'AuditEvent',
        eventId,
        correlationId: e.correlationId,
        entityType: e.entityType,
        entityId: e.entityId,
        action: e.action,
        actor: e.actor,
        summary: e.summary,
        ts,
      },
      ConditionExpression: 'attribute_not_exists(PK)',
    },
  };
}

export async function entityAudit(
  ctx: Ctx,
  entityType: string,
  entityId: string,
  limit: number,
  cursor?: string,
) {
  const page = await queryPage(ctx, {
    kind: 'audit-entity',
    pk: auditPk(entityType, entityId),
    limit,
    forward: false,
    ...(cursor ? { cursor } : {}),
  });
  return { items: page.items.map((i) => strip<AuditEvent>(i)), nextCursor: page.nextCursor };
}

/** Newest-first feed across entities: walks back up to 7 day-buckets until `limit` is filled. */
export async function recentAudit(
  ctx: Ctx,
  limit: number,
  entityTypes?: string[],
): Promise<AuditEvent[]> {
  const out: AuditEvent[] = [];
  const day = new Date(ctx.now());
  for (let back = 0; back < 7 && out.length < limit; back++) {
    const bucket = new Date(day.getTime() - back * 86_400_000).toISOString().slice(0, 10);
    let cursor: string | undefined;
    do {
      const page = await queryPage(ctx, {
        kind: 'audit-day',
        index: 'GSI1',
        pk: gsi.auditDay(bucket),
        limit: 100,
        forward: false,
        ...(cursor ? { cursor } : {}),
      });
      for (const item of page.items) {
        const ev = strip<AuditEvent>(item);
        if (!entityTypes || entityTypes.includes(ev.entityType)) out.push(ev);
        if (out.length >= limit) return out;
      }
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  }
  return out;
}

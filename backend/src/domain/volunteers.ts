import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { Volunteer, VolunteerCreate } from '@warmroute/shared';
import { generateToken, hashToken } from '../auth.js';
import type { Ctx } from '../context.js';
import { notFound } from '../errors.js';
import { gsi, key, strip } from '../keys.js';
import { iso, newId, queryPage } from '../util.js';
import { auditPut } from './audit.js';

const TABLE = (ctx: Ctx) => ctx.config.tableName;
type Item = Record<string, unknown>;

/** Public view never contains the token hash; contact only for the coordinator. */
export function toVolunteer(item: Item, includeContact: boolean): Volunteer {
  const hasActiveToken = typeof item.tokenHash === 'string';
  const { contact, ...rest } = strip<Volunteer & { contact?: string }>(item);
  return { ...rest, hasActiveToken, ...(includeContact && contact !== undefined ? { contact } : {}) };
}

export async function createVolunteer(ctx: Ctx, input: VolunteerCreate, correlationId: string) {
  const volunteerId = newId(ctx);
  const token = generateToken();
  const now = iso(ctx);
  const item = {
    ...key.volunteer(volunteerId),
    GSI1PK: gsi.volunteers,
    GSI1SK: `${input.name}#${volunteerId}`,
    entity: 'Volunteer',
    volunteerId,
    name: input.name,
    contact: input.contact,
    tokenHash: hashToken(token),
    tokenUpdatedAt: now,
    createdAt: now,
  };
  await ctx.doc.send(
    new TransactWriteCommand({
      TransactItems: [
        { Put: { TableName: TABLE(ctx), Item: item, ConditionExpression: 'attribute_not_exists(PK)' } },
        auditPut(ctx, {
          entityType: 'VOLUNTEER',
          entityId: volunteerId,
          action: 'VOLUNTEER_REGISTERED',
          actor: 'anonymous',
          summary: 'Volunteer registered; token issued',
          correlationId,
        }),
      ],
    }),
  );
  // The token appears in this response only; it is never stored or returned again.
  return { volunteerId, name: input.name, createdAt: now, token };
}

export async function listVolunteers(ctx: Ctx, limit: number, cursor?: string) {
  const page = await queryPage(ctx, { kind: 'volunteers', index: 'GSI1', pk: gsi.volunteers, limit, ...(cursor ? { cursor } : {}) });
  return { items: page.items.map((i) => toVolunteer(i, true)), nextCursor: page.nextCursor };
}

export async function getVolunteerItem(ctx: Ctx, volunteerId: string) {
  const res = await ctx.doc.send(new GetCommand({ TableName: TABLE(ctx), Key: key.volunteer(volunteerId), ConsistentRead: true }));
  if (!res.Item) throw notFound('Volunteer');
  return res.Item;
}

async function setToken(ctx: Ctx, volunteerId: string, token: string | null, correlationId: string) {
  const now = iso(ctx);
  try {
    await ctx.doc.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Update: {
              TableName: TABLE(ctx),
              Key: key.volunteer(volunteerId),
              ConditionExpression: 'attribute_exists(PK)',
              UpdateExpression: token ? 'SET tokenHash = :h, tokenUpdatedAt = :now' : 'REMOVE tokenHash SET tokenUpdatedAt = :now',
              ExpressionAttributeValues: token ? { ':h': hashToken(token), ':now': now } : { ':now': now },
            },
          },
          auditPut(ctx, {
            entityType: 'VOLUNTEER',
            entityId: volunteerId,
            action: token ? 'TOKEN_REPLACED' : 'TOKEN_REVOKED',
            actor: 'coordinator',
            summary: token ? 'Volunteer token replaced' : 'Volunteer token revoked',
            correlationId,
          }),
        ],
      }),
    );
  } catch (err) {
    if (err instanceof Error && err.name === 'TransactionCanceledException') throw notFound('Volunteer');
    throw err;
  }
}

export async function replaceToken(ctx: Ctx, volunteerId: string, correlationId: string) {
  const token = generateToken();
  await setToken(ctx, volunteerId, token, correlationId);
  return { volunteerId, token };
}

export async function revokeToken(ctx: Ctx, volunteerId: string, correlationId: string) {
  await setToken(ctx, volunteerId, null, correlationId);
}

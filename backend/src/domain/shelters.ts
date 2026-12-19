import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { Shelter, ShelterCreate, ShelterUpdate } from '@warmroute/shared';
import type { Ctx } from '../context.js';
import { badRequest, notFound, unavailable } from '../errors.js';
import { gsi, key, strip } from '../keys.js';
import { iso, newId, queryPage } from '../util.js';
import { auditPut } from './audit.js';

const TABLE = (ctx: Ctx) => ctx.config.tableName;
type Item = Record<string, unknown>;

/** Public shape hides the PII `contact` field unless the caller is the coordinator. */
export function toShelter(item: Item, includeContact: boolean): Shelter {
  const { contact, ...rest } = strip<Shelter & { contact?: string }>(item);
  return includeContact && contact !== undefined ? { ...rest, contact } : (rest as Shelter);
}

export async function createShelter(ctx: Ctx, input: ShelterCreate, correlationId: string): Promise<Shelter> {
  const shelterId = newId(ctx);
  const now = iso(ctx);
  const item = {
    ...key.shelter(shelterId),
    GSI1PK: gsi.shelters,
    GSI1SK: `${input.name}#${shelterId}`,
    entity: 'Shelter',
    shelterId,
    ...input,
    createdAt: now,
    updatedAt: now,
  };
  await ctx.doc.send(
    new TransactWriteCommand({
      TransactItems: [
        { Put: { TableName: TABLE(ctx), Item: item, ConditionExpression: 'attribute_not_exists(PK)' } },
        auditPut(ctx, {
          entityType: 'SHELTER',
          entityId: shelterId,
          action: 'SHELTER_REGISTERED',
          actor: 'coordinator',
          summary: `Shelter registered (capacity ${input.capacity}, occupants ${input.occupants})`,
          correlationId,
        }),
      ],
    }),
  );
  return toShelter(item, true);
}

export async function getShelterItem(ctx: Ctx, shelterId: string): Promise<Item> {
  const res = await ctx.doc.send(
    new GetCommand({ TableName: TABLE(ctx), Key: key.shelter(shelterId), ConsistentRead: true }),
  );
  if (!res.Item) throw notFound('Shelter');
  return res.Item;
}

export async function getShelter(ctx: Ctx, shelterId: string, includeContact: boolean) {
  return toShelter(await getShelterItem(ctx, shelterId), includeContact);
}

export async function listShelters(ctx: Ctx, limit: number, includeContact: boolean, cursor?: string) {
  const page = await queryPage(ctx, {
    kind: 'shelters',
    index: 'GSI1',
    pk: gsi.shelters,
    limit,
    ...(cursor ? { cursor } : {}),
  });
  return { items: page.items.map((i) => toShelter(i, includeContact)), nextCursor: page.nextCursor };
}

/**
 * Partial update. The merged result must satisfy occupants <= capacity, so the write is a
 * compare-and-set on the capacity/occupants that were validated (bounded retry, then 503).
 */
export async function updateShelter(
  ctx: Ctx,
  shelterId: string,
  patch: ShelterUpdate,
  correlationId: string,
): Promise<Shelter> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await getShelterItem(ctx, shelterId);
    const capacity = patch.capacity ?? (current.capacity as number);
    const occupants = patch.occupants ?? (current.occupants as number);
    if (occupants > capacity)
      throw badRequest('Occupants cannot exceed capacity', [
        { field: 'occupants', issue: 'occupants cannot exceed capacity' },
      ]);
    const next = { ...current, ...patch, updatedAt: iso(ctx) } as Item;
    if (next.name !== current.name) next.GSI1SK = `${next.name as string}#${shelterId}`;
    try {
      await ctx.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: TABLE(ctx),
                Item: next,
                ConditionExpression: '#cap = :cap AND occupants = :occ AND updatedAt = :upd',
                ExpressionAttributeNames: { '#cap': 'capacity' }, // CAPACITY is a DynamoDB reserved word
                ExpressionAttributeValues: { ':cap': current.capacity, ':occ': current.occupants, ':upd': current.updatedAt },
              },
            },
            auditPut(ctx, {
              entityType: 'SHELTER',
              entityId: shelterId,
              action: 'SHELTER_UPDATED',
              actor: 'coordinator',
              summary: `Shelter updated: fields ${Object.keys(patch).filter((k) => k !== 'contact').join(', ') || 'contact'}; capacity ${capacity}, occupants ${occupants}`,
              correlationId,
            }),
          ],
        }),
      );
      return toShelter(next, true);
    } catch (err) {
      if (err instanceof Error && err.name === 'TransactionCanceledException') continue;
      throw err;
    }
  }
  throw unavailable();
}

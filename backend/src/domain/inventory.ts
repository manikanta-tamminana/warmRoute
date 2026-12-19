import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import {
  CATEGORIES,
  type Category,
  type Donation,
  type DonationCreate,
  type Donor,
  type DonorCreate,
  type InventoryLot,
  type InventorySummaryRow,
} from '@warmroute/shared';
import type { Ctx } from '../context.js';
import { badRequest, notFound } from '../errors.js';
import { gsi, key, strip } from '../keys.js';
import { iso, newId, queryAll, queryPage } from '../util.js';
import { auditPut, type TransactItem } from './audit.js';

type Item = Record<string, unknown>;
const TABLE = (ctx: Ctx) => ctx.config.tableName;

// ---------- Donors ----------
export async function createDonor(ctx: Ctx, input: DonorCreate, correlationId: string): Promise<Donor> {
  const donorId = newId(ctx);
  const createdAt = iso(ctx);
  await ctx.doc.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: TABLE(ctx),
            Item: {
              ...key.donor(donorId),
              GSI1PK: gsi.donors,
              GSI1SK: `${input.name}#${donorId}`,
              entity: 'Donor',
              donorId,
              name: input.name,
              contact: input.contact,
              createdAt,
            },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
        auditPut(ctx, {
          entityType: 'DONOR',
          entityId: donorId,
          action: 'DONOR_REGISTERED',
          actor: 'coordinator',
          summary: 'Donor registered',
          correlationId,
        }),
      ],
    }),
  );
  return { donorId, name: input.name, createdAt };
}

export async function listDonors(ctx: Ctx, limit: number, cursor?: string) {
  const page = await queryPage(ctx, {
    kind: 'donors',
    index: 'GSI1',
    pk: gsi.donors,
    limit,
    ...(cursor ? { cursor } : {}),
  });
  // Donor contact is PII: the public shape carries id, name and createdAt only.
  return {
    items: page.items.map((i) => {
      const d = strip<Donor & { contact?: string }>(i);
      return { donorId: d.donorId, name: d.name, createdAt: d.createdAt } satisfies Donor;
    }),
    nextCursor: page.nextCursor,
  };
}

// ---------- Donations ----------
export async function createDonation(
  ctx: Ctx,
  input: DonationCreate,
  correlationId: string,
): Promise<{ donation: Donation; lots: InventoryLot[] }> {
  const donationId = newId(ctx);
  const createdAt = iso(ctx);
  const donor = await ctx.doc.send(
    new GetCommand({ TableName: TABLE(ctx), Key: key.donor(input.donorId), ConsistentRead: true }),
  );
  if (!donor.Item) throw badRequest('Unknown donor', [{ field: 'donorId', issue: 'donor does not exist' }]);

  const lots: InventoryLot[] = input.items.map((it) => ({
    lotId: newId(ctx),
    donationId,
    donorId: input.donorId,
    category: it.category,
    unit: it.unit,
    quantityTotal: it.quantity,
    quantityAvailable: it.quantity,
    createdAt,
  }));

  const items: TransactItem[] = [
    // Guards against a donor removed between the read and the write.
    { ConditionCheck: { TableName: TABLE(ctx), Key: key.donor(input.donorId), ConditionExpression: 'attribute_exists(PK)' } },
    {
      Put: {
        TableName: TABLE(ctx),
        Item: { ...key.donation(input.donorId, donationId), entity: 'Donation', donationId, donorId: input.donorId, createdAt },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    ...lots.map<TransactItem>((lot) => ({
      Put: {
        TableName: TABLE(ctx),
        Item: {
          ...key.lot(lot.lotId),
          GSI1PK: gsi.invCat(lot.category),
          GSI1SK: `${createdAt}#${lot.lotId}`,
          entity: 'InventoryLot',
          ...lot,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    })),
    auditPut(ctx, {
      entityType: 'DONATION',
      entityId: donationId,
      action: 'DONATION_REGISTERED',
      actor: 'coordinator',
      summary: `Donation registered with ${lots.length} item(s)`,
      correlationId,
    }),
    ...lots.map((lot) =>
      auditPut(ctx, {
        entityType: 'LOT',
        entityId: lot.lotId,
        action: 'LOT_RECEIVED',
        actor: 'coordinator',
        summary: `Received ${lot.quantityTotal} ${lot.unit} of ${lot.category}`,
        correlationId,
      }),
    ),
  ];
  await ctx.doc.send(new TransactWriteCommand({ TransactItems: items }));
  return { donation: { donationId, donorId: input.donorId, createdAt }, lots };
}

// ---------- Inventory reads ----------
const toLot = (i: Item) => strip<InventoryLot>(i);

export async function listInventory(
  ctx: Ctx,
  opts: { category?: Category; availableOnly: boolean; limit: number; cursor?: string },
) {
  const filter = opts.availableOnly
    ? { expression: 'quantityAvailable > :zero', values: { ':zero': 0 } }
    : undefined;
  if (opts.category) {
    const page = await queryPage(ctx, {
      kind: 'inventory',
      index: 'GSI1',
      pk: gsi.invCat(opts.category),
      limit: opts.limit,
      ...(opts.cursor ? { cursor: opts.cursor } : {}),
      ...(filter ? { filter } : {}),
    });
    return { items: page.items.map(toLot), nextCursor: page.nextCursor };
  }
  // No category: first page of each category (decision DEC-027); no cursor is offered.
  const lists = await Promise.all(
    CATEGORIES.map((category) =>
      queryPage(ctx, {
        kind: 'inventory',
        index: 'GSI1',
        pk: gsi.invCat(category),
        limit: opts.limit,
        ...(filter ? { filter } : {}),
      }),
    ),
  );
  const items = lists.flatMap((l) => l.items.map(toLot));
  items.sort((a, b) => (a.createdAt === b.createdAt ? a.lotId.localeCompare(b.lotId) : a.createdAt.localeCompare(b.createdAt)));
  return { items, nextCursor: null };
}

/** Per-category totals, computed from lots (bounded to 500 lots per category). */
export async function inventorySummary(ctx: Ctx): Promise<{ rows: InventorySummaryRow[]; truncated: boolean }> {
  let truncated = false;
  const rows = await Promise.all(
    CATEGORIES.map(async (category) => {
      const res = await queryAll(ctx, { index: 'GSI1', pk: gsi.invCat(category) });
      truncated ||= res.truncated;
      const lots = res.items.map(toLot);
      return {
        category,
        quantityTotal: lots.reduce((s, l) => s + l.quantityTotal, 0),
        quantityAvailable: lots.reduce((s, l) => s + l.quantityAvailable, 0),
        quantityAllocated: lots.reduce((s, l) => s + (l.quantityTotal - l.quantityAvailable), 0),
        lots: lots.length,
      } satisfies InventorySummaryRow;
    }),
  );
  return { rows, truncated };
}

export async function getLot(ctx: Ctx, lotId: string): Promise<InventoryLot> {
  const res = await ctx.doc.send(new GetCommand({ TableName: TABLE(ctx), Key: key.lot(lotId), ConsistentRead: true }));
  if (!res.Item) throw notFound('Lot');
  return toLot(res.Item);
}

import { TASK_STATUSES, type Dashboard, type TaskStatus, type VolunteerActivity } from '@warmroute/shared';
import type { Ctx } from '../context.js';
import { gsi } from '../keys.js';
import { queryAll } from '../util.js';
import { recentAudit } from './audit.js';
import { inventorySummary } from './inventory.js';
import { toRequest, urgencyFor } from './requests.js';
import { getShelterItem } from './shelters.js';

/** Aggregates computed from stored data on each call (bounded to 500 items per query; no counters). */
export async function buildDashboard(ctx: Ctx): Promise<Dashboard> {
  const now = ctx.now();
  const [inv, shelters, volunteerList, open, partial, allocated, fulfilled, recent, ...taskLists] = await Promise.all([
    inventorySummary(ctx),
    queryAll(ctx, { index: 'GSI1', pk: gsi.shelters }),
    queryAll(ctx, { index: 'GSI1', pk: gsi.volunteers }),
    queryAll(ctx, { index: 'GSI1', pk: gsi.reqStatus('OPEN') }),
    queryAll(ctx, { index: 'GSI1', pk: gsi.reqStatus('PARTIALLY_ALLOCATED') }),
    queryAll(ctx, { index: 'GSI1', pk: gsi.reqStatus('ALLOCATED') }),
    queryAll(ctx, { index: 'GSI1', pk: gsi.reqStatus('FULFILLED') }),
    recentAudit(ctx, 15),
    ...TASK_STATUSES.map((s) => queryAll(ctx, { index: 'GSI1', pk: gsi.taskStatus(s) })),
  ]);

  const tasks = Object.fromEntries(TASK_STATUSES.map((s, i) => [s, taskLists[i]!.items.length])) as Record<TaskStatus, number>;
  const deliveredUnits = taskLists[TASK_STATUSES.indexOf('DELIVERED')]!.items.reduce((s, t) => s + (t.quantity as number), 0);
  const allRequests = [...open.items, ...partial.items, ...allocated.items, ...fulfilled.items];
  const allocatedUnits = allRequests.reduce((s, r) => s + (r.quantityAllocated as number), 0);

  // Volunteer activity derived from tasks that have an owner (GSI1 status partitions already loaded).
  const activity = new Map<string, VolunteerActivity>();
  for (const v of volunteerList.items) {
    const volunteerId = v.volunteerId as string;
    activity.set(volunteerId, { volunteerId, name: v.name as string, claimed: 0, inTransit: 0, delivered: 0 });
  }
  const bump = (status: TaskStatus, field: 'claimed' | 'inTransit' | 'delivered') => {
    for (const t of taskLists[TASK_STATUSES.indexOf(status)]!.items) {
      const a = activity.get(t.claimedBy as string);
      if (a) a[field] += 1;
    }
  };
  bump('CLAIMED', 'claimed');
  bump('IN_TRANSIT', 'inTransit');
  bump('DELIVERED', 'delivered');
  const volunteerActivity = [...activity.values()]
    .filter((a) => a.claimed + a.inTransit + a.delivered > 0)
    .sort((a, b) => b.delivered - a.delivered || b.inTransit + b.claimed - (a.inTransit + a.claimed));

  const shelterCache = new Map<string, Record<string, unknown> | undefined>();
  const active = [...open.items, ...partial.items].map(toRequest);
  const ranked = [];
  for (const r of active) {
    if (!shelterCache.has(r.shelterId)) shelterCache.set(r.shelterId, await getShelterItem(ctx, r.shelterId).catch(() => undefined));
    ranked.push({ ...r, urgency: urgencyFor(r, shelterCache.get(r.shelterId), now) });
  }
  ranked.sort((a, b) => (b.urgency?.score ?? -1) - (a.urgency?.score ?? -1) || a.createdAt.localeCompare(b.createdAt));

  return {
    generatedAt: now.toISOString(),
    truncated:
      inv.truncated || shelters.truncated || volunteerList.truncated || open.truncated || partial.truncated || allocated.truncated || fulfilled.truncated ||
      taskLists.some((l) => l.truncated),
    donatedUnits: inv.rows.reduce((s, r) => s + r.quantityTotal, 0),
    donationLots: inv.rows.reduce((s, r) => s + r.lots, 0),
    availableUnits: inv.rows.reduce((s, r) => s + r.quantityAvailable, 0),
    shelters: shelters.items.length,
    pendingRequests: active.length,
    allocatedUnits,
    deliveredUnits,
    tasks,
    activeDeliveries: tasks.OPEN + tasks.CLAIMED + tasks.IN_TRANSIT,
    completedDeliveries: tasks.DELIVERED,
    volunteers: {
      registered: volunteerList.items.length,
      withActiveToken: volunteerList.items.filter((v) => typeof v.tokenHash === 'string').length,
      activeNow: volunteerActivity.filter((a) => a.claimed + a.inTransit > 0).length,
    },
    volunteerActivity,
    inventory: inv.rows,
    topRequests: ranked.slice(0, 5),
    recentActivity: recent,
  };
}

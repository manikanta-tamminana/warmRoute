/**
 * Transport-independent router. Both the local HTTP server and the Lambda handlers call
 * `handle()`. Handlers never build DynamoDB expressions: they call domain functions.
 */
import { ulid } from 'ulid';
import { z } from 'zod';
import {
  AllocationRunSchema, CATEGORIES, CategorySchema, DonationCreateSchema, DonorCreateSchema, LIMITS,
  REQUEST_STATUSES, RequestCreateSchema, ShelterCreateSchema, ShelterUpdateSchema, TASK_STATUSES,
  TaskStatusUpdateSchema, VolunteerCreateSchema, type ApiErrorBody,
} from '@warmroute/shared';
import { authenticateVolunteer, checkCoordinator, requireCoordinator, type Headers } from './auth.js';
import type { Ctx } from './context.js';
import { listRuns, runAllocation } from './domain/allocation.js';
import { entityAudit, recentAudit } from './domain/audit.js';
import { buildDashboard } from './domain/dashboard.js';
import { createDonation, createDonor, inventorySummary, listDonors, listInventory } from './domain/inventory.js';
import { cancelRequest, createRequest, getRequest, listRequestAllocations, listRequests } from './domain/requests.js';
import { createShelter, getShelter, listShelters, updateShelter } from './domain/shelters.js';
import { advanceTask, claimTask, getTask, listTasks, releaseTask, unassignTask } from './domain/tasks.js';
import { createVolunteer, listVolunteers, replaceToken, revokeToken } from './domain/volunteers.js';
import { ApiError, badRequest, notFound, unavailable } from './errors.js';
import { assertUlid } from './keys.js';
import { isThrottle } from './util.js';

export interface HttpRequest {
  method: string;
  path: string;
  headers: Headers; // lower-cased names
  query: Record<string, string | undefined>;
  body: string | undefined;
}
export interface HttpResponse {
  status: number;
  body: unknown;
}

/** Route groups map to the five grouped Lambda functions (D3). */
export type Group = 'read' | 'intake' | 'allocation' | 'tasks' | 'admin';

interface Route {
  method: string;
  pattern: RegExp;
  group: Group;
  run: (ctx: Ctx, req: HttpRequest, m: string[], cid: string) => Promise<HttpResponse>;
}

const ok = (body: unknown, status = 200): HttpResponse => ({ status, body });

function parseBody<T extends z.ZodTypeAny>(schema: T, req: HttpRequest): z.infer<T> {
  if (req.body === undefined || req.body === '') throw badRequest('Request body is required');
  if (Buffer.byteLength(req.body) > LIMITS.bodyMaxBytes) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Body too large');
  const ct = req.headers['content-type'] ?? '';
  if (!ct.toLowerCase().startsWith('application/json')) throw badRequest('Content-Type must be application/json');
  let json: unknown;
  try {
    json = JSON.parse(req.body);
  } catch {
    throw badRequest('Body is not valid JSON');
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw badRequest('Validation failed', parsed.error.issues.map((i) => ({ field: i.path.join('.') || '(body)', issue: i.message })));
  }
  return parsed.data;
}

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(2000).optional(),
});
function parseQuery<T extends z.ZodTypeAny>(schema: T, req: HttpRequest): z.infer<T> {
  const parsed = schema.safeParse(req.query);
  if (!parsed.success) {
    throw badRequest('Invalid query', parsed.error.issues.map((i) => ({ field: i.path.join('.'), issue: i.message })));
  }
  return parsed.data;
}
const emptyBody = (req: HttpRequest) => {
  if (req.body !== undefined && req.body !== '') parseBody(z.object({}).strict(), req);
};

const routes: Route[] = [
  { method: 'GET', pattern: /^\/v1\/health$/, group: 'read', run: async () => ok({ status: 'ok' }) },

  // ----- donors / donations / inventory -----
  { method: 'POST', pattern: /^\/v1\/donors$/, group: 'intake', run: async (ctx, req, _m, cid) => {
      requireCoordinator(ctx, req.headers); // DEC-022 resolved: coordinator-only (engineering decision DEC-025)
      return ok(await createDonor(ctx, parseBody(DonorCreateSchema, req), cid), 201);
  } },
  { method: 'GET', pattern: /^\/v1\/donors$/, group: 'admin', run: async (ctx, req) => {
      requireCoordinator(ctx, req.headers);
      const q = parseQuery(listQuery, req);
      return ok(await listDonors(ctx, q.limit, q.cursor));
  } },
  { method: 'POST', pattern: /^\/v1\/donations$/, group: 'intake', run: async (ctx, req, _m, cid) => {
      requireCoordinator(ctx, req.headers);
      return ok(await createDonation(ctx, parseBody(DonationCreateSchema, req), cid), 201);
  } },
  { method: 'GET', pattern: /^\/v1\/inventory$/, group: 'read', run: async (ctx, req) => {
      const q = parseQuery(listQuery.extend({ category: CategorySchema.optional(), availableOnly: z.enum(['true', 'false']).default('false') }), req);
      return ok(await listInventory(ctx, { ...(q.category ? { category: q.category } : {}), availableOnly: q.availableOnly === 'true', limit: q.limit, ...(q.cursor ? { cursor: q.cursor } : {}) }));
  } },
  { method: 'GET', pattern: /^\/v1\/inventory\/summary$/, group: 'read', run: async (ctx) => ok(await inventorySummary(ctx)) },

  // ----- volunteers -----
  { method: 'POST', pattern: /^\/v1\/volunteers$/, group: 'intake', run: async (ctx, req, _m, cid) =>
      ok(await createVolunteer(ctx, parseBody(VolunteerCreateSchema, req), cid), 201) },
  { method: 'GET', pattern: /^\/v1\/volunteers$/, group: 'admin', run: async (ctx, req) => {
      requireCoordinator(ctx, req.headers);
      const q = parseQuery(listQuery, req);
      return ok(await listVolunteers(ctx, q.limit, q.cursor));
  } },
  { method: 'POST', pattern: /^\/v1\/volunteers\/([^/]+)\/token$/, group: 'intake', run: async (ctx, req, m, cid) => {
      requireCoordinator(ctx, req.headers);
      emptyBody(req);
      return ok(await replaceToken(ctx, assertUlid(m[1]!), cid));
  } },
  { method: 'DELETE', pattern: /^\/v1\/volunteers\/([^/]+)\/token$/, group: 'intake', run: async (ctx, req, m, cid) => {
      requireCoordinator(ctx, req.headers);
      await revokeToken(ctx, assertUlid(m[1]!), cid);
      return { status: 204, body: undefined };
  } },

  // ----- shelters & requests -----
  { method: 'POST', pattern: /^\/v1\/shelters$/, group: 'intake', run: async (ctx, req, _m, cid) => {
      requireCoordinator(ctx, req.headers);
      return ok(await createShelter(ctx, parseBody(ShelterCreateSchema, req), cid), 201);
  } },
  { method: 'GET', pattern: /^\/v1\/shelters$/, group: 'read', run: async (ctx, req) => {
      const q = parseQuery(listQuery, req);
      return ok(await listShelters(ctx, q.limit, checkCoordinator(ctx, req.headers), q.cursor));
  } },
  { method: 'GET', pattern: /^\/v1\/shelters\/([^/]+)$/, group: 'read', run: async (ctx, req, m) =>
      ok(await getShelter(ctx, assertUlid(m[1]!), checkCoordinator(ctx, req.headers))) },
  { method: 'PATCH', pattern: /^\/v1\/shelters\/([^/]+)$/, group: 'intake', run: async (ctx, req, m, cid) => {
      requireCoordinator(ctx, req.headers);
      return ok(await updateShelter(ctx, assertUlid(m[1]!), parseBody(ShelterUpdateSchema, req), cid));
  } },
  { method: 'POST', pattern: /^\/v1\/shelters\/([^/]+)\/requests$/, group: 'intake', run: async (ctx, req, m, cid) => {
      requireCoordinator(ctx, req.headers);
      return ok(await createRequest(ctx, assertUlid(m[1]!), parseBody(RequestCreateSchema, req), cid), 201);
  } },
  { method: 'GET', pattern: /^\/v1\/requests$/, group: 'read', run: async (ctx, req) => {
      checkCoordinator(ctx, req.headers); // any invalid coordinator key is rejected, even on public routes
      const q = parseQuery(listQuery.extend({ status: z.enum(REQUEST_STATUSES).optional(), shelterId: z.string().optional() }), req);
      if (q.status && q.shelterId) throw badRequest('Use one filter at a time', [{ field: 'status', issue: 'cannot combine with shelterId' }]);
      return ok(await listRequests(ctx, { ...(q.status ? { status: q.status } : {}), ...(q.shelterId ? { shelterId: assertUlid(q.shelterId, 'shelterId') } : {}), limit: q.limit, ...(q.cursor ? { cursor: q.cursor } : {}) }));
  } },
  { method: 'GET', pattern: /^\/v1\/requests\/([^/]+)$/, group: 'read', run: async (ctx, _req, m) => ok(await getRequest(ctx, assertUlid(m[1]!))) },
  { method: 'POST', pattern: /^\/v1\/requests\/([^/]+)\/cancel$/, group: 'intake', run: async (ctx, req, m, cid) => {
      requireCoordinator(ctx, req.headers);
      emptyBody(req);
      return ok(await cancelRequest(ctx, assertUlid(m[1]!), cid));
  } },
  { method: 'GET', pattern: /^\/v1\/requests\/([^/]+)\/allocations$/, group: 'read', run: async (ctx, req, m) => {
      const q = parseQuery(listQuery, req);
      return ok(await listRequestAllocations(ctx, assertUlid(m[1]!), q.limit, q.cursor));
  } },

  // ----- allocation -----
  { method: 'POST', pattern: /^\/v1\/allocations\/run$/, group: 'allocation', run: async (ctx, req, _m, cid) => {
      requireCoordinator(ctx, req.headers);
      const body = req.body ? parseBody(AllocationRunSchema, req) : {};
      return ok(await runAllocation(ctx, { dryRun: body.dryRun === true }, cid));
  } },
  { method: 'GET', pattern: /^\/v1\/allocations\/runs$/, group: 'admin', run: async (ctx, req) => {
      requireCoordinator(ctx, req.headers);
      const q = parseQuery(listQuery, req);
      return ok(await listRuns(ctx, q.limit, q.cursor));
  } },

  // ----- tasks -----
  { method: 'GET', pattern: /^\/v1\/tasks$/, group: 'read', run: async (ctx, req) => {
      const q = parseQuery(listQuery.extend({ status: z.enum(TASK_STATUSES).optional(), volunteerId: z.string().optional() }), req);
      if (q.status && q.volunteerId) throw badRequest('Use one filter at a time', [{ field: 'status', issue: 'cannot combine with volunteerId' }]);
      return ok(await listTasks(ctx, { ...(q.status ? { status: q.status } : {}), ...(q.volunteerId ? { volunteerId: assertUlid(q.volunteerId, 'volunteerId') } : {}), limit: q.limit, ...(q.cursor ? { cursor: q.cursor } : {}) }));
  } },
  { method: 'GET', pattern: /^\/v1\/tasks\/([^/]+)$/, group: 'read', run: async (ctx, _req, m) => ok(await getTask(ctx, assertUlid(m[1]!))) },
  { method: 'POST', pattern: /^\/v1\/tasks\/([^/]+)\/claim$/, group: 'tasks', run: async (ctx, req, m, cid) => {
      const id = assertUlid(m[1]!);
      const caller = await authenticateVolunteer(ctx, req.headers);
      emptyBody(req);
      return ok(await claimTask(ctx, id, caller, cid));
  } },
  { method: 'POST', pattern: /^\/v1\/tasks\/([^/]+)\/release$/, group: 'tasks', run: async (ctx, req, m, cid) => {
      const id = assertUlid(m[1]!);
      const caller = await authenticateVolunteer(ctx, req.headers);
      emptyBody(req);
      return ok(await releaseTask(ctx, id, caller, cid));
  } },
  { method: 'POST', pattern: /^\/v1\/tasks\/([^/]+)\/status$/, group: 'tasks', run: async (ctx, req, m, cid) => {
      const id = assertUlid(m[1]!);
      const caller = await authenticateVolunteer(ctx, req.headers);
      const body = parseBody(TaskStatusUpdateSchema, req);
      return ok(await advanceTask(ctx, id, body.status, caller, cid));
  } },

  { method: 'POST', pattern: /^\/v1\/tasks\/([^/]+)\/unassign$/, group: 'intake', run: async (ctx, req, m, cid) => {
      requireCoordinator(ctx, req.headers);
      emptyBody(req);
      return ok(await unassignTask(ctx, assertUlid(m[1]!), cid));
  } },

  // ----- audit & dashboard -----
  { method: 'GET', pattern: /^\/v1\/audit$/, group: 'admin', run: async (ctx, req) => {
      requireCoordinator(ctx, req.headers);
      const q = parseQuery(listQuery.extend({ entityType: z.string().regex(/^[A-Z]{2,20}$/).optional(), entityId: z.string().optional() }), req);
      if (q.entityId) {
        if (!q.entityType) throw badRequest('entityType is required with entityId', [{ field: 'entityType', issue: 'required' }]);
        return ok(await entityAudit(ctx, q.entityType, assertUlid(q.entityId, 'entityId'), q.limit, q.cursor));
      }
      return ok({ items: await recentAudit(ctx, q.limit, q.entityType ? [q.entityType] : undefined), nextCursor: null });
  } },
  { method: 'GET', pattern: /^\/v1\/dashboard$/, group: 'admin', run: async (ctx, req) => {
      requireCoordinator(ctx, req.headers);
      return ok(await buildDashboard(ctx));
  } },
];

export const CATEGORY_LIST = CATEGORIES;

/** Route group that serves a method+path, or undefined if no route exists (used by template-drift tests). */
export function resolveGroup(method: string, path: string): Group | undefined {
  return routes.find((r) => r.method === method && r.pattern.test(path))?.group;
}
/** Route metadata for tests (e.g. drift between the router and infra/template.yaml). */
export const routeList = routes.map((r) => ({ method: r.method, source: r.pattern.source, group: r.group }));

function errorResponse(requestId: string, status: number, code: string, message: string, details?: { field: string; issue: string }[]): HttpResponse {
  const body: ApiErrorBody = { error: { code, message, ...(details ? { details } : {}), requestId } };
  return { status, body };
}

/** Handle one request. `groups` restricts which routes this Lambda function serves. */
export async function handle(ctx: Ctx, req: HttpRequest, groups?: Group[]): Promise<HttpResponse> {
  const requestId = ulid();
  const started = Date.now();
  let res: HttpResponse;
  let errorCode: string | undefined;
  try {
    const path = req.path.length > 1 ? req.path.replace(/\/+$/, '') : req.path;
    const pathMatches = routes.filter((r) => r.pattern.test(path));
    if (pathMatches.length === 0) throw notFound('Route');
    const route = pathMatches.find((r) => r.method === req.method);
    if (!route) throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
    if (groups && !groups.includes(route.group)) throw notFound('Route');
    res = await route.run(ctx, { ...req, path }, route.pattern.exec(path) ?? [], requestId);
  } catch (err) {
    if (err instanceof ApiError) {
      errorCode = err.code;
      res = errorResponse(requestId, err.status, err.code, err.message, err.details);
    } else if (isThrottle(err)) {
      const e = unavailable();
      errorCode = e.code;
      res = errorResponse(requestId, e.status, e.code, e.message);
    } else {
      errorCode = 'INTERNAL';
      // Generic message to the client; details only in the (secret-free) server log.
      ctx.log.error('unhandled error', { requestId, name: err instanceof Error ? err.name : 'unknown', message: err instanceof Error ? err.message : String(err) });
      res = errorResponse(requestId, 500, 'INTERNAL', 'Internal error');
    }
  }
  // One structured line per request: no headers, bodies or keys.
  ctx.log.info('request', { requestId, method: req.method, path: req.path, status: res.status, durationMs: Date.now() - started, ...(errorCode ? { errorCode } : {}) });
  return res;
}

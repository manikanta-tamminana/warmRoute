/**
 * Integration-test environment. SAFEGUARD: refuses to run unless DYNAMODB_ENDPOINT is a local
 * DynamoDB Local endpoint; every test file gets its own uniquely named table.
 */
import { DeleteTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { ScanCommand } from '@aws-sdk/lib-dynamodb';
import { randomBytes } from 'node:crypto';
import { loadConfig, type Config } from '@warmroute/backend/config';
import { silentLogger, type Ctx } from '@warmroute/backend/context';
import { createDocClient } from '@warmroute/backend/db';
import { handle, type HttpResponse } from '@warmroute/backend/router';
import { ensureTable } from '@warmroute/backend/table';

export const COORDINATOR_KEY = 'test-coordinator-key-' + randomBytes(8).toString('hex');
const ENDPOINT = process.env.DYNAMODB_ENDPOINT ?? 'http://localhost:8000';

export interface CallOpts {
  headers?: Record<string, string>;
  body?: unknown;
  rawBody?: string;
  query?: Record<string, string>;
  coordinator?: boolean | string;
}

export interface Env {
  ctx: Ctx;
  config: Config;
  clock: { now: Date | null };
  call: (method: string, path: string, opts?: CallOpts) => Promise<HttpResponse & { body: any }>;
  coord: (method: string, path: string, body?: unknown, query?: Record<string, string>) => Promise<HttpResponse & { body: any }>;
  volunteer: (id: string, token: string) => (method: string, path: string, body?: unknown) => Promise<HttpResponse & { body: any }>;
  scanAll: () => Promise<Record<string, any>[]>;
  teardown: () => Promise<void>;
}

export async function makeEnv(): Promise<Env> {
  const tableName = `WarmRouteTest-${randomBytes(6).toString('hex')}`;
  const config = loadConfig({ TABLE_NAME: tableName, DYNAMODB_ENDPOINT: ENDPOINT, COORDINATOR_KEY, AWS_REGION: 'us-east-1' } as NodeJS.ProcessEnv);
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)/.test(config.dynamoEndpoint ?? '')) throw new Error('Tests refuse to run against a non-local endpoint');
  await ensureTable(config);
  const clock: { now: Date | null } = { now: null };
  const ctx: Ctx = { doc: createDocClient(config), config, now: () => clock.now ?? new Date(), log: silentLogger };

  const call: Env['call'] = async (method, path, opts = {}) => {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.coordinator) headers['x-coordinator-key'] = typeof opts.coordinator === 'string' ? opts.coordinator : COORDINATOR_KEY;
    const hasBody = opts.body !== undefined || opts.rawBody !== undefined;
    if (hasBody && !headers['content-type']) headers['content-type'] = 'application/json';
    const res = await handle(ctx, { method, path, headers, query: opts.query ?? {}, body: opts.rawBody ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined) });
    // Round-trip through JSON exactly like the wire would.
    return { status: res.status, body: res.body === undefined ? undefined : JSON.parse(JSON.stringify(res.body)) };
  };
  return {
    ctx, config, clock, call,
    coord: (method, path, body, query) => call(method, path, { coordinator: true, ...(body !== undefined ? { body } : {}), ...(query ? { query } : {}) }),
    volunteer: (id, token) => (method, path, body) => call(method, path, { headers: { 'x-volunteer-id': id, 'x-volunteer-token': token }, ...(body !== undefined ? { body } : {}) }),
    scanAll: async () => {
      const out: Record<string, any>[] = [];
      let start: Record<string, any> | undefined;
      do {
        const r = await ctx.doc.send(new ScanCommand({ TableName: tableName, ExclusiveStartKey: start }));
        out.push(...(r.Items ?? []));
        start = r.LastEvaluatedKey;
      } while (start);
      return out;
    },
    teardown: async () => {
      await new DynamoDBClient({ region: 'us-east-1', endpoint: ENDPOINT, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } })
        .send(new DeleteTableCommand({ TableName: tableName })).catch(() => undefined);
    },
  };
}

// ---------- seed helpers (test fixtures, created through the public API) ----------
export async function mkDonor(env: Env, name = 'Test Donor') {
  const r = await env.coord('POST', '/v1/donors', { name, contact: 'donor@example.test' });
  if (r.status !== 201) throw new Error('donor: ' + JSON.stringify(r.body));
  return r.body.donorId as string;
}
export async function donate(env: Env, items: { category: string; unit?: string; quantity: number }[], donorId?: string) {
  const d = donorId ?? (await mkDonor(env));
  const r = await env.coord('POST', '/v1/donations', { donorId: d, items: items.map((i) => ({ unit: 'units', ...i })) });
  if (r.status !== 201) throw new Error('donation: ' + JSON.stringify(r.body));
  return r.body as { donation: { donationId: string }; lots: { lotId: string }[] };
}
export async function mkShelter(env: Env, over: Record<string, unknown> = {}) {
  const r = await env.coord('POST', '/v1/shelters', { name: 'Test Shelter', address: '1 Test St', capacity: 100, occupants: 50, contact: 'shelter@example.test', ...over });
  if (r.status !== 201) throw new Error('shelter: ' + JSON.stringify(r.body));
  return r.body.shelterId as string;
}
export async function mkRequest(env: Env, shelterId: string, over: Record<string, unknown> = {}) {
  const r = await env.coord('POST', `/v1/shelters/${shelterId}/requests`, { category: 'FOOD', quantity: 10, severity: 'MEDIUM', ...over });
  if (r.status !== 201) throw new Error('request: ' + JSON.stringify(r.body));
  return r.body.requestId as string;
}
export async function mkVolunteer(env: Env, name = 'Vol') {
  const r = await env.call('POST', '/v1/volunteers', { body: { name, contact: 'vol@example.test' } });
  if (r.status !== 201) throw new Error('volunteer: ' + JSON.stringify(r.body));
  return { id: r.body.volunteerId as string, token: r.body.token as string };
}

/** Invariants I1-I5 from docs/data-model.md §4, asserted against the raw table. */
export async function checkInvariants(env: Env): Promise<string[]> {
  const items = await env.scanAll();
  const bad: string[] = [];
  const by = (e: string) => items.filter((i) => i.entity === e);
  const allocs = by('Allocation');
  for (const lot of by('InventoryLot')) {
    if (lot.quantityAvailable < 0 || lot.quantityAvailable > lot.quantityTotal) bad.push(`I1 lot ${lot.lotId}`);
    const used = allocs.filter((a) => a.lotId === lot.lotId).reduce((s, a) => s + a.quantity, 0);
    if (used !== lot.quantityTotal - lot.quantityAvailable) bad.push(`I2 lot ${lot.lotId}: allocated ${used} vs ${lot.quantityTotal - lot.quantityAvailable}`);
  }
  const tasks = by('DeliveryTask');
  for (const req of by('SupplyRequest')) {
    const sum = allocs.filter((a) => a.requestId === req.requestId).reduce((s, a) => s + a.quantity, 0);
    if (req.quantityAllocated !== sum || sum > req.quantityRequested) bad.push(`I3 request ${req.requestId}`);
    const delivered = tasks.filter((t) => t.requestId === req.requestId && t.status === 'DELIVERED').reduce((s, t) => s + t.quantity, 0);
    if (req.quantityDelivered !== delivered) bad.push(`I5 request ${req.requestId}`);
  }
  for (const t of tasks) {
    const claimedStates = ['CLAIMED', 'IN_TRANSIT', 'DELIVERED'];
    if (claimedStates.includes(t.status) !== (t.claimedBy !== null)) bad.push(`I4 task ${t.taskId}`);
  }
  return bad;
}

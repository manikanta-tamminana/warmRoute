import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { COORDINATOR_KEY, makeEnv, type Env } from '../helpers/env.js';

let env: Env;
beforeAll(async () => {
  env = await makeEnv();
  process.env.TABLE_NAME = env.config.tableName;
  process.env.DYNAMODB_ENDPOINT = env.config.dynamoEndpoint; // same endpoint makeEnv resolved (DYNAMODB_ENDPOINT, default :8000)
  process.env.COORDINATOR_KEY = COORDINATOR_KEY;
  process.env.AWS_REGION = 'us-east-1';
  process.env.AWS_EC2_METADATA_DISABLED = 'true';
});
afterAll(async () => { await env.teardown(); });

const ev = (method: string, path: string, o: { headers?: Record<string, string>; body?: string; base64?: boolean; qs?: Record<string, string> } = {}): APIGatewayProxyEventV2 => ({
  version: '2.0', routeKey: `${method} ${path}`, rawPath: path, rawQueryString: '', headers: o.headers ?? {},
  queryStringParameters: o.qs, requestContext: { http: { method, path } } as never, isBase64Encoded: !!o.base64, body: o.body,
});

describe('Lambda adapters (the real handler modules, payload format 2.0)', () => {
  it('serves its own route group and 404s routes owned by another function', async () => {
    const { handler: read } = await import('@warmroute/backend/handlers/read');
    const { handler: intake } = await import('@warmroute/backend/handlers/intake');
    const { handler: admin } = await import('@warmroute/backend/handlers/admin');
    const { handler: tasks } = await import('@warmroute/backend/handlers/tasks');
    const { handler: allocation } = await import('@warmroute/backend/handlers/allocation');
    const h = { 'X-Coordinator-Key': COORDINATOR_KEY, 'Content-Type': 'application/json' }; // mixed-case header names

    const health = await read(ev('GET', '/v1/health'));
    expect(health).toMatchObject({ statusCode: 200, headers: { 'content-type': 'application/json' } });
    expect((await read(ev('POST', '/v1/donors', { headers: h, body: '{}' }))).statusCode).toBe(404);   // intake route on read fn
    expect((await tasks(ev('GET', '/v1/dashboard', { headers: h }))).statusCode).toBe(404);
    expect((await allocation(ev('GET', '/v1/health'))).statusCode).toBe(404);

    const donor = await intake(ev('POST', '/v1/donors', { headers: h, body: JSON.stringify({ name: 'Lambda Donor', contact: 'l@example.test' }) }));
    expect(donor.statusCode).toBe(201);
    const b64 = await intake(ev('POST', '/v1/donors', { headers: h, body: Buffer.from(JSON.stringify({ name: 'B64', contact: 'c' })).toString('base64'), base64: true }));
    expect(b64.statusCode).toBe(201);
    expect((await admin(ev('GET', '/v1/dashboard', { headers: h }))).statusCode).toBe(200);
    expect((await admin(ev('GET', '/v1/dashboard'))).statusCode).toBe(401);
    expect((await admin(ev('GET', '/v1/donors', { headers: h, qs: { limit: '1' } }))).statusCode).toBe(200);
    const run = await allocation(ev('POST', '/v1/allocations/run', { headers: h, body: '{"dryRun":true}' }));
    expect(JSON.parse(run.body as string).dryRun).toBe(true);
    const noBody = await intake(ev('DELETE', '/v1/volunteers/01HZX0000000000000000000AA/token', { headers: h }));
    expect(noBody.statusCode).toBe(404);
    expect(JSON.parse(noBody.body as string).error.code).toBe('NOT_FOUND');
  });

  it('204 responses carry no body', async () => {
    const { handler: intake } = await import('@warmroute/backend/handlers/intake');
    const h = { 'x-coordinator-key': COORDINATOR_KEY, 'content-type': 'application/json' };
    const v = JSON.parse(((await intake(ev('POST', '/v1/volunteers', { headers: { 'content-type': 'application/json' }, body: '{"name":"L","contact":"c"}' }))) as { body: string }).body);
    const res = await intake(ev('DELETE', `/v1/volunteers/${v.volunteerId}/token`, { headers: h }));
    expect(res.statusCode).toBe(204);
    expect((res as { body?: string }).body).toBeUndefined();
  });

  it('fails closed when the secret cannot be resolved (no env key; SSM unreachable)', async () => {
    vi.resetModules();
    const saved = { k: process.env.COORDINATOR_KEY };
    process.env.COORDINATOR_KEY = '';
    process.env.COORDINATOR_KEY_PARAM = '/warmroute/test/does-not-exist';
    process.env.AWS_ACCESS_KEY_ID = 'x'; process.env.AWS_SECRET_ACCESS_KEY = 'x';
    process.env.AWS_ENDPOINT_URL_SSM = 'http://127.0.0.1:9'; // refuses connections; never reaches AWS
    try {
      const { handler } = await import('@warmroute/backend/handlers/admin');
      const res = await handler(ev('GET', '/v1/dashboard', { headers: { 'x-coordinator-key': COORDINATOR_KEY } }));
      expect(res.statusCode).toBe(401);
    } finally {
      process.env.COORDINATOR_KEY = saved.k; delete process.env.COORDINATOR_KEY_PARAM; delete process.env.AWS_ENDPOINT_URL_SSM;
      delete process.env.AWS_ACCESS_KEY_ID; delete process.env.AWS_SECRET_ACCESS_KEY;
    }
  }, 40_000);
});

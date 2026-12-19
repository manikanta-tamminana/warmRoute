import { describe, expect, it } from 'vitest';
import { COORD_KEY } from './helpers.js';

/** Raw HTTP checks against the real local server process (not in-process handlers). */
const API = process.env.E2E_API_URL ?? 'http://localhost:3000';
const post = (path: string, body: string, headers: Record<string, string> = {}) =>
  fetch(API + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-coordinator-key': COORD_KEY, ...headers }, body });

describe('HTTP server behaviour', () => {
  it('answers 413 for bodies over 64 KB (also when far larger), 400 for malformed JSON, with the standard envelope', async () => {
    for (const n of [66_000, 70_000, 500_000, 3_000_000]) {
      const r = await post('/v1/donors', JSON.stringify({ name: 'x'.repeat(n), contact: 'c' }));
      expect([n, r.status]).toEqual([n, 413]);
      expect((await r.json()).error.code).toBe('PAYLOAD_TOO_LARGE');
    }
    const bad = await post('/v1/donors', '{oops');
    expect(bad.status).toBe(400);
    expect(bad.headers.get('content-type')).toContain('application/json');
  });

  it('rejects a 21,000-element collection quickly (zod DoS advisory mitigation: body cap + 20-item limit)', async () => {
    const body = '{"donorId":"01HZX0000000000000000000AA","items":[' + Array(21_000).fill('{}').join(',') + ']}';
    const t = Date.now();
    const r = await post('/v1/donations', body);
    expect(r.status).toBe(400);
    expect(Date.now() - t).toBeLessThan(1500);
  });

  it('CORS: only the configured origin is ever returned (never reflected, never *); preflight allows only the documented headers', async () => {
    for (const origin of ['https://evil.example', 'null', 'http://localhost:5173.evil.example']) {
      const pre = await fetch(API + '/v1/dashboard', { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'GET' } });
      expect(pre.status).toBe(204);
      expect(pre.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
      expect(pre.headers.get('access-control-allow-origin')).not.toBe('*');
      expect(pre.headers.get('access-control-allow-headers')).toBe('Content-Type, X-Coordinator-Key, X-Volunteer-Id, X-Volunteer-Token');
      const get = await fetch(API + '/v1/health', { headers: { origin } });
      expect(get.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    }
  });

  it('responses never carry secrets or framework fingerprints in headers; errors are JSON', async () => {
    const r = await fetch(API + '/v1/dashboard', { headers: { 'x-coordinator-key': COORD_KEY } });
    const headers = JSON.stringify([...r.headers.entries()]);
    expect(headers).not.toContain(COORD_KEY);
    expect(r.headers.get('x-powered-by')).toBeNull();
    const nf = await fetch(API + '/v1/does-not-exist');
    expect(nf.status).toBe(404);
    expect((await nf.json()).error.requestId).toMatch(/^[0-9A-Z]{26}$/);
  });

  it('unauthenticated requests cannot read coordinator data and 401 bodies reveal nothing', async () => {
    const r = await fetch(API + '/v1/volunteers');
    expect(r.status).toBe(401);
    const t = await r.text();
    expect(t).not.toMatch(/tokenHash|volunteerId|WarmRoute|stack/i);
  });
});

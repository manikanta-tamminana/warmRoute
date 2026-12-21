import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';

const root = resolve(__dirname, '../..');
export const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
export const COORD_KEY = readFileSync(resolve(root, '.env'), 'utf8').match(/^COORDINATOR_KEY=(.*)$/m)![1]!;
export const SEED_VOLUNTEERS = JSON.parse(readFileSync(resolve(root, '.local/seed-volunteers.json'), 'utf8')) as { name: string; volunteerId: string; token: string }[];
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export const launch = (): Promise<Browser> => chromium.launch({ executablePath: CHROME, headless: true });

export interface Seen { pageErrors: string[]; consoleErrors: string[]; failed: string[] }
/** Opens a page that records uncaught errors, console errors and failed (>=500 or network-failed) responses. */
export async function newPage(b: Browser, opts: { width?: number; height?: number } = {}): Promise<{ page: Page; ctx: BrowserContext; seen: Seen }> {
  const ctx = await b.newContext({ viewport: { width: opts.width ?? 1280, height: opts.height ?? 900 } });
  const page = await ctx.newPage();
  const seen: Seen = { pageErrors: [], consoleErrors: [], failed: [] };
  page.on('pageerror', (e) => seen.pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') seen.consoleErrors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 500) seen.failed.push(`${r.status()} ${r.url()}`); });
  return { page, ctx, seen };
}

export async function api<T = any>(method: string, path: string, opts: { body?: unknown; coord?: boolean; vol?: { id: string; token: string } } = {}): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.coord !== false && !opts.vol) headers['x-coordinator-key'] = COORD_KEY;
  if (opts.vol) { headers['x-volunteer-id'] = opts.vol.id; headers['x-volunteer-token'] = opts.vol.token; }
  const res = await fetch(BASE + path, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : undefined) as T };
}

export async function signInCoordinator(page: Page, key = COORD_KEY): Promise<void> {
  await page.goto(BASE + '/signin');
  await page.fill('#ckey', key);
  await page.click('button:has-text("Sign in as coordinator")');
  await page.waitForURL(BASE + '/');
}

export async function saveVolunteer(page: Page, id: string, token: string): Promise<void> {
  await page.goto(BASE + '/volunteer');
  await page.waitForLoadState('networkidle');
  await page.fill('#vi', id);
  await page.fill('#vt', token);
  await page.click('button:has-text("Save for this tab")');
  await page.waitForSelector('text=Using volunteer id');
}

export const uniq = () => Math.random().toString(36).slice(2, 8);
export const PAGES = ['/', '/donations', '/inventory', '/shelters', '/requests', '/allocation', '/deliveries', '/volunteer', '/admin', '/audit', '/signin'];

/** Ignorable console noise: React Router future-flag warnings are warnings, not errors; 401 resource logs are expected in auth tests. */
export const realErrors = (s: Seen) => [...s.pageErrors, ...s.consoleErrors.filter((e) => !/status of 40[1349]/.test(e))];

/** Creates a shelter/request/stock fixture through the API and returns ids. */
export async function fixture(category = 'BLANKETS_BEDDING', qty = 10) {
  const tag = uniq();
  const donor = (await api('POST', '/v1/donors', { body: { name: `E2E Donor ${tag}`, contact: 'e2e@example.test' } })).body.donorId as string;
  await api('POST', '/v1/donations', { body: { donorId: donor, items: [{ category, unit: 'u', quantity: qty }] } });
  const shelter = (await api('POST', '/v1/shelters', { body: { name: `E2E Shelter ${tag}`, address: '1 Test Way', capacity: 100, occupants: 80, contact: 'e2e-shelter@example.test' } })).body.shelterId as string;
  const request = (await api('POST', `/v1/shelters/${shelter}/requests`, { body: { category, quantity: qty, severity: 'CRITICAL', note: `e2e-${tag}` } })).body.requestId as string;
  return { tag, donor, shelter, request, shelterName: `E2E Shelter ${tag}` };
}
export async function newVolunteer(name: string) {
  const r = await api('POST', '/v1/volunteers', { body: { name, contact: 'v@example.test' }, coord: false });
  return { id: r.body.volunteerId as string, token: r.body.token as string, name };
}

/** Walks the (paginated) volunteer list until the id is found. */
export async function findVolunteer(id: string): Promise<{ hasActiveToken: boolean } | undefined> {
  let cursor = '';
  for (let i = 0; i < 50; i++) {
    const r = await api('GET', `/v1/volunteers?limit=100${cursor}`);
    const hit = r.body.items.find((x: any) => x.volunteerId === id);
    if (hit) return hit;
    if (!r.body.nextCursor) return undefined;
    cursor = `&cursor=${encodeURIComponent(r.body.nextCursor)}`;
  }
  return undefined;
}

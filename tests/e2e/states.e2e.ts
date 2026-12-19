import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, BASE, launch, newPage, signInCoordinator, uniq } from './helpers.js';

let b: Browser;
beforeAll(async () => { b = await launch(); });
afterAll(async () => { await b.close(); });

describe('form validation messages', () => {
  it('donation: zero quantity is blocked by native validation; a missing unit gets a readable message; nothing is created', async () => {
    const { page, ctx } = await newPage(b); await signInCoordinator(page);
    const before = (await api('GET', '/v1/inventory/summary')).body.rows.reduce((n: number, r: any) => n + r.quantityTotal, 0);
    await page.goto(BASE + '/inventory'); await page.waitForLoadState('networkidle');
    const donors = await page.locator('#donor option').allInnerTexts();
    await page.selectOption('#donor', { index: donors.findIndex((o) => !/Select|New donor/.test(o)) });
    await page.fill('#qty0', '0'); await page.click('button:has-text("Register donation")');
    expect(await page.locator('#qty0').evaluate((e) => (e as HTMLInputElement).validity.rangeUnderflow)).toBe(true);
    await page.fill('#qty0', '5'); await page.click('button:has-text("Register donation")');
    await page.waitForSelector('[role=alert]');
    expect(await page.locator('[role=alert]').first().innerText()).toMatch(/unit|required|least 1/i);
    expect((await api('GET', '/v1/inventory/summary')).body.rows.reduce((n: number, r: any) => n + r.quantityTotal, 0)).toBe(before);
    await ctx.close();
  });
  it('shelter: occupants above capacity is rejected and nothing is created', async () => {
    const { page, ctx } = await newPage(b); await signInCoordinator(page);
    const before = (await api('GET', '/v1/shelters?limit=100')).body.items.length;
    await page.goto(BASE + '/shelters'); await page.waitForLoadState('networkidle');
    await page.fill('#sn', 'Bad Shelter'); await page.fill('#sa', 'x'); await page.fill('#sc', '5'); await page.fill('#so', '9'); await page.fill('#sk', 'c');
    await page.click('button:has-text("Register shelter")'); await page.waitForTimeout(800);
    expect(await page.locator('main').innerText()).toMatch(/cannot exceed capacity/i);
    expect((await api('GET', '/v1/shelters?limit=100')).body.items.length).toBe(before);
    await ctx.close();
  });
  it('request: submit is disabled without a shelter; quantity 0 is rejected', async () => {
    const { page, ctx } = await newPage(b); await signInCoordinator(page);
    await page.goto(BASE + '/requests'); await page.waitForLoadState('networkidle');
    expect(await page.locator('button:has-text("Create request")').isDisabled()).toBe(true);
    const opts = await page.locator('#rs option').allInnerTexts();
    await page.selectOption('#rs', { index: opts.findIndex((o) => !/Select/.test(o)) }); await page.fill('#rq', '0');
    await page.click('button:has-text("Create request")');
    expect(await page.locator('#rq').evaluate((e) => (e as HTMLInputElement).validity.rangeUnderflow)).toBe(true);
    await ctx.close();
  });
  it('shelter edit: occupants above capacity surfaces the server/validation error', async () => {
    const tag = uniq();
    const id = (await api('POST', '/v1/shelters', { body: { name: `Edit ${tag}`, address: 'a', capacity: 10, occupants: 2, contact: 'c@example.test' } })).body.shelterId;
    const { page, ctx } = await newPage(b); await signInCoordinator(page);
    await page.goto(BASE + '/shelters'); await page.waitForLoadState('networkidle');
    await page.locator('li, article, section', { hasText: `Edit ${tag}` }).locator('button:has-text("Edit")').first().click();
    await page.fill('#eo', '11'); await page.click('button:has-text("Save changes")'); await page.waitForTimeout(800);
    expect(await page.locator('main').innerText()).toMatch(/cannot exceed capacity/i);
    expect((await api('GET', `/v1/shelters/${id}`)).body.occupants).toBe(2);
    await page.fill('#eo', '7'); await page.click('button:has-text("Save changes")');
    await expect.poll(async () => (await api('GET', `/v1/shelters/${id}`)).body.occupants).toBe(7);
    await ctx.close();
  });
});

describe('XSS: user-supplied text is rendered as text', () => {
  it('markup in names/notes never executes on any page', async () => {
    const tag = uniq();
    const evil = `<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>`;
    const shelter = (await api('POST', '/v1/shelters', { body: { name: `${evil} ${tag}`, address: evil, capacity: 10, occupants: 1, contact: evil } })).body.shelterId;
    await api('POST', `/v1/shelters/${shelter}/requests`, { body: { category: 'FOOD', quantity: 1, severity: 'LOW', note: evil } });
    const donor = (await api('POST', '/v1/donors', { body: { name: evil + tag, contact: evil } })).body.donorId;
    await api('POST', '/v1/donations', { body: { donorId: donor, items: [{ category: 'FOOD', unit: evil.slice(0, 30), quantity: 1 }] } });
    await api('POST', '/v1/volunteers', { body: { name: evil + tag, contact: evil }, coord: false });
    const { page, ctx } = await newPage(b); await signInCoordinator(page);
    let dialogs = 0; page.on('dialog', (d) => { dialogs++; d.dismiss(); });
    for (const path of ['/', '/inventory', '/shelters', '/requests', '/allocation', '/deliveries', '/volunteer', '/admin']) { await page.goto(BASE + path); await page.waitForLoadState('networkidle'); await page.waitForTimeout(200); }
    await page.goto(BASE + '/shelters'); await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();
    expect(dialogs).toBe(0);
    expect(await page.locator('main').innerText()).toContain('<img src=x');
    expect(await page.locator('main img[src="x"]').count()).toBe(0);
    await ctx.close();
  });
});

describe('loading, empty and error states (network responses controlled by the test)', () => {
  it('shows a loading indicator while data is pending', async () => {
    const { page, ctx } = await newPage(b);
    await page.route('**/v1/shelters**', async (r) => { await new Promise((x) => setTimeout(x, 1500)); await r.continue(); });
    await page.goto(BASE + '/shelters');
    await page.waitForTimeout(400);
    expect(await page.locator('[aria-busy=true], .animate-pulse, [role=status]').count()).toBeGreaterThan(0);
    await page.waitForLoadState('networkidle');
    await ctx.close();
  });
  it('renders empty states (not blanks) when lists are empty', async () => {
    const { page, ctx } = await newPage(b);
    await page.route('**/v1/**', (r) => {
      const u = new URL(r.request().url());
      if (r.request().method() !== 'GET') return r.continue();
      if (u.pathname === '/v1/inventory/summary') return r.fulfill({ json: { rows: [], truncated: false } });
      return r.fulfill({ json: { items: [], nextCursor: null } });
    });
    for (const [path, re] of [['/shelters', /no shelters|none|register/i], ['/requests', /no (supply )?requests|none|nothing/i], ['/deliveries', /no deliveries/i], ['/volunteer', /no open deliveries/i]] as const) {
      await page.goto(BASE + path); await page.waitForLoadState('networkidle');
      expect([path, re.test(await page.locator('main').innerText())]).toEqual([path, true]);
    }
    await ctx.close();
  });
  it('shows an error state with a retry that recovers when the API fails then returns', async () => {
    const { page, ctx } = await newPage(b);
    let fail = true;
    await page.route('**/v1/tasks**', (r) => (fail ? r.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'Internal error', requestId: 'x' } } }) : r.continue()));
    await page.goto(BASE + '/deliveries'); await page.waitForLoadState('networkidle');
    expect(await page.locator('main').innerText()).toMatch(/Internal error|went wrong|failed|retry/i);
    fail = false;
    await page.click('button:has-text("Retry")');
    await expect.poll(async () => page.locator('main').innerText(), { timeout: 10_000 }).not.toMatch(/Internal error/);
    await ctx.close();
  });
  it('shows a clear message when the API is unreachable', async () => {
    const { page, ctx } = await newPage(b);
    await page.route('**/v1/**', (r) => r.abort('connectionrefused'));
    await page.goto(BASE + '/deliveries'); await page.waitForLoadState('networkidle');
    expect(await page.locator('main').innerText()).toMatch(/Cannot reach the WarmRoute API/i);
    await ctx.close();
  });
});

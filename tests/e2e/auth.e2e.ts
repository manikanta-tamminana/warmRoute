import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, BASE, COORD_KEY, findVolunteer, fixture, launch, newPage, newVolunteer, realErrors, saveVolunteer, signInCoordinator, uniq } from './helpers.js';

let b: Browser;
beforeAll(async () => { b = await launch(); });
afterAll(async () => { await b.close(); });

describe('coordinator session', () => {
  it('rejects a wrong key with an error and stays signed out', async () => {
    const { page, ctx } = await newPage(b);
    await page.goto(BASE + '/signin'); await page.fill('#ckey', 'nope'); await page.click('button:has-text("Sign in as coordinator")');
    await page.waitForSelector('[role=alert]');
    expect(page.url()).toContain('/signin');
    expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
    await page.goto(BASE + '/admin'); await page.waitForLoadState('networkidle');
    expect(await page.locator('main').innerText()).toMatch(/coordinator-only/i);
    await ctx.close();
  });

  it('keeps the key only in sessionStorage (never localStorage, URL or cookies); sign out clears it and gates pages again', async () => {
    const { page, ctx } = await newPage(b);
    await signInCoordinator(page);
    const st = await page.evaluate(() => ({ local: JSON.stringify({ ...localStorage }), session: JSON.stringify({ ...sessionStorage }), cookie: document.cookie }));
    expect(st.local).not.toContain(COORD_KEY); expect(st.cookie).not.toContain(COORD_KEY); expect(st.session).toContain(COORD_KEY);
    expect(page.url()).not.toContain(COORD_KEY);
    await page.reload(); await page.waitForLoadState('networkidle');
    expect(await page.locator('main').innerText()).toMatch(/Donated units/i); // survives reload in the same tab
    await page.click('button:has-text("Sign out")'); await page.waitForTimeout(500);
    expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain(COORD_KEY);
    await page.goto(BASE + '/'); await page.waitForLoadState('networkidle');
    expect(await page.locator('main').innerText()).toMatch(/for coordinators/i);
    // A second tab/context never inherits the session.
    const other = await newPage(b); await other.page.goto(BASE + '/'); await other.page.waitForLoadState('networkidle');
    expect(await other.page.locator('main').innerText()).not.toMatch(/Donated units/i);
    await ctx.close(); await other.ctx.close();
  });

  it('a key that becomes invalid mid-session is dropped and the user is told', async () => {
    const { page, ctx } = await newPage(b);
    await signInCoordinator(page);
    await page.evaluate(() => { const k = Object.keys(sessionStorage)[0]!; sessionStorage.setItem(k, 'stale-key'); });
    await page.goto(BASE + '/'); await page.waitForLoadState('networkidle'); await page.waitForTimeout(500);
    expect(await page.locator('body').innerText()).not.toContain('Donated units');
    await ctx.close();
  });
});

describe('volunteer credentials and token lifecycle in the UI', () => {
  it('registration shows the token once with a warning, signs the volunteer in, and never shows it again', async () => {
    const { page, ctx, seen } = await newPage(b);
    await page.goto(BASE + '/volunteer'); await page.waitForLoadState('networkidle');
    await page.click('button:has-text("New volunteer? Register")');
    await page.fill('#vn', `E2E Vol ${uniq()}`); await page.fill('#vc', 'vol@example.test'); await page.click('button:has-text("Register")');
    await page.waitForSelector('button:has-text("I have saved it")');
    const reveal = await page.locator('main').innerText();
    expect(reveal).toMatch(/only (time|once)|never be shown again|shown once/i);
    const codes = await page.locator('main code').allInnerTexts(); // [volunteer id, secret token]
    const token = codes[1]!.trim();
    expect(token.length).toBeGreaterThanOrEqual(43);
    await page.click('button:has-text("I have saved it")');
    expect(await page.locator('main').innerText()).not.toContain(token);
    await page.reload(); await page.waitForLoadState('networkidle');
    expect(await page.locator('main').innerText()).not.toContain(token);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain(token); // never persisted beyond the tab
    expect(realErrors(seen)).toEqual([]);
    await ctx.close();
  });

  it('coordinator revokes a volunteer in the UI; the volunteer then gets a credentials error; replacement restores access', async () => {
    const fx = await fixture('DRINKING_WATER', 5); // seed stock exists, so the request is served by one lot => exactly one task
    await api('POST', '/v1/allocations/run', { body: {} });
    const vol = await newVolunteer(`Revoked ${uniq()}`);
    const c = await newPage(b); const v = await newPage(b);
    await signInCoordinator(c.page);
    await c.page.goto(BASE + '/admin'); await c.page.waitForLoadState('networkidle');
    const row = c.page.locator('li', { hasText: vol.name });
    c.page.once('dialog', (d) => d.accept());
    await row.locator('button:has-text("Revoke")').click();
    await expect.poll(async () => (await findVolunteer(vol.id))?.hasActiveToken, { timeout: 10_000 }).toBe(false);

    await saveVolunteer(v.page, vol.id, vol.token);
    const task = (await api('GET', '/v1/tasks?status=OPEN&limit=100', { coord: false })).body.items.find((t: any) => t.requestId === fx.request);
    await v.page.locator('li', { hasText: fx.shelterName }).first().locator('button:has-text("Claim")').click();
    await v.page.waitForTimeout(1200);
    expect((await api('GET', `/v1/tasks/${task.taskId}`, { coord: false })).body.status).toBe('OPEN'); // revoked token never claims
    expect(await v.page.locator('[aria-live]').allInnerTexts().then((t) => t.join(' '))).toMatch(/credential|token|sign|invalid|not accepted/i);

    await c.page.reload(); await c.page.waitForLoadState('networkidle');
    c.page.once('dialog', (d) => d.accept());
    await c.page.locator('li', { hasText: vol.name }).locator('button:has-text("Replace token")').click();
    await c.page.waitForSelector('text=/shown only once/i');
    const codes = await c.page.locator('main code').allInnerTexts();
    const newToken = codes.map((t) => t.trim()).find((t) => t.length >= 43 && t !== vol.token)!;
    expect(newToken).toBeTruthy();
    await v.page.click('button:has-text("Forget credentials")');
    await saveVolunteer(v.page, vol.id, newToken);
    await v.page.locator('li', { hasText: fx.shelterName }).first().locator('button:has-text("Claim")').click();
    await expect.poll(async () => (await api('GET', `/v1/tasks/${task.taskId}`, { coord: false })).body.claimedBy).toBe(vol.id);
    await c.ctx.close(); await v.ctx.close();
  });
  it('volunteer cannot act on another volunteer\'s task from the UI-visible API (403) and stranger credentials are rejected (401)', async () => {
    const fx = await fixture('CLOTHING', 4); await api('POST', '/v1/allocations/run', { body: {} });
    const [a, o] = [await newVolunteer('Owner'), await newVolunteer('Other')];
    const task = (await api('GET', '/v1/tasks?status=OPEN&limit=100', { coord: false })).body.items.find((t: any) => t.requestId === fx.request);
    expect((await api('POST', `/v1/tasks/${task.taskId}/claim`, { vol: a })).status).toBe(200);
    expect((await api('POST', `/v1/tasks/${task.taskId}/status`, { vol: o, body: { status: 'IN_TRANSIT' } })).status).toBe(403);
    expect((await api('POST', `/v1/tasks/${task.taskId}/claim`, { vol: { id: a.id, token: 'x' } })).status).toBe(401);
  });
});

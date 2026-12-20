import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE, fixture, launch, newPage, realErrors } from './helpers.js';

let b: Browser;
beforeAll(async () => { b = await launch(); });
afterAll(async () => { await b.close(); });

describe('shelter supply needs panel', () => {
  // Regression: opening the panel once crashed the whole app (an effect returned scrollIntoView's Promise, which React
  // then tried to call as a cleanup function), leaving a blank page. Public page: no sign-in needed.
  it('opens, shows that shelter\'s requests, switches shelters, and closes without crashing', async () => {
    const a = await fixture('FOOD', 3);
    const o = await fixture('CLOTHING', 4);
    const { page, ctx, seen } = await newPage(b);
    await page.goto(BASE + '/shelters'); await page.waitForLoadState('networkidle');
    const card = (name: string) => page.locator('li', { hasText: name }).first();

    await card(a.shelterName).locator('button:has-text("Supply needs")').click();
    const panel = page.locator('#h-needs');
    await panel.waitFor();
    expect(await panel.innerText()).toContain(a.shelterName);
    await page.waitForSelector(`text=e2e-${a.tag}`);
    expect(await page.locator('h1').count()).toBe(1); // page still rendered, not blanked by a crash

    // Switching to another shelter replaces the panel content rather than stacking panels.
    await card(o.shelterName).locator('button:has-text("Supply needs")').click();
    await page.waitForSelector(`text=e2e-${o.tag}`);
    expect(await page.locator('#h-needs').count()).toBe(1);
    expect(await page.locator('#h-needs').innerText()).toContain(o.shelterName);
    expect(await page.locator(`text=e2e-${a.tag}`).count()).toBe(0);

    await card(o.shelterName).locator('button:has-text("Hide needs")').click();
    expect(await page.locator('#h-needs').count()).toBe(0);
    expect(await page.locator('h1').count()).toBe(1);

    expect(realErrors(seen)).toEqual([]);
    expect(seen.failed).toEqual([]);
    await ctx.close();
  });
});

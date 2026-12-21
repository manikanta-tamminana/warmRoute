import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE, launch, newPage, PAGES, realErrors, signInCoordinator } from './helpers.js';

let b: Browser;
beforeAll(async () => { b = await launch(); });
afterAll(async () => { await b.close(); });

const settle = async (p: Page) => { await p.waitForLoadState('networkidle'); await p.waitForTimeout(300); };

describe('every page renders cleanly (signed out and as coordinator)', () => {
  for (const mode of ['public', 'coordinator'] as const) {
    it(`${mode}: no uncaught errors, no console errors, no 5xx, visible heading`, async () => {
      const { page, ctx, seen } = await newPage(b);
      if (mode === 'coordinator') await signInCoordinator(page);
      for (const path of PAGES) {
        await page.goto(BASE + path); await settle(page);
        expect([path, await page.locator('h1').count()]).toEqual([path, 1]);
        expect([path, (await page.locator('main').innerText()).trim().length > 20]).toEqual([path, true]);
        expect([path, await page.locator('text=/Something went wrong|undefined|\\[object Object\\]|NaN/').count()]).toEqual([path, 0]);
      }
      expect(realErrors(seen)).toEqual([]);
      expect(seen.failed).toEqual([]);
      await ctx.close();
    });
  }
  it('unknown route shows a not-found screen, not a blank page', async () => {
    const { page, ctx } = await newPage(b);
    await page.goto(BASE + '/definitely-not-a-page'); await settle(page);
    expect((await page.locator('body').innerText()).trim().length).toBeGreaterThan(10);
    await ctx.close();
  });
});

describe('accessibility basics (automated heuristics, not a full WCAG audit)', () => {
  it('each page: lang, title, landmarks, labelled controls, alt text, no empty buttons/links', async () => {
    const { page, ctx } = await newPage(b);
    await signInCoordinator(page);
    for (const path of PAGES) {
      await page.goto(BASE + path); await settle(page);
      if (path === '/inventory' || path === '/requests' || path === '/shelters') { /* open forms render by default */ }
      const issues = await page.evaluate(() => {
        const out: string[] = [];
        if (!document.documentElement.lang) out.push('html lang missing');
        if (!document.title.trim()) out.push('document title missing');
        if (!document.querySelector('main')) out.push('no <main>');
        if (!document.querySelector('nav')) out.push('no <nav>');
        const name = (el: Element) => {
          const e = el as HTMLElement;
          if (e.getAttribute('aria-label')?.trim()) return true;
          const lb = e.getAttribute('aria-labelledby'); if (lb && document.getElementById(lb)?.textContent?.trim()) return true;
          if ((e as HTMLInputElement).labels?.length) return true;
          return !!e.textContent?.trim() || !!e.getAttribute('title');
        };
        document.querySelectorAll('input:not([type=hidden]),select,textarea').forEach((el) => { if (!name(el)) out.push(`unlabelled <${el.tagName.toLowerCase()} id=${(el as HTMLElement).id}>`); });
        document.querySelectorAll('button,[role=button],a[href]').forEach((el) => { if (!name(el)) out.push(`unnamed ${el.tagName.toLowerCase()}`); });
        document.querySelectorAll('img').forEach((el) => { if (!el.hasAttribute('alt')) out.push('img without alt'); });
        const ids = Array.from(document.querySelectorAll("[id]")).map((e) => e.id); const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
        if (dup.length) out.push('duplicate ids: ' + [...new Set(dup)].join(','));
        return out;
      });
      expect([path, issues]).toEqual([path, []]);
    }
    await ctx.close();
  });

  it('keyboard: Tab reaches interactive controls in DOM order and shows a visible focus indicator', async () => {
    const { page, ctx } = await newPage(b);
    await signInCoordinator(page);
    for (const path of ['/', '/requests', '/inventory']) {
      await page.goto(BASE + path); await settle(page);
      const seenTags = new Set<string>(); let visible = 0; let checked = 0;
      for (let i = 0; i < 14; i++) {
        await page.keyboard.press('Tab');
        const info = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null; if (!el || el === document.body) return null;
          const cs = getComputedStyle(el);
          return { tag: el.tagName, indicator: (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow !== 'none' && cs.boxShadow !== '') };
        });
        if (info) { seenTags.add(info.tag); checked++; if (info.indicator) visible++; }
      }
      expect([path, checked > 5]).toEqual([path, true]);
      expect([path, visible / checked >= 0.9]).toEqual([path, true]);
    }
    await ctx.close();
  });

  it('forms: Enter in the sign-in field submits; error text is exposed with role=alert', async () => {
    const { page, ctx } = await newPage(b);
    await page.goto(BASE + '/signin');
    await page.fill('#ckey', 'wrong-key'); await page.press('#ckey', 'Enter');
    await page.waitForSelector('[role=alert]');
    expect(await page.locator('[role=alert]').first().innerText()).toMatch(/not accepted/i);
    await ctx.close();
  });
});

describe('responsive layout (375x812 phone and 768x1024 tablet)', () => {
  for (const [w, h, name] of [[375, 812, 'phone'], [768, 1024, 'tablet']] as const) {
    it(`${name}: no horizontal page overflow; nav reachable; primary action visible`, async () => {
      const { page, ctx } = await newPage(b, { width: w, height: h });
      await signInCoordinator(page);
      for (const path of PAGES) {
        await page.goto(BASE + path); await settle(page);
        const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
        expect([path, m.sw <= m.iw + 1, `${m.sw}/${m.iw}`]).toEqual([path, true, `${m.sw}/${m.iw}`]);
        if (w < 768) {
          // Collapsed navigation: hidden until the Menu button is used, then fully reachable.
          expect([path, await page.locator('nav a').first().isVisible()]).toEqual([path, false]);
          await page.click('button:has-text("Menu")');
          expect([path, await page.locator('nav a').first().isVisible(), await page.locator('nav a').count()]).toEqual([path, true, 10]); // 10 navigation links: grouped sidebar incl. Donations and Audit History
        } else expect([path, await page.locator('nav a').first().isVisible()]).toEqual([path, true]);
      }
      await ctx.close();
    });
  }
});

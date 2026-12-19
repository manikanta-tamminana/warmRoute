import { chromium } from 'playwright-core';
import fs from 'node:fs';
const key = fs.readFileSync('/Users/manikantatamminana/Desktop/Documents/warmRoute/.env','utf8').match(/COORDINATOR_KEY=(.*)/)[1];
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errs = [];
page.on('console', m => { if (['error','warning'].includes(m.type())) errs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
page.on('response', r => { if (r.status() >= 400) errs.push(`HTTP ${r.status()} ${r.url()}`); });
const pages = ['/', '/inventory', '/shelters', '/requests', '/allocation', '/deliveries', '/volunteer', '/admin', '/signin'];
async function tour(tag) {
  for (const p of pages) {
    await page.goto('http://localhost:5173' + p); await page.waitForLoadState('networkidle');
    await page.screenshot({ path: `shots/${tag}${p.replace(/\//g,'_')||'_root'}.png`, fullPage: true });
    const t = (await page.innerText('main').catch(()=>page.innerText('body'))).replace(/\s+/g,' ').slice(0, 500);
    console.log(`--- ${tag} ${p}\n${t}`);
  }
}
fs.mkdirSync('shots', { recursive: true });
await tour('public');
await page.goto('http://localhost:5173/signin');
await page.fill('#ckey', 'wrong'); await page.click('text=Sign in as coordinator'); await page.waitForTimeout(800);
console.log('BAD KEY ->', (await page.locator('[role=alert]').allInnerTexts()).join('|'));
await page.fill('#ckey', key); await page.click('text=Sign in as coordinator'); await page.waitForTimeout(1000);
console.log('URL after signin', page.url());
await tour('coord');
console.log('ERRORS:\n' + errs.join('\n'));
await b.close();

// Captures submission screenshots of the REAL running app (needs `npm run reset`, API on :3000, Vite on :5173).
// Usage: node tests/capture-screenshots.mjs   -> writes submission/screenshots/*.png
// Never navigates to the sign-in page after typing credentials, so no key/token is ever on screen.
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(new URL('./package.json', import.meta.url))('playwright-core');
const root = new URL('../', import.meta.url);
const key = readFileSync(new URL('.env', root), 'utf8').match(/^COORDINATOR_KEY=(.*)$/m)[1];
const vols = JSON.parse(readFileSync(new URL('.local/seed-volunteers.json', root), 'utf8'));
const OUT = new URL('submission/screenshots/', root).pathname; mkdirSync(OUT, { recursive: true });
const B = 'http://localhost:5173';
const api = async (m, p, { body, h = {} } = {}) => { const r = await fetch(B + p, { method: m, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...h }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : undefined }; };
const C = { 'x-coordinator-key': key };
const V = (v) => ({ 'x-volunteer-id': v.volunteerId, 'x-volunteer-token': v.token });

// Build a believable, real state through the API: new stock arrives, one delivery completes, one is in progress.
const donor = (await api('GET', '/v1/donors?limit=1', { h: C })).body.items[0].donorId;
await api('POST', '/v1/donations', { body: { donorId: donor, items: [{ category: 'BLANKETS_BEDDING', unit: 'blankets', quantity: 40 }, { category: 'HEATING_SUPPLIES', unit: 'heaters', quantity: 10 }] }, h: C });
const open = (await api('GET', '/v1/tasks?status=OPEN&limit=100')).body.items;
const t1 = open.find((t) => t.category === 'DRINKING_WATER') ?? open[0];
const t2 = open.find((t) => t.taskId !== t1.taskId && t.category === 'CLOTHING') ?? open.find((t) => t.taskId !== t1.taskId);
for (const s of ['claim']) await api('POST', `/v1/tasks/${t1.taskId}/${s}`, { h: V(vols[0]) });
await api('POST', `/v1/tasks/${t1.taskId}/status`, { body: { status: 'IN_TRANSIT' }, h: V(vols[0]) });
await api('POST', `/v1/tasks/${t1.taskId}/status`, { body: { status: 'DELIVERED' }, h: V(vols[0]) });
await api('POST', `/v1/tasks/${t2.taskId}/claim`, { h: V(vols[1]) });

const b = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
const p = await ctx.newPage();
const shot = async (name, path, prep) => { await p.goto(B + path); await p.waitForLoadState('networkidle'); await p.waitForTimeout(500); if (prep) await prep(); await p.screenshot({ path: OUT + name, fullPage: true }); console.log('saved', name); };
await p.goto(B + '/signin'); await p.fill('#ckey', key); await p.click('button:has-text("Sign in as coordinator")'); await p.waitForURL(B + '/');

await shot('01-dashboard.png', '/');
await shot('02-inventory-and-donation.png', '/inventory');
await shot('03-shelter-requests-urgency.png', '/requests', async () => { const d = p.locator('details').first(); await d.locator('summary').click(); });
await shot('04-allocation-preview.png', '/allocation', async () => { await p.click('button:has-text("Preview (dry run)")'); await p.waitForSelector('text=/nothing saved/i'); });
await p.goto(B + '/allocation'); await p.waitForLoadState('networkidle');
await p.click('button:has-text("Run allocation")'); await p.click('button:has-text("Yes, run allocation")'); await p.waitForSelector('text=/Run result/'); await p.waitForTimeout(500);
await p.screenshot({ path: OUT + '05-allocation-run-result.png', fullPage: true }); console.log('saved 05-allocation-run-result.png');
await shot('06-deliveries-lifecycle.png', '/deliveries');
await shot('07-shelters.png', '/shelters');
await shot('08-volunteers-admin.png', '/admin');
// Audit trail: inventory history (LOT events) and dashboard recent activity both render the audit log.
await shot('09-audit-history-inventory.png', '/inventory', async () => { await p.locator('#h-hist').scrollIntoViewIfNeeded(); });
await shot('10-dashboard-after-workflow.png', '/');
// Volunteer view: signed in via the app's own session storage (only the public id is ever displayed).
const vctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const vp = await vctx.newPage();
await vp.goto(B + '/volunteer'); await vp.waitForLoadState('networkidle');
await vp.fill('#vi', vols[1].volunteerId); await vp.fill('#vt', vols[1].token); await vp.click('button:has-text("Save for this tab")'); await vp.waitForSelector('text=Using volunteer id'); await vp.waitForTimeout(800);
await vp.screenshot({ path: OUT + '11-volunteer-claim-and-my-deliveries.png', fullPage: true }); console.log('saved 11-volunteer-claim-and-my-deliveries.png');
await b.close();

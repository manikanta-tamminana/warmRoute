import { chromium } from 'playwright-core';
import fs from 'node:fs';
const root = '/Users/manikantatamminana/Desktop/Documents/warmRoute';
const key = fs.readFileSync(root + '/.env', 'utf8').match(/COORDINATOR_KEY=(.*)/)[1];
const vols = JSON.parse(fs.readFileSync(root + '/.local/seed-volunteers.json', 'utf8'));
const B = 'http://localhost:5173';
const api = async (p, h = {}) => (await fetch(B + p, { headers: h })).json();
const dash = async () => { const d = await api('/v1/dashboard', { 'x-coordinator-key': key }); return { donated: d.donatedUnits, avail: d.availableUnits, pending: d.pendingRequests, alloc: d.allocatedUnits, delivered: d.deliveredUnits, active: d.activeDeliveries, done: d.completedDeliveries, tasks: d.tasks }; };
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const mk = async () => { const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.on('pageerror', e => console.log('PAGEERROR', e.message)); return p; };
const step = (s) => console.log('\n== ' + s);

const c = await mk();
await c.goto(B + '/signin'); await c.fill('#ckey', key); await c.click('text=Sign in as coordinator'); await c.waitForURL(B + '/');
console.log('dash before', JSON.stringify(await dash()));
const task=(await api('/v1/tasks?status=OPEN&limit=100')).items.find(t=>t.quantity===25&&t.category==='BLANKETS_BEDDING');
step('Claim race: 3 browsers click Claim on the same delivery');
const pages = [];
for (const v of vols) {
  const p = await mk(); await p.goto(B + '/volunteer'); await p.waitForLoadState('networkidle');
  await p.fill('#vi', v.volunteerId); await p.fill('#vt', v.token); await p.click('button:has-text("Save for this tab")'); await p.waitForTimeout(500);
  pages.push(p);
}
console.log('task', JSON.stringify(task)); const rowOf = (p) => p.locator('li', { hasText: /(^|\D)25\s*x\s*Blankets.*Riverside/s }).first();
for (const p of pages) { console.log('li', await p.locator('li').count(), (await p.locator('main').innerText()).replace(/\s+/g,' ').slice(150,300)); await rowOf(p).waitFor({timeout:5000}).catch(e=>console.log('miss')); }
await Promise.all(pages.map(p => rowOf(p).locator('button:has-text("Claim")').click()));
await Promise.all(pages.map(p => p.waitForTimeout(2000)));
for (const [i, p] of pages.entries()) {
  const toast = (await p.locator('[aria-live]').allInnerTexts()).join(' | ');
  const mine = await p.locator('main').innerText();
  console.log(vols[i].name, '| toast:', toast.slice(0, 120).replace(/\s+/g, ' '), '| shows My deliveries w/ task:', /My deliveries[\s\S]*Riverside/.test(mine));
}
const t1 = await api('/v1/tasks/' + task.taskId); console.log('task after race', t1.status, t1.claimedBy);
const winnerIdx = vols.findIndex(v => v.volunteerId === t1.claimedBy); const wp = pages[winnerIdx];
await pages[0].screenshot({ path: 'shots/flow_race_vol0.png', fullPage: true });

step('Winner: in transit -> delivered');
await wp.click('button:has-text("Start transit")'); await wp.waitForTimeout(1200);
console.log('after transit:', (await api('/v1/tasks/' + task.taskId)).status);
await wp.click('button:has-text("Mark delivered")'); await wp.waitForTimeout(1200);
const t2 = await api('/v1/tasks/' + task.taskId); console.log('after delivered:', t2.status, 'claimedAt', !!t2.claimedAt, 'inTransitAt', !!t2.inTransitAt, 'deliveredAt', !!t2.deliveredAt);
console.log('winner history text:', (await wp.locator('main').innerText()).replace(/\s+/g, ' ').slice(-300));
await wp.screenshot({ path: 'shots/flow_winner.png', fullPage: true });

step('Dashboard + deliveries after');
await c.goto(B + '/'); await c.waitForLoadState('networkidle');
await c.screenshot({ path: 'shots/flow_dashboard.png', fullPage: true });
console.log('dash after', JSON.stringify(await dash()));
console.log((await c.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 450));
await c.goto(B + '/deliveries'); await c.waitForLoadState('networkidle');
console.log('deliveries delivered:', (await c.locator('li', { hasText: 'DELIVERED' }).first().innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 250));
await b.close();

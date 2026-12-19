import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, BASE, launch, newPage, newVolunteer, realErrors, saveVolunteer, signInCoordinator, uniq } from './helpers.js';

let b: Browser;
beforeAll(async () => { b = await launch(); });
afterAll(async () => { await b.close(); });

const dash = async () => (await api('GET', '/v1/dashboard')).body;

describe('complete workflow through the UI', () => {
  it('donation -> inventory -> shelter -> request -> allocation -> delivery -> 3-way claim race -> in transit -> delivered -> dashboard', async () => {
    const tag = uniq();
    const before = await dash();
    const { page: c, ctx: cc, seen } = await newPage(b);
    await signInCoordinator(c);

    // Shelter
    await c.goto(BASE + '/shelters'); await c.waitForLoadState('networkidle');
    await c.fill('#sn', `Flow Shelter ${tag}`); await c.fill('#sa', '7 Frost Lane'); await c.fill('#sc', '60'); await c.fill('#so', '57'); await c.fill('#sk', 'flow@example.test');
    await c.click('button:has-text("Register shelter")');
    await c.waitForSelector(`text=Flow Shelter ${tag}`);

    // Donation (new donor) of heating supplies: a category with no other pending request in the seed data
    await c.goto(BASE + '/inventory'); await c.waitForLoadState('networkidle');
    await c.selectOption('#donor', '__new'); await c.fill('#dname', `Flow Donor ${tag}`); await c.fill('#dcontact', 'donor@example.test');
    await c.selectOption('#cat0', 'CLOTHING'); await c.fill('#unit0', 'coats'); await c.fill('#qty0', '12');
    await c.click('button:has-text("Register donation")');
    await expect.poll(async () => (await dash()).donatedUnits).toBe(before.donatedUnits + 12);
    const afterDonation = await dash();
    expect(afterDonation.donatedUnits).toBe(before.donatedUnits + 12);
    expect(afterDonation.availableUnits).toBe(before.availableUnits + 12);
    const heat = afterDonation.inventory.find((r: any) => r.category === 'CLOTHING');
    const heatBefore = before.inventory.find((r: any) => r.category === 'CLOTHING');
    expect(heat.quantityAvailable - heatBefore.quantityAvailable).toBe(12);
    // History shows the new lot (audit trail visible in UI)
    expect(await c.locator('main').innerText()).toMatch(/LOT_RECEIVED|Received 12/);

    // Request
    await c.goto(BASE + '/requests'); await c.waitForLoadState('networkidle');
    await c.selectOption('#rs', { label: `Flow Shelter ${tag}` }); await c.selectOption('#rc', 'CLOTHING'); await c.fill('#rq', '10'); await c.selectOption('#rv', 'CRITICAL'); await c.fill('#rn', `flow-${tag}`);
    await c.click('button:has-text("Create request")');
    const card = c.locator('li', { hasText: `flow-${tag}` });
    await card.waitFor();
    expect(await card.innerText()).toMatch(/Requested 10 \| Allocated 0 \| Delivered 0 \| Remaining 10/);
    expect(await card.locator('[title="Live urgency score"]').innerText()).toMatch(/\d+/);
    await card.locator('summary').click();
    expect(await card.innerText()).toMatch(/SEVERITY[\s\S]*SHORTFALL[\s\S]*OCCUPANCY[\s\S]*WAITING/i);

    // Allocation: preview first (writes nothing), then real run
    await c.goto(BASE + '/allocation'); await c.waitForLoadState('networkidle');
    const openBefore = (await api('GET', '/v1/tasks?status=OPEN&limit=100', { coord: false })).body.items.length;
    await c.click('button:has-text("Preview (dry run)")'); await c.waitForSelector('text=/nothing saved/i');
    expect((await api('GET', '/v1/tasks?status=OPEN&limit=100', { coord: false })).body.items.length).toBe(openBefore);
    await c.click('button:has-text("Run allocation")'); await c.click('button:has-text("Yes, run allocation")');
    await c.waitForSelector('text=/Run result/');
    const afterRun = await dash();
        const shelterId = (await api('GET', '/v1/shelters?limit=100', { coord: false })).body.items.find((x: any) => x.name === `Flow Shelter ${tag}`).shelterId as string;
    const reqId = (await api('GET', `/v1/requests?shelterId=${shelterId}`, { coord: false })).body.items[0].requestId as string;
    const task = (await api('GET', '/v1/tasks?status=OPEN&limit=100', { coord: false })).body.items.find((t: any) => t.requestId === reqId);
    expect(task, 'allocation should create a delivery for the new request').toBeTruthy();
    const q = task.quantity as number;
    expect(afterRun.allocatedUnits - afterDonation.allocatedUnits).toBeGreaterThanOrEqual(q);

    // Race: three browsers, one task
    const vols = [await newVolunteer(`Racer A ${tag}`), await newVolunteer(`Racer B ${tag}`), await newVolunteer(`Racer C ${tag}`)];
    const vp = await Promise.all(vols.map(async (v) => { const p = await newPage(b); await saveVolunteer(p.page, v.id, v.token); return p; }));
    const rowOf = (p: (typeof vp)[number]['page']) => p.locator('li', { hasText: `Flow Shelter ${tag}` }).first();
    for (const p of vp) await rowOf(p.page).waitFor();
    await Promise.all(vp.map((p) => rowOf(p.page).locator('button:has-text("Claim")').click()));
    await Promise.all(vp.map((p) => p.page.waitForTimeout(1800)));
    const toasts = await Promise.all(vp.map((p) => p.page.locator('[aria-live]').allInnerTexts().then((t) => t.join(' '))));
    expect(toasts.filter((t) => /claimed\. Thank you/i.test(t))).toHaveLength(1);
    expect(toasts.filter((t) => /already claimed/i.test(t))).toHaveLength(2);
    const claimed = (await api('GET', `/v1/tasks/${task.taskId}`, { coord: false })).body;
    expect(claimed.status).toBe('CLAIMED');
    const winnerIdx = vols.findIndex((v) => v.id === claimed.claimedBy);
    expect(winnerIdx).toBeGreaterThanOrEqual(0);
    const audit = (await api('GET', `/v1/audit?entityType=TASK&entityId=${task.taskId}`)).body.items.map((e: any) => e.action);
    expect(audit.filter((a: string) => a === 'TASK_CLAIMED')).toHaveLength(1);

    // Winner progress: loser windows show nothing owned; winner shows it under their deliveries
    const w = vp[winnerIdx]!.page;
    for (const [i, p] of vp.entries()) if (i !== winnerIdx) expect(await p.page.locator('main').innerText()).not.toMatch(/Start transit/);
    await w.click('button:has-text("Start transit")');
    await expect.poll(async () => (await api('GET', `/v1/tasks/${task.taskId}`, { coord: false })).body.status).toBe('IN_TRANSIT');
    await w.click('button:has-text("Mark delivered")');
    await expect.poll(async () => (await api('GET', `/v1/tasks/${task.taskId}`, { coord: false })).body.status).toBe('DELIVERED');
    const done = (await api('GET', `/v1/tasks/${task.taskId}`, { coord: false })).body;
    expect([done.claimedAt, done.inTransitAt, done.deliveredAt].every(Boolean)).toBe(true);
    expect(done.claimedAt <= done.inTransitAt && done.inTransitAt <= done.deliveredAt).toBe(true);

    // Dashboard reflects exactly this workflow
    await c.goto(BASE + '/'); await c.waitForLoadState('networkidle');
    const final = await dash();
    expect(final.completedDeliveries).toBe(afterRun.completedDeliveries + 1);
    expect(final.deliveredUnits).toBe(afterRun.deliveredUnits + q);
    expect(final.volunteerActivity.find((x: any) => x.volunteerId === vols[winnerIdx]!.id).delivered).toBe(1);
    const text = await c.locator('main').innerText();
    expect(text).toContain(String(final.completedDeliveries)); expect(text).toContain('Volunteer activity');
    const req = (await api('GET', `/v1/requests?shelterId=${claimed.shelterId}`, { coord: false })).body.items[0];
    expect(req.quantityDelivered).toBe(q);
    await c.goto(BASE + '/deliveries'); await c.waitForLoadState('networkidle');
    expect(await c.locator('li', { hasText: new RegExp(`${q}\\s*x\\s*Clothing.*Flow Shelter ${tag}`, 's') }).first().innerText()).toMatch(/Delivered\s*\(reached\)/);

    expect(realErrors(seen)).toEqual([]);
    for (const p of vp) { expect(realErrors(p.seen)).toEqual([]); await p.ctx.close(); }
    await cc.close();
  });

  it('coordinator cancel (untouched request) and unassign (stuck delivery) work from the UI', async () => {
    const tag = uniq();
    const shelter = (await api('POST', '/v1/shelters', { body: { name: `Cancel Shelter ${tag}`, address: 'a', capacity: 10, occupants: 1, contact: 'c@example.test' } })).body.shelterId;
    await api('POST', `/v1/shelters/${shelter}/requests`, { body: { category: 'HYGIENE_SANITATION', quantity: 999, severity: 'LOW', note: `cancel-${tag}` } });
    const { page: c, ctx } = await newPage(b);
    await signInCoordinator(c);
    await c.goto(BASE + '/requests'); await c.waitForLoadState('networkidle');
    const card = c.locator('li', { hasText: `cancel-${tag}` });
    await card.locator('button:has-text("Cancel request")').click();
    await card.locator('button:has-text("Keep")').click();
    expect(await card.locator('button:has-text("Cancel request")').count()).toBe(1);
    await card.locator('button:has-text("Cancel request")').click(); await card.locator('button:has-text("Yes, cancel")').click();
    await expect.poll(async () => (await api('GET', `/v1/shelters/${shelter}`)).status).toBe(200);
    await expect.poll(async () => (await api('GET', `/v1/requests?shelterId=${shelter}`)).body.items[0].status).toBe('CANCELLED');

    // Unassign
    const { fixture } = await import('./helpers.js');
    const fx = await fixture('DRINKING_WATER', 6); await api('POST', '/v1/allocations/run', { body: {} });
    const task = (await api('GET', '/v1/tasks?status=OPEN&limit=100', { coord: false })).body.items.find((t: any) => t.requestId === fx.request);
    const vol = await newVolunteer('Stuck');
    await api('POST', `/v1/tasks/${task.taskId}/claim`, { vol });
    await c.goto(BASE + '/deliveries'); await c.waitForLoadState('networkidle');
    c.once('dialog', (d) => d.accept());
    await c.locator('li', { hasText: new RegExp(`6\\s*x\\s*Drinking water.*${fx.shelterName}`, 's') }).locator('button:has-text("Unassign")').click();
    await expect.poll(async () => (await api('GET', `/v1/tasks/${task.taskId}`, { coord: false })).body.status).toBe('OPEN');
    await ctx.close();
  });
});

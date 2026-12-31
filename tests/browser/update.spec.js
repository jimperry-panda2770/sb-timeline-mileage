'use strict';
// A published update: it waits for a yes, keeps people's information, and a bad one does no harm.
const fs = require('node:fs'), path = require('node:path'), { test, expect, stored, everything, sheet, go, leg } = require('./site.js'), { NOON, saved } = require('../samples.js');
const NEXT = '99.1.0', look = page => page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()).catch(() => {})), version = page => page.evaluate(() => APP.version), names = page => page.evaluate(() => caches.keys()), bar = page => page.locator('#update');

test('an update waits, says what it brings, and installs after a yes. Everything saved is still there', async ({ page, site }) => {
  await site.open(page); await site.ready(page); const before = await everything(page); site.publish(NEXT, 'A shorter Home.'); site.edit('app.js', 'Choose Timeline.json<input', 'Pick Timeline.json<input'); await look(page); await expect(bar(page)).toContainText(`Update ready: ${site.app.version} to ${NEXT}`); await expect(bar(page)).toContainText('A shorter Home.');
  await page.reload(); expect(await version(page), 'reloading does not install it').toBe(site.app.version); await bar(page).getByRole('button', { name: 'Update now' }).click(); await expect(bar(page)).toContainText(`Updated to version ${NEXT}`); expect(await version(page)).toBe(NEXT); expect(await everything(page)).toEqual({ ...before, 'timeline-mileage.version': JSON.stringify(NEXT) }); expect(await names(page)).toEqual([`timeline-mileage-${NEXT}`]);
  await bar(page).getByRole('button', { name: 'OK' }).click(); await page.reload(); await page.locator('nav').waitFor(); await expect(bar(page)).toBeEmpty();
});

test('Later leaves everything alone', async ({ page, site }) => { await site.open(page); await site.ready(page); site.publish(NEXT); await look(page); await bar(page).getByRole('button', { name: 'Later' }).click(); await expect(bar(page)).toBeEmpty(); expect(await version(page)).toBe(site.app.version); await page.evaluate(() => Kit.ACTIONS.news()); await expect(sheet(page)).toContainText('Ready to install'); });

test('after the app is fully closed the update may finish, and it says so', async ({ page, context, site }) => {
  await site.open(page); await site.ready(page); site.publish(NEXT); await look(page); await expect(bar(page)).toContainText('Update ready'); await page.close(); const again = await context.newPage(); await again.clock.install({ time: new Date(NOON) });
  await expect(async () => { await again.goto('about:blank'); await again.goto(site.url); expect(await version(again)).toBe(NEXT); }).toPass(); await again.locator('#main h1').waitFor(); expect(await stored(again)).toEqual(saved()); expect((await everything(again))['timeline-mileage.version']).toBe(JSON.stringify(NEXT));
});

test('an update that fails to download is dropped, the old version keeps working, and it tries again', async ({ page, context, site, errors }) => {
  await site.open(page); await site.ready(page); site.publish(NEXT); site.broken.add('app.js'); await look(page); await page.waitForTimeout(800); await expect(bar(page)).toBeEmpty(); await context.setOffline(true); await page.reload(); await expect(page.locator('nav')).toBeVisible(); expect(await version(page)).toBe(site.app.version); await context.setOffline(false);
  site.broken.clear(); await look(page); await expect(bar(page)).toContainText('Update ready'); errors.length = 0; // the browser reports the failed download as an error
});

test('new files are never mixed with old ones, even when the browser has its own copies', async ({ browser, site }) => {
  // Blocking the internet turns off the browser's own file copies, so this test opens a separate window that keeps them.
  const context = await browser.newContext(), page = await context.newPage(); await site.open(page); await site.ready(page); site.publish(NEXT); fs.appendFileSync(path.join(site.root, 'kit.css'), '\nh1 { letter-spacing: 7px !important; }\n'); expect(await page.evaluate(async () => (await (await fetch('kit.css?x', { cache: 'force-cache' })).text()).includes('7px !important')), 'this version still has the old file').toBe(false);
  await look(page); await bar(page).getByRole('button', { name: 'Update now' }).click(); await expect(bar(page)).toContainText('Updated to version'); await expect(page.locator('#main h1')).toHaveCSS('letter-spacing', '7px'); await context.close();
});

test('our other apps’ offline copies are never removed', async ({ page, site }) => {
  const others = ['needs-list-1.3.0', '3d-print-requests-1.6.0', 'timeline-1', 'chore-pay-v7.5.1', 'something-else']; await site.open(page); await site.ready(page); await page.evaluate(async list => { for (const n of [...list, 'timeline-mileage-0.0.1']) await (await caches.open(n)).put('x', new Response('kept')); }, others); site.publish(NEXT); await look(page); await bar(page).getByRole('button', { name: 'Update now' }).click(); await expect(bar(page)).toContainText('Updated to version'); expect((await names(page)).sort()).toEqual([...others, `timeline-mileage-${NEXT}`].sort());
});

test('an update waits while someone is importing or typing, and the trips are the same after it', async ({ page, site }) => {
  await site.open(page); await site.ready(page); await go(page, 'Trips'); const purpose = leg(page, 'Home → Birch, Dec 10').locator('[data-f=tpurpose]'); await purpose.fill('Half typed'); site.publish(NEXT); await look(page); await expect(bar(page)).toContainText('Update ready'); await expect(purpose).toHaveValue('Half typed'); expect(await version(page)).toBe(site.app.version);
  await purpose.blur(); await expect.poll(async () => (await stored(page)).trips.some(t => t.purpose === 'Half typed')).toBe(true); const before = await stored(page); await bar(page).getByRole('button', { name: 'Update now' }).click(); await expect(bar(page)).toContainText(`Updated to version ${NEXT}`); await page.locator('#main h1').waitFor(); expect(await stored(page)).toEqual(before);
});

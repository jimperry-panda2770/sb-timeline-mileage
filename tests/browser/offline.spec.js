'use strict';
// Offline use, the service worker and installing.
const fs = require('node:fs'), { test, expect, FOLDER, stored, title, settle, go, tap, leg } = require('./site.js'), { simple, timeline, file } = require('../samples.js'), { offlineFiles } = require('../../scripts/project.js');

test('every file is kept on the device, in this app’s own folder', async ({ page, site }) => {
  await site.open(page); await site.ready(page); const state = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready, kept = {}; for (const n of await caches.keys()) kept[n] = (await (await caches.open(n)).keys()).map(q => new URL(q.url).pathname).sort(); return { scope: new URL(r.scope).pathname, kept }; });
  const at = f => `/${FOLDER}/${f === './' ? '' : f}`; expect(state.scope).toBe(at('./')); expect(state.kept).toEqual({ [`timeline-mileage-${site.app.version}`]: offlineFiles(fs.readFileSync(`${site.root}/sw.js`, 'utf8')).map(at).sort() });
});
test('without a signal it opens, saves, imports and shows every screen', async ({ page, context, site }) => {
  await site.open(page); await site.ready(page); await context.setOffline(true); await page.reload(); await go(page, 'Trips'); await leg(page, 'Home → Birch, Dec 10').getByRole('button', { name: 'Approve' }).click(); await settle(page); await page.reload(); for (const [t, h] of [['Places', 'Places'], ['Trips', 'Trip review'], ['Reports', 'Create report'], ['Settings', 'Settings'], ['Home', 'Home']]) { await go(page, t); await expect(title(page)).toHaveText(h); }
  await page.locator('#main [data-f=import]').setInputFiles(file(timeline(simple('2026-12-15')))); await settle(page); const s = await stored(page); expect(s.imports).toHaveLength(2); expect(s.trips.filter(t => t.date === '2026-12-15')).toHaveLength(2); expect(s.trips.filter(t => t.status === 'confirmed')).toHaveLength(3);
  for (const name of ['Help', 'What’s new', 'Share this app', 'Put it on your phone', 'Feedback and rating', 'About this app']) { await page.locator('nav button', { hasText: 'More' }).click(); await tap(page, name, false); await expect(page.locator('dialog[open] h2').last()).toHaveText(name === 'Feedback and rating' ? 'Feedback' : name); while (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape'); }
  const second = await context.newPage(); await second.goto(`${site.url}?from=home`); await expect(second.locator('#main h1')).toHaveText('Home');
});

test('Chromium says the app can be installed', async ({ page, context, site }) => {
  await site.open(page); await site.ready(page); const tools = await context.newCDPSession(page), { errors, data: text } = await tools.send('Page.getAppManifest'); expect(errors).toEqual([]); expect(JSON.parse(text).name).toBe('Timeline Mileage');
  const { installabilityErrors } = await tools.send('Page.getInstallabilityErrors'); expect(installabilityErrors.map(e => e.errorId).filter(id => id !== 'in-incognito')).toEqual([]); // tests always run in a private window
});

test('nothing is loaded from outside the app’s folder', async ({ page, site }) => { const asked = []; page.on('request', r => { if (r.url().startsWith('http')) asked.push(new URL(r.url()).pathname); }); await site.open(page); await site.ready(page); expect(asked.length).toBeGreaterThan(5); expect(asked.filter(p => !p.startsWith(`/${FOLDER}/`))).toEqual([]); });

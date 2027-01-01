'use strict';
/* Gives every test its own copy of the app, on its own address, in a folder like GitHub Pages uses.
   The copy can be changed while the app is open, which is how a published update looks to a phone. */
const base = require('@playwright/test'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { serve } = require('../../scripts/serve.js'), { readApp } = require('../../scripts/project.js');
const ROOT = path.join(__dirname, '..', '..'), APP = readApp(ROOT), FOLDER = 'sb-timeline-mileage', DB = 'timeline-mileage-db', STORES = ['imports', 'dests', 'exc', 'trips', 'reports', 'audit', 'meta', 'legacy'];
const { NOON, saved: data } = require('../samples.js');
const { expect } = base;
const SKIP = /^(node_modules|\.git|test-results|playwright-report|docs)([\\/]|$)/;

// Puts records straight into the app's database, or reads all of them. It runs in the page.
const fill = (page, stores, version = 4) => page.evaluate(([name, v, all, d]) => new Promise((ok, no) => { const q = indexedDB.open(name, v); q.onupgradeneeded = () => { for (const s of all) if (!q.result.objectStoreNames.contains(s) && (v > 3 || d[s])) q.result.createObjectStore(s, { keyPath: 'id' }); }; q.onerror = () => no(q.error); q.onsuccess = () => { const db = q.result, tx = db.transaction([...db.objectStoreNames], 'readwrite'); for (const s of db.objectStoreNames) { tx.objectStore(s).clear(); for (const r of d[s] || []) tx.objectStore(s).put(r); } tx.oncomplete = () => { db.close(); ok(); }; tx.onerror = () => no(tx.error); }; }), [DB, version, STORES, stores]);
const stored = page => page.evaluate(name => new Promise((ok, no) => { const q = indexedDB.open(name); q.onerror = () => no(q.error); q.onsuccess = () => { const db = q.result, out = {}, names = [...db.objectStoreNames], tx = db.transaction(names); for (const s of names) tx.objectStore(s).getAll().onsuccess = e => { out[s] = e.target.result; }; tx.oncomplete = () => { db.close(); ok(out); }; }; }), DB);

const test = base.test.extend({
  // Every page is watched for errors and blocked content. A test that expects some can empty the list.
  errors: [async ({ context }, use) => {
    const errors = [];
    const watch = page => { page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); };
    context.on('page', watch);
    await use(errors);
    base.expect(errors, 'errors in the page').toEqual([]);
  }, { auto: true }],

  site: async ({ context, errors }, use) => {
    void errors;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-site-')), broken = new Set(), outside = [];
    fs.cpSync(ROOT, root, { recursive: true, filter: from => !SKIP.test(path.relative(ROOT, from)) });
    const server = await serve({ getRoot: () => root, folder: FOLDER, answer: name => (broken.has(name) ? 500 : 0) });
    // Nothing in a test may reach the internet. Any attempt is written down.
    // The app's own security policy stops outside requests too, and a blocked one shows up as an error.
    await context.route(url => url.origin !== new URL(server.url).origin && /^https?:/.test(url.href), route => { outside.push({ url: route.request().url(), body: route.request().postData() }); return route.abort(); });

    const site = {
      url: server.url, root, broken, outside, app: APP,
      edit(name, from, to) { const file = path.join(root, name), text = fs.readFileSync(file, 'utf8'), next = text.replace(from, to); if (next === text) throw new Error(`Nothing changed in ${name}`); fs.writeFileSync(file, next); },
      // Publishes a new version, the way a release would.
      publish(version, main = 'Something new.') {
        site.edit('version.js', /\n {2}version: '[^']+'/, `\n  version: '${version}'`);
        site.edit('version.js', 'notes: [', `notes: [\n    { version: '${version}', date: 'January 1, 2027', main: '${main}', items: ['${main}'] },`);
      },
      // Opens the app at a fixed day and time, with what was already saved. Use null for a brand new device.
      // more: other things already on the device. The walkthrough and this version are marked as seen, unless a test wants it.
      async open(page, start = data(), { more = {}, tour = false, dbVersion = 4 } = {}) {
        await page.clock.install({ time: new Date(NOON) }); await page.goto(`${server.url}icon-192.png`);
        await page.evaluate(m => { for (const [n, v] of Object.entries(m)) localStorage.setItem(n, v); }, { ...(tour ? {} : { 'tm.tour': '1', 'timeline-mileage.version': JSON.stringify(APP.version) }), ...more });
        if (start) await fill(page, start, dbVersion); await page.goto(server.url); await page.locator('#main h1, #main .bad').first().waitFor(); await page.waitForTimeout(80);
      },
      // Waits until the app is saved on the device and in charge of its own page.
      ready: page => page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise(done => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true })); }),
      db: DB
    };
    await use(site);
    base.expect(outside, 'requests to other websites').toEqual([]);
    await server.close(); fs.rmSync(root, { recursive: true, force: true });
  }
});

const everything = page => page.evaluate(() => ({ ...localStorage }));
// The app has two kinds of windows on top: the shared one, and its own for setup and the walkthrough.
const sheet = page => page.locator('dialog#ksheet'), feed = page => page.locator('dialog#kfeed'), wizard = page => page.locator('dialog#sheet'), toast = page => page.locator('#toast'), busy = page => page.locator('dialog.working'), title = page => page.locator('#main h1');
// The final message covers the screen for a moment. This closes it, the way waiting would.
const settle = async page => { await page.waitForTimeout(60); await expect(busy(page).and(page.locator('[data-look=on][open]'))).toHaveCount(0, { timeout: 20_000 }); await expect(page.locator('#busy')).toBeHidden({ timeout: 20_000 }); await page.evaluate(() => { if (!Working.on) Working.off(); }); await page.waitForTimeout(30); };
// The app asks with the browser's own questions. This answers them, and gives back what was asked. Without an answer, it says yes.
const answers = (page, ...list) => { const asked = []; page.removeAllListeners('dialog'); page.on('dialog', async d => { asked.push(d.message()); const a = list.length ? list.shift() : true; if (a === false) await d.dismiss(); else await d.accept(a === true ? undefined : a); }); return asked; };
const go = async (page, tab) => { if (tab === 'Settings') { await page.locator('nav button', { hasText: 'More' }).click(); await sheet(page).getByRole('button', { name: /^Settings/ }).click(); } else await page.locator('nav button', { hasText: tab }).click(); await settle(page); };
// Opens one of the screens under Settings.
const setting = async (page, name) => { await go(page, 'Settings'); await page.locator('#main .ln', { hasText: name }).click(); await settle(page); };
const tap = async (page, name, exact = true) => { const box = await sheet(page).isVisible() ? sheet(page) : await wizard(page).isVisible() ? wizard(page) : page.locator('#main'); await box.getByRole('button', { name, exact }).first().click(); await settle(page); };
const card = (page, text) => page.locator('#main .card', { hasText: text });
const leg = (page, text) => page.locator('#main article', { has: page.locator('h2', { hasText: text }) });

// Answers from outside services, made up here. Nothing in a test reaches the real ones.
const answer = async (page, address, reply) => { const got = []; await page.context().route(`${address}**`, route => { got.push({ url: route.request().url(), body: route.request().postData() }); const r = reply(got.length); return r === 'offline' ? route.abort() : route.fulfill({ json: r, headers: { 'Access-Control-Allow-Origin': '*' } }); }); return got; };

module.exports = { test, expect, APP, FOLDER, DB, STORES, fill, stored, everything, sheet, feed, wizard, toast, busy, title, settle, answers, go, setting, tap, card, leg, answer };

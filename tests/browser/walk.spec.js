'use strict';
// Show me around: the title and buttons on one line, Back and Next that stay put, and that it shows once by itself.
const { test, expect, sheet, feed, wizard, title, settle, stored, everything } = require('./site.js'), { saved, LOOK } = require('../samples.js');
const head = page => sheet(page).locator('.step h3'), foot = (page, name) => sheet(page).locator('.foot').getByRole('button', { name, exact: true }), spots = page => sheet(page).locator('.foot').evaluate(f => [...f.children].map(e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width].map(Math.round); }));
const around = async page => { await page.locator('header [data-act=help]').click(); await sheet(page).getByRole('button', { name: 'Show me around' }).click(); };

test('every step, with Back and Next staying put, and nothing offered when the app is set up', async ({ page, site }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await site.open(page, saved()); await around(page); const was = await spots(page);
  for (let i = 1; i < 5; i++) { expect(await spots(page), `step ${i}`).toEqual(was); await expect(sheet(page).locator('.foot p')).toHaveText(`${i} of 5`); await foot(page, 'Next').click(); }
  await expect(sheet(page).getByRole('button', { name: 'Set up the app' })).toHaveCount(0); await foot(page, 'Back').click(); expect(await spots(page)).toEqual(was); await foot(page, 'Next').click(); await foot(page, 'Finish').click(); await expect(sheet(page)).toBeHidden();
});
test('a new person sees it once, however it is closed, and the last step leads to setup', async ({ page, site }) => {
  await site.open(page, null, { tour: true }); await expect(head(page)).toHaveText('Mileage reports without the logbook'); expect((await everything(page))['tm.tour']).toBeUndefined(); await sheet(page).locator('.bar').getByRole('button', { name: 'Close' }).click(); await expect.poll(async () => (await everything(page))['tm.tour']).toBe('1');
  await page.reload(); await expect(title(page)).toHaveText('Home'); await settle(page); await expect(sheet(page)).toBeHidden(); await around(page); for (let i = 0; i < 4; i++) await foot(page, 'Next').click(); await sheet(page).getByRole('button', { name: 'Set up the app' }).click(); await expect(wizard(page).locator('h2')).toHaveText('Import your Timeline'); await expect(sheet(page)).toBeHidden();
});
test('the words of a step look like ordinary words, not like the setup window’s step count', async ({ page, site }) => {
  await site.open(page, saved()); await around(page); const look = where => sheet(page).locator(where).first().evaluate(e => { const s = getComputedStyle(e); return [s.color, s.fontWeight]; }); const [color] = await look('.foot p'); expect(await look('.step p')).toEqual([color, '400']);
});
test('it changes nothing that is saved', async ({ page, site }) => {
  await site.open(page, saved()); const was = await stored(page); await around(page); for (let i = 0; i < 4; i++) await foot(page, 'Next').click(); await foot(page, 'Finish').click(); await settle(page); expect(await stored(page)).toEqual(was);
});
test('feedback opens over a step without losing it', async ({ page, site }) => {
  await site.open(page, saved()); await around(page); await foot(page, 'Next').click(); await sheet(page).getByRole('button', { name: 'Feedback' }).click(); await expect(feed(page)).toBeVisible(); await feed(page).getByRole('button', { name: 'Cancel' }).click(); await expect(head(page)).toHaveText('Import your Timeline');
});
for (const width of [320, 360, 390]) for (const text of ['normal', 'large', 'xl', 'xxl']) test(`the title and top buttons are on one line, ${width} wide, ${text} words`, async ({ page, site }) => {
  await page.addInitScript(() => { self.speechSynthesis.getVoices = () => [{ localService: true, lang: 'en-US', name: 'Made up' }]; }); // as on a phone with its own voice
  await page.setViewportSize({ width, height: 700 }); await site.open(page, saved(), { more: { 'timeline-mileage.look': JSON.stringify({ ...LOOK, text }) } }); await around(page);
  const bar = await sheet(page).locator('.bar').evaluate(b => { const t = b.querySelector('h2'), words = document.createRange(); words.selectNodeContents(t); const r = [...b.querySelectorAll('button')].filter(e => e.getClientRects().length).map(e => e.getBoundingClientRect()); return { text: document.documentElement.dataset.text, lines: words.getClientRects().length, cut: t.scrollWidth > t.clientWidth, buttons: r.length, rows: new Set(r.map(x => Math.round(x.top))).size, small: r.some(x => x.width < 44 || x.height < 44), inside: r.every(x => x.right <= innerWidth) }; });
  expect(bar).toEqual({ text, lines: 1, cut: false, buttons: 3, rows: 1, small: false, inside: true }); await expect(head(page)).toBeInViewport({ ratio: 1 }); await expect(foot(page, 'Next')).toBeInViewport({ ratio: 1 });
});

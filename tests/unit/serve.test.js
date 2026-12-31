'use strict';
// The local preview has to act like GitHub Pages, or the browser tests would prove nothing.
const test = require('node:test'), assert = require('node:assert/strict'), http = require('node:http');
const { ROOT } = require('./helpers.js'), { serve } = require('../../scripts/serve.js');

const get = (url, raw) => new Promise((done, fail) => { const { hostname, port, pathname } = new URL(url); http.get({ hostname, port, path: raw ?? pathname }, r => { r.resume(); done(r); }).on('error', fail); });

test('the preview serves the app only inside its folder', async t => {
  const site = await serve({ getRoot: () => ROOT, folder: 'example-app' }); t.after(() => site.close()); const top = new URL('/', site.url).href;
  assert.equal((await get(site.url)).statusCode, 200); assert.equal((await get(`${site.url}manifest.webmanifest`)).headers['content-type'], 'application/manifest+json');
  assert.equal((await get(top)).statusCode, 404); assert.equal((await get(`${top}app.js`)).statusCode, 404); assert.equal((await get(`${top}example-app`)).statusCode, 301);
  assert.equal((await get(site.url, '/example-app/..%2f..%2f..%2fetc/passwd')).statusCode, 404); assert.equal((await get(site.url, '/example-app/../package.json')).statusCode, 404);
});

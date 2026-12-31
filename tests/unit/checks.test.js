'use strict';
// A check that never fails is useless. These tests break a copy of the app on purpose, one thing at a time.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { ROOT } = require('./helpers.js'), { checkPwa, higher } = require('../../scripts/check-pwa.js'), { checkProduction } = require('../../scripts/check-production.js'), { checkKit } = require('../../scripts/check-kit.js'), { readApp, repoName } = require('../../scripts/project.js');

const REPO = readApp(ROOT).url.split('/').filter(Boolean).pop(); // this app's own folder name
const SKIP = /(^|[\\/])(node_modules|\.git|test-results|playwright-report)([\\/]|$)/;
function copy(t) { const to = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-check-')); t.after(() => fs.rmSync(to, { recursive: true, force: true })); fs.cpSync(ROOT, to, { recursive: true, filter: from => !SKIP.test(path.relative(ROOT, from)) }); return to; }
function edit(root, name, from, to) { const file = path.join(root, name), text = fs.readFileSync(file, 'utf8'), next = text.replace(from, to); assert.notEqual(next, text, `the test changed ${name}`); fs.writeFileSync(file, next); }

test('this app passes every check', () => {
  assert.deepEqual(checkPwa(ROOT, { repo: REPO, base: '' }).problems, []); assert.deepEqual(checkProduction(ROOT, { repo: REPO }).problems, []);
});

const BREAKS = {
  'a manifest that isn’t JSON': [r => edit(r, 'manifest.webmanifest', '{', '{,'), /valid JSON/],
  'a missing manifest field': [r => edit(r, 'manifest.webmanifest', '"short_name"', '"shortname"'), /has short_name/],
  'an id shared with every other app': [r => edit(r, 'manifest.webmanifest', /"id":"[^"]+"/, '"id": "./"'), /id matches the repository/],
  'an address that only works at the top': [r => edit(r, 'manifest.webmanifest', '"start_url":"./"', '"start_url":"/"'), /works in a folder/],
  'a missing icon': [r => fs.rmSync(path.join(r, 'icon-192.png')), /Icon icon-192\.png exists/],
  'an icon of the wrong size': [r => fs.copyFileSync(path.join(r, 'icon-192.png'), path.join(r, 'icon-512.png')), /really 512x512/],
  'no maskable icon': [r => edit(r, 'manifest.webmanifest', '"any maskable"', '"any"'), /maskable/],
  'a file missing from the offline list': [r => edit(r, 'sw.js', "'app.js', ", ''), /kept offline: add app\.js/],
  'an offline file that doesn’t exist': [r => edit(r, 'sw.js', "'app.js'", "'app.js', 'gone.js'"), /offline file exists: gone\.js/],
  'capital letters that GitHub Pages won’t match': [r => edit(r, 'index.html', 'src=app.js', 'src=App.js'), /page uses exists: App\.js/],
  'a page address that starts with a slash': [r => edit(r, 'index.html', 'src=app.js', 'src=/app.js'), /starts with "\/"/],
  'an offline copy with a fixed name': [r => edit(r, 'sw.js', 'PREFIX + APP.version', "PREFIX + '1'"), /named after the version/],
  'removing other apps’ copies': [r => edit(r, 'sw.js', 'k.startsWith(PREFIX) && ', ''), /own old copies/],
  'names that don’t match the app': [r => edit(r, 'sw.js', "PREFIX = APP.id + '-'", "PREFIX = 'chores-'"), /own old copies/],
  'an update that doesn’t wait': [r => edit(r, 'sw.js', "self.addEventListener('install', e => ", "self.addEventListener('install', e => self.skipWaiting() && 0 || "), /waits for a yes/],
  'a new version built from old files': [r => edit(r, 'sw.js', ", { cache: 'reload' }", ''), /reuses the browser/],
  'no service worker registration': [r => edit(r, 'kit.js', "register('sw.js'", "register('/sw.js'"), /registers sw\.js/],
  'a version that doesn’t match the changelog': [r => edit(r, 'CHANGELOG.md', /## \[\d+\.\d+\.\d+\]/, '## [0.0.9]'), /same version/],
  'a new version without a note': [r => edit(r, 'version.js', /\n {2}version: '[^']+'/, "\n  version: '99.0.0'"), /newest note/],
  'a function in version.js': [r => edit(r, 'version.js', 'self.APP = {', 'self.APP = {\n  context: () => 1,'), /no functions/],
  'no content security policy': [r => edit(r, 'index.html', 'Content-Security-Policy', 'X-Nothing'), /has a content security policy/],
  'a policy that allows code in the page': [r => edit(r, 'index.html', "script-src 'self'", "script-src 'self' 'unsafe-inline'"), /unsafe/],
  'an outside address nobody approved': [r => edit(r, 'index.html', "connect-src 'self'", "connect-src 'self' https://tracker.example"), /Outside addresses/],
  'feedback that the policy would block': [r => edit(r, 'version.js', 'https://script.google.com/', 'https://other.example/'), /Feedback can reach/],
  'another place that code may come from': [r => edit(r, 'index.html', "script-src 'self'", "script-src 'self' 'unsafe-hashes'"), /only from the places/],
  'a page people can’t zoom': [r => edit(r, 'index.html', 'initial-scale=1', 'initial-scale=1,maximum-scale=1'), /zoom/],
  'no language': [r => edit(r, 'index.html', '<html lang=en>', '<html>'), /language/]
};
for (const [name, [breakIt, expected]] of Object.entries(BREAKS)) test(`the PWA check catches ${name}`, t => {
  const root = copy(t); breakIt(root); const { problems } = checkPwa(root, { repo: REPO, base: '' }); assert.match(problems.join('\n'), expected);
});

// Built in pieces, so this file doesn't look like it holds a secret.
const fakeKey = ['AI', 'za', 'B'.repeat(35)].join('');
const UNFINISHED = {
  'a key in any file': [r => fs.writeFileSync(path.join(r, 'docs-note.md'), `Key: ${fakeKey}`), /Google API key/],
  'a private file': [r => fs.writeFileSync(path.join(r, '.env'), 'X=1'), /private files/],
  'a leftover console.log': [r => edit(r, 'app.js', "'use strict';", "'use strict'; console.log(1);"), /console\.log/],
  'clearing storage that other apps share': [r => edit(r, 'app.js', "'use strict';", "'use strict'; localStorage.clear();"), /clears all storage/],
  'code written inside the page': [r => edit(r, 'index.html', '<main id=main', '<main onclick="go()" id=main'), /inside it/]
};
for (const [name, [breakIt, expected]] of Object.entries(UNFINISHED)) test(`the readiness check catches ${name}`, t => {
  const root = copy(t); breakIt(root);
  assert.match(checkProduction(root, { repo: REPO }).problems.join('\n'), expected);
});

test('changing the app without raising the version is caught', t => {
  const root = copy(t), git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'Start'); const base = git('rev-parse', 'HEAD').trim(), run = () => checkPwa(root, { repo: REPO, base }).problems.join('\n');
  assert.equal(run(), ''); fs.appendFileSync(path.join(root, 'README.md'), '\nMore words\n'); assert.equal(run(), '', 'documents don’t need a new version');
  fs.appendFileSync(path.join(root, 'app.js'), '\n// changed\n'); assert.match(run(), /version was raised/);
});

const LIST = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'kit-versions.json'), 'utf8'));
test('the older kit is allowed, but a shared file changed inside the app is caught', t => { const root = copy(t); const { problems, passed } = checkKit(root, { list: LIST }); assert.deepEqual(problems, []); assert.match(passed[0], /older kit/); fs.appendFileSync(path.join(root, 'kit.js'), '\n'); assert.deepEqual(checkKit(root, { list: LIST }).problems, [], 'the older kit is the app’s own'); for (const name of ['working.js', 'vote.js', 'vote.css']) { fs.appendFileSync(path.join(root, name), '\n'); assert.match(checkKit(root, { list: LIST }).problems.join('\n'), new RegExp(`${name.replace('.', '\\.')} is the shared one`)); } });
test('after the move, the old setting has to go, and without the setting an old kit fails', t => { const root = copy(t); assert.match(checkKit(root, { list: LIST, olderKit: false }).problems.join('\n'), /which version it is/); edit(root, 'kit.js', "const ACTIONS = {}", "const VERSION = '2.2.0', ACTIONS = {}"); assert.match(checkKit(root, { list: LIST }).problems.join('\n'), /take out olderKit/); });
test('versions are compared as numbers, not words', () => { assert.ok(higher('1.10.0', '1.9.9')); assert.ok(!higher('1.2.0', '1.2.0')); assert.ok(!higher('1.2.3', '2.0.0')); });
test('the repository name is found', () => { assert.ok(repoName(ROOT)); });

'use strict';
/* Checks the parts that make this an installable app that works offline.
   Run with: npm run check:pwa
   It only reads files. It never changes any. A failed check makes the command fail, so GitHub shows a red X. */
const fs = require('node:fs'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const FACTS = require('./app-facts.js');
const { allFiles, read, exists, readApp, repoName, offlineFiles, report } = require('./project.js');

const VERSION = /^\d+\.\d+\.\d+$/;

// Reads the true width and height from inside a PNG file.
function pngSize(file) {
  const bytes = fs.readFileSync(file);
  if (bytes.length < 24 || bytes.toString('latin1', 1, 4) !== 'PNG') return null;
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

function higher(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

// Attributes from every tag of one kind: <link rel="icon" href="a.png"> becomes { rel: 'icon', href: 'a.png' }
function tags(html, name) {
  return [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'gi'))].map(([, inside]) => Object.fromEntries([...inside.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)].map(m => [m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? ''])));
}

const hasFunction = x => typeof x === 'function' || (!!x && typeof x === 'object' && Object.values(x).some(hasFunction));

function policy(html) {
  const meta = tags(html, 'meta').find(m => m['http-equiv']?.toLowerCase() === 'content-security-policy');
  if (!meta) return null;
  return Object.fromEntries(meta.content.split(';').map(rule => rule.trim().split(/\s+/)).filter(rule => rule[0]).map(([name, ...values]) => [name, values]));
}

function checkPwa(root, { repo = repoName(root), base = process.env.CHECK_BASE } = {}) {
  const passed = [], problems = [];
  const check = (good, text, why) => { if (good) passed.push(text); else problems.push(why ? `${text}: ${why}` : text); return !!good; };

  for (const name of ['index.html', 'version.js', 'sw.js', 'manifest.webmanifest', 'CHANGELOG.md', '.nojekyll']) check(exists(root, name), `${name} exists`);
  if (problems.length) return { passed, problems };

  const html = read(root, 'index.html'), sw = read(root, 'sw.js'), changelog = read(root, 'CHANGELOG.md');
  let app, manifest;
  try { app = readApp(root); } catch (error) { problems.push(`version.js can be read by itself: ${error.message}`); }
  try { manifest = JSON.parse(read(root, 'manifest.webmanifest')); } catch (error) { problems.push(`manifest.webmanifest is valid JSON: ${error.message}`); }
  if (!app || !manifest) return { passed, problems };

  /* Version */
  const notes = Array.isArray(app.notes) ? app.notes : [], latest = notes[0]?.version;
  check(VERSION.test(app.version), 'The version has three numbers, such as 1.2.3', app.version);
  check(latest === app.version, 'The newest note in version.js is for this version', `the version is ${app.version}, the note is for ${latest}`);
  check(notes.length > 0 && notes.every(n => VERSION.test(n.version) && n.date && (n.main || !higher(n.version, FACTS.noMainUpTo)) && n.items?.length), 'Every note has a version, date, main line and items');
  check(notes.every((n, i) => !i || higher(notes[i - 1].version, n.version)), 'Notes are in order, newest first, with no repeats');
  const top = /^## \[?(\d+\.\d+\.\d+)\]?/m.exec(changelog)?.[1];
  check(top === app.version, 'CHANGELOG.md starts with the same version as version.js', `CHANGELOG.md has ${top}, version.js has ${app.version}`);

  check(!hasFunction(app), 'version.js has no functions', 'sw.js has to send it to the page, and functions can’t be sent. Put them in the app’s own file, such as APP.context = () => …');

  /* Manifest */
  for (const field of ['id', 'name', 'short_name', 'start_url', 'scope', 'display', 'background_color', 'theme_color', 'icons']) check(manifest[field], `The manifest has ${field}`);
  check(manifest.id === `/${repo}/`, 'The manifest id matches the repository', `it is "${manifest.id}" and should be "/${repo}/". All our apps share one web address, so each needs its own`);
  check(manifest.start_url === './' && manifest.scope === './', 'start_url and scope are "./", so the app works in a folder');
  check(['standalone', 'fullscreen', 'minimal-ui'].includes(manifest.display), 'display opens the app in its own window');
  check(manifest.name === app.name, 'The name is the same in the manifest and version.js', `"${manifest.name}" and "${app.name}"`);
  check(app.url?.startsWith('https://') && app.url.endsWith(`/${repo}/`), 'The address in version.js ends with the repository name', app.url);

  /* Icons */
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  for (const icon of icons) {
    if (!check(typeof icon.src === 'string' && exists(root, icon.src), `Icon ${icon.src} exists`)) continue;
    if (icon.src.endsWith('.png')) { const size = pngSize(path.join(root, icon.src)); check(size === icon.sizes, `Icon ${icon.src} is really ${icon.sizes}`, `it is ${size}`); }
    check(!!icon.type, `Icon ${icon.src} has a type`);
  }
  const has = (size, purpose) => icons.some(i => i.sizes === size && (i.purpose || 'any').split(' ').includes(purpose));
  check(has('192x192', 'any'), 'There is a 192 icon'); check(has('512x512', 'any'), 'There is a 512 icon');
  check(icons.some(i => (i.purpose || '').split(' ').includes('maskable')), 'There is a maskable icon');

  /* Page */
  const metas = tags(html, 'meta'), links = tags(html, 'link'), scripts = tags(html, 'script');
  const meta = name => metas.find(m => m.name === name || m.property === name)?.content;
  check(/<html[^>]*\slang=/i.test(html), 'The page says which language it is in');
  check(metas.some(m => m.charset?.toLowerCase() === 'utf-8'), 'The page is marked as UTF-8');
  check(/<title>[^<]+<\/title>/i.test(html), 'The page has a title');
  const viewport = meta('viewport') || '';
  check(viewport.includes('width=device-width'), 'The page fits a phone screen (viewport)');
  check(!/user-scalable\s*=\s*(no|0)|maximum-scale/.test(viewport), 'People can zoom in');
  for (const name of ['description', 'theme-color', 'og:title', 'og:image']) check(meta(name), `The page has ${name}`);
  check(meta('theme-color') === manifest.theme_color, 'theme-color is the same in the page and the manifest');
  check(meta('og:url') === undefined || meta('og:url') === app.url, 'og:url is the same as the address in version.js');
  check(links.some(l => l.rel === 'manifest' && l.href === 'manifest.webmanifest'), 'The page links to the manifest');
  const touch = links.find(l => l.rel === 'apple-touch-icon')?.href;
  check(touch && exists(root, touch) && pngSize(path.join(root, touch)) === (FACTS.touchIcon || '180x180'), `The page has a ${(FACTS.touchIcon || '180x180').split('x')[0]} icon for iPhones`);

  /* Files the page uses */
  const local = [...links.filter(l => l.href).map(l => l.href), ...scripts.filter(s => 'src' in s).map(s => s.src), ...tags(html, 'img').map(i => i.src)].filter(u => u && !/^(data:|https?:)/.test(u));
  check(local.every(u => !u.startsWith('/')), 'No file address starts with "/", which breaks in a folder', local.filter(u => u.startsWith('/')).join(', '));
  const names = local.map(u => u.replace(/^\.?\//, '').replace(/[?#].*$/, '')), lost = names.filter(n => !exists(root, n));
  check(!lost.length, 'Every file the page uses exists', lost.join(', '));
  const css = names.filter(n => n.endsWith('.css') && exists(root, n)), cssLost = [], cssUses = [];
  const looks = [...css.map(n => [n, read(root, n)]), ['index.html', [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).join('\n')]];
  for (const [sheet, text] of looks) for (const [, address] of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) if (!/^(data:|#)/.test(address)) { cssUses.push(address); if (/^(https?:|\/)/.test(address) || !exists(root, address)) cssLost.push(`${sheet}: ${address}`); }
  check(!cssLost.length, 'Every file the styles use exists', cssLost.join(', '));

  /* Service worker */
  const own = names.filter(n => n.endsWith('.js') && exists(root, n)).map(n => read(root, n)).join('\n');
  check(/\b(serviceWorker|SW)\.register\(\s*['"](\.\/)?sw\.js['"]/.test(own), 'The app registers sw.js, with an address that works in a folder');
  check(/updateViaCache:\s*'none'/.test(own), 'The browser always checks for a new sw.js and version.js');
  check(/importScripts\(\s*'version\.js'\s*\)/.test(sw) && /CACHE\s*=[^;]*APP\.version/.test(sw), 'The offline copy is named after the version');
  check((/PREFIX\s*=\s*APP\.id/.test(sw) || (FACTS.prefix === `${app.id}-` && sw.includes(`PREFIX='${FACTS.prefix}'`))) && /startsWith\(PREFIX\)[^;]{0,120}caches\.delete/.test(sw), 'Only this app’s own old copies are removed');
  const install = /addEventListener\('install'([\s\S]*?)(?=self\.addEventListener|$)/.exec(sw)?.[1] ?? '';
  check(install && !/skipWaiting/.test(install) && /===\s*'update'\)\s*self\.skipWaiting/.test(sw), 'An update waits for a yes');
  check(/new Request\([^)]*cache:\s*'reload'/.test(install), 'A new version never reuses the browser’s old files');
  const offline = offlineFiles(sw);
  if (check(offline?.length, 'sw.js has a list of offline files called FILES')) {
    const missing = offline.filter(f => f !== './' && !exists(root, f));
    check(!missing.length, 'Every offline file exists', missing.join(', '));
    check(new Set(offline).size === offline.length, 'No offline file is listed twice');
    check(offline.includes('./') && offline.includes('index.html'), 'The first page is kept offline');
    const needed = [...names, ...cssUses, ...icons.map(i => i.src)], forgot = [...new Set(needed)].filter(n => !offline.includes(n) && !FACTS.notOffline.includes(n));
    check(!forgot.length, 'Everything the app uses is kept offline', `add ${forgot.join(', ')} to FILES in sw.js`);
    check(!offline.some(f => /^(tests|scripts|docs|\.)\w/.test(f)), 'No testing files are sent to people');
  }

  /* Content security policy */
  const rules = policy(html);
  if (check(rules, 'The page has a content security policy')) {
    const every = Object.values(rules).flat();
    check(rules['default-src']?.join() === "'none'", 'Everything is blocked unless it is allowed');
    const strict = Object.entries(rules).flatMap(([name, values]) => values.filter(v => !(name === 'style-src' && v === "'unsafe-inline'" && FACTS.inlineStyles)));
    check(!strict.some(v => ["'unsafe-inline'", "'unsafe-eval'", '*', 'http:', 'https:'].includes(v) || v.includes('*')), 'The policy has no unsafe or catch-all rules');
    check(rules['script-src']?.join() === FACTS.scripts.join(), 'Scripts are allowed only from the places in scripts/app-facts.js', rules['script-src']?.join(' '));
    check(rules['base-uri']?.join() === "'none'" && rules['form-action']?.join() === "'none'", 'Page addresses and forms can’t be redirected');
    const origin = address => { try { return new URL(address).origin; } catch { return address; } };
    const allowed = [...new Set(every.filter(v => /^\w+:\/\//.test(v)).map(origin))].sort(), stated = [...new Set(FACTS.hosts.map(origin))].sort();
    check(allowed.join() === stated.join(), 'Outside addresses in the policy match "hosts" in scripts/app-facts.js', `the policy has [${allowed}], app-facts.js has [${stated}]`);
    check(!app.inbox || (rules['connect-src'] || []).map(origin).includes(origin(app.inbox)), 'Feedback can reach its address');
    const policyAt = html.search(/content-security-policy/i), first = html.search(/<(script|link|style)\b/i);
    check(first < 0 || policyAt < first, 'The policy comes before anything it protects');
  }

  /* A changed app needs a new version, or phones never see the change. Runs on pull requests. */
  if (base && offline) {
    const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    let before = null; try { before = git('show', `${base}:version.js`); } catch { /* main has no app yet */ }
    const old = /version:\s*'(\d+\.\d+\.\d+)'/.exec(before || '')?.[1];
    if (old) {
      const changed = git('diff', '--name-only', base, '--').split('\n').filter(f => f === 'sw.js' || offline.includes(f));
      check(!changed.length || higher(app.version, old), 'The version was raised, because the app changed', `raise it above ${old}. Changed: ${changed.join(', ')}`);
    } else passed.push('No earlier version on main to compare with');
  }
  return { passed, problems };
}

module.exports = { checkPwa, tags, policy, higher, allFiles };

if (require.main === module) {
  const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
  report('PWA checks', checkPwa(root));
}

'use strict';
/* Checks that an app's copy of the shared kit is exactly the one from PWA-Template.
   npm run check:kit              compares the files with the list in scripts/kit-versions.json
   npm run check:kit -- --online  also asks the template on GitHub whether that list is real. The workflow does this.
   npm run check:kit -- ../app    checks another folder, with this copy's list
   olderKit in scripts/app-facts.js: the app hasn't moved to the shared kit yet
   npm run kit:seal               only in PWA-Template: records a new kit version after raising VERSION in kit.js */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { exists, read, repoName, report } = require('./project.js'), FACTS = require('./app-facts.js');

const TEMPLATE = 'PWA-Template', LIST = 'scripts/kit-versions.json';
const SOURCE = `https://raw.githubusercontent.com/jimperry-panda2770/${TEMPLATE}/main/${LIST}`;
const FILES = ['kit.js', 'kit.css', 'working.js', 'working.css', 'saves.js', 'beta.js', 'back.js', 'back.css', 'vote.js', 'vote.css', 'snapshot.js'];
const TOGETHER = ['kit.js', 'kit.css', 'working.js', 'working.css']; // an app may leave out the others
const PAIRS = [['back.js', 'back.css'], ['vote.js', 'vote.css']]; // each pair goes together, and works without kit.js

// Windows may change the line endings when it copies a repository. That isn't an edit.
const fingerprint = (root, name) => crypto.createHash('sha256').update(read(root, name).replace(/\r\n/g, '\n')).digest('hex');
const versionOf = root => /const VERSION = '(\d+\.\d+\.\d+)'/.exec(read(root, 'kit.js'))?.[1];
const newest = list => Object.keys(list).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop();
const same = (a, b) => JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b || {}).sort());

/* list: the kit versions this copy knows. official: the template's own list from GitHub, when it was asked.
   before: the list on main, so that a released version can never be changed. */
function checkKit(root, { list, official, before, olderKit = FACTS.olderKit } = {}) {
  const passed = [], problems = [];
  const check = (good, text, why) => { if (good) passed.push(text); else problems.push(why ? `${text}: ${why}` : text); return !!good; };
  for (const [script, looks] of PAIRS) if (exists(root, script) !== exists(root, looks)) problems.push(`${script} and ${looks} go together. One is missing`);
  // Without a kit version to go by, a file has to match one from any version.
  const known = name => Object.values(list || {}).some(files => files[name] === fingerprint(root, name)), alone = name => check(known(name), `${name} is the shared one`, 'it was changed here. Copy it again from PWA-Template');
  if (!exists(root, 'kit.js')) { passed.push('This app doesn’t use the shared kit'); for (const name of PAIRS.flat()) if (exists(root, name)) alone(name); return { passed, problems }; }
  const version = versionOf(root);
  // An app that hasn't moved yet keeps its own kit.js and kit.css. Its other shared files still have to match.
  if (olderKit && !version) { passed.push('This app still has its older kit. It hasn’t moved to the shared one yet'); for (const name of FILES) if (exists(root, name) && !name.startsWith('kit.')) alone(name); return { passed, problems }; }
  check(!olderKit, 'scripts/app-facts.js says which kit this app has', 'it moved to the shared kit, so take out olderKit');
  if (!check(version, 'kit.js says which version it is', 'it looks like an older kit from before the shared one')) return { passed, problems };
  if (!check(list?.[version], `Kit ${version} is a version the template made`, 'raise VERSION only in PWA-Template')) return { passed, problems };
  for (const name of FILES) {
    if (!exists(root, name)) { if (TOGETHER.includes(name)) problems.push(`${name} is missing. It goes with kit.js`); continue; }
    if (!list[version][name]) { alone(name); continue; } // newer than this kit
    check(fingerprint(root, name) === list[version][name], `${name} is the shared one`, `it was changed here, or is from another kit version. Copy it again from PWA-Template, and move the change to APP settings or the app’s own files`);
  }
  if (official) {
    if (check(official[version], `The template on GitHub has kit ${version}`)) check(same(official[version], list[version]), 'The list of kit versions is the real one', `copy ${LIST} again from PWA-Template`);
    if (newest(official) !== version) passed.push(`A newer kit is ready: ${newest(official)}. This app has ${version}`);
  }
  if (before) for (const old of Object.keys(before)) check(same(before[old], list[old]), `Released kit ${old} was not changed`, 'raise VERSION in kit.js instead, then run npm run kit:seal');
  return { passed, problems };
}

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
// The list as it is on main, or null when there isn't one yet.
function listOn(root, base) { try { return parse(execFileSync('git', ['-C', root, 'show', `${base}:${LIST}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); } catch { return null; } }

function seal(root, { repo = repoName(root), base = 'origin/main' } = {}) {
  if (repo !== TEMPLATE) throw new Error(`Only ${TEMPLATE} can record a kit version. Change the kit there, then copy it here.`);
  const version = versionOf(root), list = exists(root, LIST) ? JSON.parse(read(root, LIST)) : {}, entry = Object.fromEntries(FILES.map(name => [name, fingerprint(root, name)]));
  if (listOn(root, base)?.[version] && !same(listOn(root, base)[version], entry)) throw new Error(`Kit ${version} is already released. Raise VERSION in kit.js first.`);
  list[version] = entry; fs.writeFileSync(path.join(root, LIST), `${JSON.stringify(list, null, 2)}\n`); return version;
}

module.exports = { checkKit, seal, FILES };

if (require.main === module) (async () => {
  const here = path.join(__dirname, '..'), words = process.argv.slice(2), root = path.resolve(words.find(w => !w.startsWith('--')) || here);
  if (words.includes('--seal')) { try { console.log(`Kit ${seal(here)} is recorded.`); } catch (error) { console.error(error.message); process.exitCode = 1; } return; }
  const list = JSON.parse(read(here, LIST)), template = repoName(root) === TEMPLATE; let official = null;
  if (words.includes('--online') && !template) {
    try { const reply = await fetch(SOURCE, { signal: AbortSignal.timeout(20000) }); if (!reply.ok) throw new Error(`GitHub answered ${reply.status}`); official = await reply.json(); }
    catch (error) { console.log(`Note: the template couldn’t be asked (${error.message}), so only this copy’s own list was used.`); }
  }
  report('Shared kit', checkKit(root, { list, official, before: template ? listOn(root, process.env.CHECK_BASE || 'origin/main') : null }));
})();

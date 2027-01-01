'use strict';
/* Says which of Jim's standards this app doesn't have yet. It warns, and never stops a merge because one is missing.
   npm run check:standards              this app
   npm run check:standards -- --online  also asks the template on GitHub for newer standards. The workflow does this.
   npm run check:standards -- ../app    another folder, with this copy's list
   The list is scripts/standards.json, the same in every app. This app's answers are in scripts/standards-here.json:
     "yes", "not yet: why" or "not here: why". docs/standards.md explains both. */
const fs = require('node:fs'), path = require('node:path');
const { exists, read, readApp, repoName, report } = require('./project.js');

const TEMPLATE = 'PWA-Template', LIST = 'scripts/standards.json', HERE = 'scripts/standards-here.json';
const SOURCE = `https://raw.githubusercontent.com/jimperry-panda2770/${TEMPLATE}/main/${LIST}`;
const LONGEST = 15; // letters in a walkthrough's title
const ANSWER = /^(yes|not yet|not here)(?:: (\S.*))?$/s;

/* What the code can show. "true" means that the part is there, not that it works well: that is what the tests are for.
   Anything without a line here has to be looked at by a person. */
const LOOKS = {
  back: a => a.loads('back.js') && /\bBack\.start\(/.test(a.own),
  system: a => /['"`>]System['"`<]/.test(a.all) && /['"`>]Light['"`<]/.test(a.all) && /['"`>]Dark['"`<]/.test(a.all),
  picture: a => a.loads('snapshot.js'),
  stars: a => /\.stars[^{}]*\{[^}]*grid-template-columns:\s*repeat\(5/.test(a.all),
  voting: a => a.loads('vote.js'),
  kinds: a => /Idea\b[^;]{0,200}?Problem\b[^;]{0,200}?Question\b[^;]{0,200}?Comment\b/s.test(a.all),
  working: a => a.loads('working.js'),
  update: a => /Update ready/.test(a.all) && /Update now/.test(a.all) && /\bLater\b/.test(a.all),
  help: a => /\bHelp\b/.test(a.all) && /type=\\?["']search|inputmode=\\?["']search|type: ?'search'/.test(a.all),
  looks: a => /fantastic/i.test(a.own),
  reading: a => /\bxxl\b/.test(a.all) && /contrast/.test(a.all) && /SpeechSynthesisUtterance/.test(a.js),
  about: a => /About this app/.test(a.all),
  privacy: a => /\bprivacy\b/i.test(a.own),
  backup: a => /\bbackup\b/i.test(a.own),
  share: a => a.app.share !== false && /\bqr\b|qrcode|'share'|"share"/i.test(a.own) && /app-list/.test(a.own),
  testers: a => !a.app.testing || a.loads('beta.js')
};

// The scripts a page really loads, written with quotation marks, single ones or none. One inside a comment doesn't count.
const TAG = /<!--[\s\S]*?-->|<script\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const scriptsIn = html => new Set([...html.matchAll(TAG)].map(m => (m[1] ?? m[2] ?? m[3] ?? '').replace(/^\.\//, '').replace(/[?#].*$/, '')));

// The code people download, without other people's files, the service worker and the testers' list. "own" also leaves out the shared kit,
// which has the words for everything, also for what this app doesn't use.
const KIT = /^(kit|working|saves|beta|back|vote|snapshot)\.(js|css)$/;
function gather(root) {
  const files = fs.readdirSync(root).filter(f => /\.(html|js|css)$/.test(f) && !/^(sw|checks|qrcode|scanner|eslint\.config|playwright\.config)\.js$/.test(f)), text = end => files.filter(f => f.endsWith(end)).map(f => read(root, f)).join('\n');
  const html = exists(root, 'index.html') ? read(root, 'index.html') : ''; const scripts = scriptsIn(html); let app = {}; try { app = readApp(root) || {}; } catch { /* check:pwa says so */ }
  return { app, js: text('.js'), all: files.map(f => read(root, f)).join('\n'), own: files.filter(f => !KIT.test(f)).map(f => read(root, f)).join('\n'), loads: name => exists(root, name) && scripts.has(name) };
}
const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const listOf = data => (Array.isArray(data?.standards) ? data.standards : []).filter(s => s && /^[a-z-]+$/.test(s.id) && typeof s.name === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.since));

/* list: the standards this copy knows. official: the newest ones from the template, when it was asked. */
function checkStandards(root, { list, official } = {}) {
  const passed = [], problems = [], warnings = [], byHand = [], known = listOf(list), newest = official ? listOf(official) : known;
  if (!known.length) return { passed, problems: [`${LIST} can’t be read. Copy it again from PWA-Template`], warnings, byHand };
  const answered = exists(root, HERE), here = answered ? parse(read(root, HERE)) : {}, code = gather(root);
  if (!here || typeof here !== 'object' || Array.isArray(here)) return { passed, problems: [`${HERE} can’t be read`], warnings, byHand };
  if (!answered) warnings.push(`This app has no ${HERE} yet, so only its code was looked at. See docs/standards.md`);
  const ids = new Set([...known, ...newest].map(s => s.id));
  for (const [id, text] of Object.entries(here)) {
    const m = ANSWER.exec(text);
    if (!ids.has(id)) problems.push(`${HERE} has “${id}”, which isn’t a standard. Is it misspelled?`);
    else if (!m) problems.push(`The answer for “${id}” has to be "yes", "not yet: why" or "not here: why"`);
    else if (m[1] !== 'yes' && !m[2]) problems.push(`The answer for “${id}” needs a reason, such as "${m[1]}: why"`);
  }
  for (const s of newest) {
    const [, answer, why] = ANSWER.exec(here[s.id] || '') || [], seen = LOOKS[s.id]?.(code);
    if (answer === 'not here') passed.push(`${s.name}: not for this app (${why || 'no reason given'})`);
    else if (answer === 'not yet') warnings.push(`Missing: ${s.name} (${why || 'no reason given'})`);
    else if (seen === false) warnings.push(answer ? `${s.name}: the answer is yes, but the code doesn’t show it. Look at the app, then correct the answer` : `Missing, going by the code: ${s.name}`);
    else if (!answer && answered) warnings.push(`New since ${s.since}, and not answered yet: ${s.name}. ${s.what}`);
    else if (!answer && seen === undefined) byHand.push(s.name);
    else { passed.push(s.name); if (seen === undefined) byHand.push(s.name); }
  }
  // A walkthrough's title has to fit on one line beside four buttons, on the smallest phone.
  for (const [, , title] of code.own.matchAll(/\bKit\.walk\(\s*(['"`])(.*?)\1/g)) if (!title.includes('${') && title.length > LONGEST) warnings.push(`The walkthrough title “${title}” is long. With ${LONGEST} letters or fewer, such as “Print guide”, it fits on one line`);
  if (official && newest.some(s => !known.some(k => k.id === s.id && k.what === s.what))) warnings.push(`The template has a newer list. Copy ${LIST} from PWA-Template`);
  return { passed, problems, warnings, byHand };
}

module.exports = { checkStandards, LOOKS, listOf };

if (require.main === module) (async () => {
  const here = path.join(__dirname, '..'), words = process.argv.slice(2), root = path.resolve(words.find(w => !w.startsWith('--')) || here); let official = null;
  if (words.includes('--online') && repoName(root) !== TEMPLATE) {
    try { const reply = await fetch(SOURCE, { signal: AbortSignal.timeout(20000) }); if (!reply.ok) throw new Error(`GitHub answered ${reply.status}`); official = parse(await reply.text()); }
    catch (error) { console.log(`Note: the template couldn’t be asked (${error.message}), so only this copy’s own list was used.`); }
  }
  const result = checkStandards(root, { list: parse(read(here, LIST)), official }); report('Standards', result);
  if (result.byHand.length) console.log(`\nCode can’t show these. Look at the app itself: ${result.byHand.join('; ')}.`);
})();

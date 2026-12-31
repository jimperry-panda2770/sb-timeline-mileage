'use strict';
/* Checks that this app is ready for people to use: no leftovers, no secrets, nothing unfinished.
   Run with: npm run check:production */
const path = require('node:path'), fs = require('node:fs');
const { allFiles, read, exists, readApp, offlineFiles, report } = require('./project.js');

const FACTS = require('./app-facts.js'), OTHERS = new Set(FACTS.others); // code from other people, kept exactly as it came
const BIGGEST = 5 * 1024 * 1024; // the most an app should download the first time

// Patterns for common secrets. This catches mistakes. It can't catch everything, so read your changes too.
const SECRETS = [
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/], ['a GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})/],
  ['a Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/], ['a Google client secret', /\bGOCSPX-[0-9A-Za-z_-]{20,}/], ['a Google access token', /\bya29\.[0-9A-Za-z_-]{20,}/],
  ['an Anthropic or OpenAI key', /\bsk-[A-Za-z0-9_-]{20,}/], ['an Amazon key', /\bAKIA[0-9A-Z]{16}\b/], ['a Slack token', /\bxox[abprs]-[0-9A-Za-z-]{10,}/],
  ['a password in code', /\b(password|passwd|secret|api_?key|access_?token)\s*[:=]\s*['"][^'"\s]{8,}['"]/i]
];

function checkProduction(root) {
  const passed = [], problems = [];
  const check = (good, text, why) => { if (good) passed.push(text); else problems.push(why ? `${text}: ${why}` : text); };
  const files = allFiles(root), app = readApp(root), offline = offlineFiles(read(root, 'sw.js')) || [];
  const shipped = offline.filter(f => f !== './' && exists(root, f)), code = shipped.filter(f => f.endsWith('.js') && !OTHERS.has(f));

  /* Secrets, in every file */
  const found = [];
  for (const name of files) {
    if (/\.(png|jpg|jpeg|webp|gif|ico|woff2?|mp3|wasm|gz)$/.test(name) || name === 'package-lock.json') continue;
    const text = read(root, name);
    for (const [what, pattern] of SECRETS) if (pattern.test(text)) found.push(`${name} may hold ${what}`);
  }
  check(!found.length, 'No passwords, keys or tokens were found', found.join('; '));
  const risky = files.filter(f => /(^|\/)(\.env(\..*)?|client_secret.*\.json|credentials.*\.json|service-account.*\.json|.*\.(pem|p12|key))$/.test(f) || /-backup-[\d-]+\.json$/.test(f));
  check(!risky.length, 'No private files are here', risky.join(', '));

  /* Leftovers and unsafe code, in files people download */
  const look = (pattern, text) => { const hits = code.filter(f => pattern.test(read(root, f))); check(!hits.length, text, hits.join(', ')); };
  look(/\bdebugger\b/, 'No "debugger" was left in the app');
  look(/console\.(log|debug|dir|table)\(/, 'No console.log was left in the app');
  look(/\b(TODO|FIXME|XXX)\b/, 'Nothing is marked as unfinished');
  look(/\beval\(|new Function\(/, 'The app never runs text as code');
  const writes = code.filter(f => !(FACTS.writesPrint || []).includes(f) && /document\.write\(/.test(read(root, f))); check(!writes.length, 'The app never writes over a page', writes.join(', '));
  look(/localStorage\.clear\(|indexedDB\.deleteDatabase\(/, 'The app never clears all storage, which other apps share');
  look(/(googletagmanager|google-analytics|facebook\.net|hotjar|segment\.(io|com)|mixpanel|sentry\.io)/i, 'No tracking services are used');
  const html = read(root, 'index.html');
  check(!/<script(?![^>]*\ssrc=)[^>]*>\s*\S/i.test(html) && !/\son\w+\s*=\s*["']/i.test(html), 'The page has no code written inside it');
  check(FACTS.pageStyles || (!/<style\b/i.test(html) && !/\sstyle\s*=\s*["']/i.test(html)), 'The page has no styles written inside it');

  /* Finished and complete */
  const size = shipped.reduce((sum, f) => sum + fs.statSync(path.join(root, f)).size, 0);
  check(size <= BIGGEST, `The app is ${Math.round(size / 1024)} KB, under the ${BIGGEST / 1024 / 1024} MB limit`);
  if (app.testing) {
    const lists = readApp(root, ['checks.js']).tests || {}, missing = app.notes.filter(n => !lists[n.version]?.length).map(n => n.version);
    check(!missing.length, 'Every version has a tester list in checks.js', missing.join(', '));
  }
  check(typeof app.inbox === 'string' && (app.inbox === '' || app.inbox.startsWith('https://')), 'The feedback address is blank or secure');
  for (const name of ['README.md', 'CLAUDE.md', 'CHANGELOG.md', '.gitignore']) check(exists(root, name), `${name} exists`);
  return { passed, problems };
}

module.exports = { checkProduction };

if (require.main === module) {
  const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
  report('Ready for people to use', checkProduction(root));
}

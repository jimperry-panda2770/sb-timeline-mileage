'use strict';
// Shared by the checking scripts: finds the app's files and reads the ones that matter.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const SKIP = new Set(['node_modules', '.git', 'test-results', 'playwright-report', 'blob-report', 'coverage']);

// Every file in the project, as paths with forward slashes.
function allFiles(root, folder = '') {
  return fs.readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap(entry => {
    if (SKIP.has(entry.name)) return [];
    const name = folder ? `${folder}/${entry.name}` : entry.name;
    return entry.isDirectory() ? allFiles(root, name) : [name];
  });
}

const read = (root, name) => fs.readFileSync(path.join(root, name), 'utf8');

// True only when the capital and small letters match too. GitHub Pages cares about them, but Windows and Mac don't.
function exists(root, name) {
  let folder = root;
  for (const part of name.split('/')) {
    if (!part || part === '.') continue;
    if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory() || !fs.readdirSync(folder).includes(part)) return false;
    folder = path.join(folder, part);
  }
  return true;
}

// Runs version.js or checks.js by itself, the way sw.js does, and returns the APP it makes.
function readApp(root, extra = []) {
  const box = {}; box.self = box; vm.createContext(box);
  for (const name of ['version.js', ...extra]) vm.runInContext(read(root, name), box, { filename: name });
  return box.APP;
}

// The repository's name decides the web address, so the manifest has to match it.
function repoName(root) {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY.split('/')[1];
  try {
    const address = execFileSync('git', ['-C', root, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return address.split('/').pop().replace(/\.git$/, '');
  } catch { return path.basename(path.resolve(root)); }
}

// The FILES list in sw.js, or null when it can't be found.
function offlineFiles(sw) {
  const list = /const FILES\s*=\s*(\[[\s\S]*?\]);/.exec(sw);
  if (!list) return null;
  try { return [...vm.runInNewContext(list[1])]; } catch { return null; }
}

// Something to know about that never stops a merge. On GitHub it also shows at the top of the run, and on the pull request.
function warn(title, text) {
  console.log(`  LOOK  ${text}`);
  if (process.env.GITHUB_ACTIONS) { const safe = t => String(t).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'); console.log(`::warning title=${safe(title).replace(/[:,]/g, ' ')}::${safe(text)}`); }
}

// Prints the results, and makes the command fail when there is a problem. Warnings never make it fail.
function report(title, { passed, problems, warnings = [] }) {
  console.log(`\n${title}`);
  for (const text of passed) console.log(`  ok    ${text}`);
  for (const text of warnings) warn(title, text);
  for (const text of problems) console.log(`  FAIL  ${text}`);
  console.log(problems.length ? `\n${problems.length} ${problems.length === 1 ? 'problem' : 'problems'} found.` : `\nAll ${passed.length} checks passed.${warnings.length ? ` ${warnings.length} ${warnings.length === 1 ? 'thing' : 'things'} to look at. ${warnings.length === 1 ? 'It doesn’t' : 'They don’t'} stop a merge.` : ''}`);
  if (problems.length) process.exitCode = 1;
}

module.exports = { allFiles, read, exists, readApp, repoName, offlineFiles, warn, report };

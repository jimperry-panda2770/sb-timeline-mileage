'use strict';
// Checks that every JavaScript and JSON file can be read by a computer. Run with: npm run check:syntax
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { allFiles, read, report } = require('./project.js');

const root = path.resolve(process.argv[2] || path.join(__dirname, '..')), passed = [], problems = [];
for (const name of allFiles(root)) {
  if (/\.(js|mjs|cjs)$/.test(name)) {
    const result = spawnSync(process.execPath, ['--check', path.join(root, name)], { encoding: 'utf8' });
    if (result.status === 0) passed.push(name); else problems.push(`${name}\n${result.stderr.trim()}`);
  } else if (/\.(json|webmanifest)$/.test(name)) {
    try { JSON.parse(read(root, name)); passed.push(name); } catch (error) { problems.push(`${name}: ${error.message}`); }
  }
}
report('Syntax', { passed, problems });

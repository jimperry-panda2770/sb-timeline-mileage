'use strict';
// Runs the app's plain files without a browser.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ROOT = path.join(__dirname, '..', '..');

// The parts of a browser that data.js needs. localStorage is only a pretend one.
function load(...files) {
  const kept = {}, box = { crypto, TextEncoder, TextDecoder, btoa, atob, URL, document: { addEventListener() {} }, localStorage: { getItem: k => kept[k] ?? null, setItem(k, v) { kept[k] = String(v); }, removeItem(k) { delete kept[k]; } } }; box.self = box; vm.createContext(box);
  for (const name of files) vm.runInContext(fs.readFileSync(path.join(ROOT, name), 'utf8'), box, { filename: name });
  return box;
}
module.exports = { ROOT, load };

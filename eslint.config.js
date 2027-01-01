'use strict';
// Finds mistakes in the code. Run with: npm run lint. The rules are listed here, so no extra packages are needed.
const names = list => Object.fromEntries(list.split(/\s+/).map(name => [name, 'readonly']));

const browser = names('self window document navigator location localStorage indexedDB caches crypto fetch console matchMedia getComputedStyle addEventListener setTimeout clearTimeout setInterval clearInterval requestAnimationFrame structuredClone URL Blob FormData Event MessageChannel AbortSignal Request Response SpeechSynthesisUtterance Image Audio Storage DOMException MutationObserver NodeFilter innerWidth innerHeight history HTMLDialogElement CanvasRenderingContext2D Path2D dispatchEvent File FileReader TextEncoder TextDecoder');
const node = names('crypto TextEncoder TextDecoder btoa atob require module process __dirname console setTimeout clearTimeout setInterval clearInterval Buffer URL structuredClone fetch AbortSignal');

const rules = {
  'no-undef': 'error', 'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'all' }], 'no-redeclare': 'error', 'no-dupe-keys': 'error', 'no-dupe-args': 'error', 'no-dupe-else-if': 'error', 'no-duplicate-case': 'error',
  'no-unreachable': 'error', 'no-const-assign': 'error', 'no-func-assign': 'error', 'no-import-assign': 'error', 'no-self-assign': 'error', 'no-self-compare': 'error', 'no-cond-assign': 'error', 'no-constant-condition': 'error',
  'no-empty': 'error', 'no-fallthrough': 'error', 'no-sparse-arrays': 'error', 'no-unsafe-finally': 'error', 'no-unsafe-negation': 'error', 'no-unsafe-optional-chaining': 'error', 'no-invalid-regexp': 'error', 'no-prototype-builtins': 'error',
  'use-isnan': 'error', 'valid-typeof': 'error', 'getter-return': 'error', 'no-setter-return': 'error', 'no-loss-of-precision': 'error', 'no-async-promise-executor': 'error', 'no-promise-executor-return': 'off', 'no-shadow-restricted-names': 'error',
  eqeqeq: ['error', 'always', { null: 'ignore' }], 'no-var': 'error', 'prefer-const': ['error', { destructuring: 'all' }], strict: ['error', 'global'],
  // Safety: never run text as code, and never clear storage that our other apps share.
  'no-eval': 'error', 'no-implied-eval': 'error', 'no-new-func': 'error', 'no-script-url': 'error', 'no-debugger': 'error',
  'no-restricted-properties': ['error',
    { object: 'document', property: 'write', message: 'Build page parts with textContent instead.' },
    { object: 'localStorage', property: 'clear', message: 'All our apps share this storage. Remove only this app’s own keys.' },
    { object: 'indexedDB', property: 'deleteDatabase', message: 'This would erase people’s information.' }],
  'no-restricted-globals': ['error', { name: 'alert', message: 'Use Kit.open or Kit.toast.' }, { name: 'confirm', message: 'Use Kit.ask.' }, { name: 'prompt', message: 'Use a form in Kit.open.' }]
};

module.exports = [
  { ignores: ['node_modules/', 'test-results/', 'playwright-report/', 'blob-report/', 'tests/*-browser.js', 'tests/serve.js'] }, // the older browser scripts are kept as they were. They need a real Timeline file, so nothing runs them by itself
  { ignores: ['tests/run.js'] },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  { files: ['*.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'script', globals: { ...browser, ...names('APP') } }, rules: { ...rules, 'no-console': 'error' } },
  // The shared files are written as "const Working = …", so the app can use the name.
  { files: ['*.js'], ignores: ['working.js'], languageOptions: { globals: names('Working') } },
  { files: ['*.js'], ignores: ['saves.js', 'back.js', 'vote.js', 'snapshot.js'], languageOptions: { globals: names('Saves Back Vote Snapshot') } },
  { files: ['working.js', 'saves.js', 'back.js', 'vote.js', 'snapshot.js'], rules: { 'no-unused-vars': ['error', { varsIgnorePattern: '^(Working|Saves|Back|Vote|Snapshot)$' }] } },
  { files: ['version.js', 'sw.js'], rules: { strict: 'off' } },
  { files: ['sw.js'], languageOptions: { globals: names('importScripts') } },
  { files: ['eslint.config.js', 'playwright.config.js', 'scripts/**/*.js', 'tests/**/*.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs', globals: node }, rules },
  { files: ['eslint.config.js', 'playwright.config.js', 'scripts/**/*.js'], rules: { 'no-console': 'off' } },
  // Browser tests hand some code to the page, so they use page names too.
  { files: ['tests/browser/**/*.js'], languageOptions: { globals: { ...browser, ...names('IDBObjectStore IDBFactory sessionStorage scrollTo scrollY APP Kit Working Vote Back Snapshot A UI rateFor Buffer') } } },
  // The app's own files share these through the page. It asks with the browser's own questions, on purpose.
  { files: ['*.js'], languageOptions: { globals: names('Kit TMLegs TMValid hav ll validCoord Worker ResizeObserver scrollTo scrollY confirm prompt atob btoa') } },
  // These files were written before the checks. A few leftover names, and messages for developers, are fine.
  { files: ['app.js', 'parser.js'], rules: { 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^(kitOpen|kitToast|backupHtml|saveFile|speak|M|age)$' }], 'prefer-const': 'off', 'no-console': ['error', { allow: ['error', 'warn'] }], 'no-restricted-globals': 'off' } },
  // The printed report is written into a new, empty window. The same security policy holds there, and every word goes through x_().
  { files: ['app.js'], rules: { 'no-restricted-properties': 'off' } },
  // These three also run in Node, and one of them as a worker.
  { files: ['parser.js', 'legs.js', 'validate.js'], languageOptions: { globals: names('module require importScripts globalThis') }, rules: { strict: 'off', 'no-redeclare': ['error', { builtinGlobals: false }] } },
  // These tests use harmful addresses on purpose, to prove that they do nothing.
  { files: ['tests/browser/injection.spec.js'], rules: { 'no-script-url': 'off' } }
];

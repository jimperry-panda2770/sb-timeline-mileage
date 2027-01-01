// Keeps the app working without a signal, and holds an update back until the person says yes.
importScripts('version.js');
const PREFIX = APP.id + '-', CACHE = PREFIX + APP.version;
const FILES = ['./', 'index.html', 'kit.css', 'version.js', 'working.js', 'working.css', 'vote.js', 'vote.css', 'back.js', 'back.css', 'kit.js', 'snapshot.js', 'parser.js', 'legs.js', 'validate.js', 'app.js', 'qr.svg', 'manifest.webmanifest',
  'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));

// clears this app's old copies only: other apps at the same address keep theirs
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('message', e => {
  if (e.data === 'about') e.ports[0].postMessage(APP);
  if (e.data === 'update') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || !r.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), key = r.mode === 'navigate' ? 'index.html' : r.url;
    return await cache.match(key, { ignoreSearch: true }) || fetch(r);
  })());
});

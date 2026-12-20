// Turbo Arena Android over-the-air updates: serves newer game files (downloaded by ota.js) from Cache Storage.
// BUNDLED is replaced with the APK's own version at build time; an OTA cache only wins if it is newer than the APK.
const BUNDLED = 0;
const best = async () => {
  let b = null;
  for (const k of await caches.keys()) { const m = /^ota-(\d+)$/.exec(k); if (m && +m[1] > BUNDLED && (!b || +m[1] > b.v)) b = { v: +m[1], k }; }
  return b;
};
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname === '/sw.js') return;
  e.respondWith((async () => {
    const b = await best();
    if (b) { const r = await (await caches.open(b.k)).match(u.pathname === '/' ? '/index.html' : u.pathname); if (r) return r; }
    return fetch(e.request);
  })());
});

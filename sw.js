/* Word Smart service worker: saves every app file on the first visit, then serves from the phone. */
const VERSION = '8bf60d9c28';
const CACHE = 'word-smart-' + VERSION;
const FILES = ['./', 'styles.css', 'data.js', 'app.js', 'manifest.json', 'archivo.woff2', 'icon-192.png', 'icon-512.png'];

// Some hosts redirect; a redirected response cannot answer a page load, so store a clean copy.
async function save(cache, file) {
  const res = await fetch(file, { cache: 'reload', credentials: 'same-origin' });
  if (!res.ok) throw new Error(file + ' ' + res.status);
  await cache.put(file, res.redirected ? new Response(await res.blob(), { headers: res.headers }) : res);
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => Promise.all(FILES.map((f) => save(c, f))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('word-smart-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req.mode === 'navigate' ? './' : req, { ignoreSearch: true, ignoreVary: true });
    return hit || fetch(req);
  })());
});

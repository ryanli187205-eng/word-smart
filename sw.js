/* Word Smart service worker: saves every app file on the first visit, then serves from the phone. */
// Raise this number whenever any file changes, or phones keep the old copy.
const CACHE = 'word-smart-cache-v2';
const FILES = ['./', 'styles.css', 'data.js', 'app.js', 'manifest.json', 'archivo.woff2', 'icon-192.png', 'icon-512.png'];

// Some hosts redirect; a redirected response cannot answer a page load, so store a clean copy.
// The ?v= skips copies held by the web host's cache.
async function save(cache, file) {
  const res = await fetch(file + '?v=' + CACHE, { cache: 'reload', credentials: 'same-origin' });
  if (!res.ok) throw new Error(file + ' ' + res.status);
  await cache.put(file, res.redirected ? new Response(await res.blob(), { headers: res.headers }) : res);
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => Promise.all(FILES.map((f) => save(c, f))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // Only this app's caches: other projects on the same github.io address keep theirs.
    const old = (await caches.keys()).filter((k) => k.startsWith('word-smart-') && k !== CACHE);
    await Promise.all(old.map((k) => caches.delete(k)));
    await self.clients.claim();
    // The first version cannot refresh itself, so reload it into this one. Its progress is already saved.
    if (old.some((k) => !k.startsWith('word-smart-cache-'))) {
      for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
    }
  })());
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

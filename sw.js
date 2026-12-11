// Cachar appskalet så att appen startar direkt och även utan nät. Data hämtas alltid från nätet.
const CACHE = 'ci-darts-v20';
const SHELL = ['./', 'index.html', 'css/style.css', 'js/app.js', 'js/game.js', 'js/stats.js', 'js/store.js', 'js/tournament.js', 'js/config.js', 'icons/icon.svg', 'assets/moller.jpg', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Nätet först (så uppdateringar syns), cache som reserv.
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html')))
  );
});

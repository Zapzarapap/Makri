// Makri – Service Worker.
// Bei jedem Release VERSION erhöhen. Nur dann erkennt der Browser eine neue Version
// und zeigt „Neue Version verfügbar – Neu laden“ (wie bei Pixel Habits).
//
// Update-Fluss: Ein neuer SW lädt seinen Cache vollständig und wartet.
// Antippen von „Neu laden“ schickt {type: 'SKIP_WAITING'} → aktivieren → die Seite lädt neu.
// Beim Kaltstart aktiviert app.js einen wartenden SW automatisch.
// Alle Daten liegen in localStorage → kein Datenverlust beim Neuladen.
const VERSION = '1.1.7';
const CACHE = 'makri-' + VERSION;

const SHELL = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'data/standard-foods.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: 'reload' umgeht den HTTP-Cache, damit wirklich die neuen Dateien landen
    await cache.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })));
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (k.startsWith('makri-') && k !== CACHE) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

// Netz zuerst: Updates kommen sofort an. Ohne Netz wird der Cache genutzt.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // Google Fonts direkt aus dem Netz
  event.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html')))
  );
});

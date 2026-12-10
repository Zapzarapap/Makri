const CACHE = 'makri-v6';
const ASSETS = ['./', './index.html', './style.css', './app.js', './data/standard-foods.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];

// Update-Fluss (wie bei Pixel Habits): Ein neuer SW lädt seinen Cache und wartet.
// Die App zeigt „Neue Version verfügbar – Neu laden“; Antippen schickt SKIP_WAITING.
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
});

self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ));
  self.clients.claim();
});

// Netz zuerst: Updates kommen sofort an. Ohne Netz wird der Cache genutzt.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});

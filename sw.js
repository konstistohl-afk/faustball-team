/* Service Worker „Faustball Team“
   - App-Dateien versioniert im Cache, cache-first (Module passen immer zusammen)
   - Supabase-Aufrufe gehen nie durch den Cache
   - neue Version wartet auf „Jetzt laden“ im Banner
   Bei jeder Änderung an einer Datei: VERSION erhöhen. */
const VERSION = 'v1.5.0';
const CACHE = `fbteam-${VERSION}`;
const ASSETS = [
  './', './index.html', './manifest.json',
  './css/tokens.css', './css/app.css',
  './js/app.js', './js/config.js', './js/api.js', './js/push.js', './js/mock.js', './js/ui.js', './js/dates.js', './js/stats.js',
  './js/views/events.js', './js/views/week.js', './js/views/stats.js', './js/views/team.js', './js/views/me.js', './js/views/start.js',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('fbteam-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(caches.match('./index.html', { cacheName: CACHE }).then((r) => r || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true, cacheName: CACHE }).then((r) => r || fetch(req)));
});

// Push-Benachrichtigungen (Erinnerungen, Zeit-Vorschläge, geänderte Termine)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Faustball Team', body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Faustball Team', {
    body: d.body || '', tag: d.tag || undefined, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: d.url || './' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const c = list.find((x) => x.url.startsWith(self.registration.scope));
    if (c) return c.focus();
    return self.clients.openWindow(self.registration.scope);
  }));
});

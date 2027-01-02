// Service Worker: App-Shell cachen (offline-fähige Oberfläche).
// API-Anfragen gehen immer ans Netz – Wallet-Daten dürfen nie veralten.
const CACHE = 'orange-bar-v33';
const SHELL = [
  '/', '/index.html', '/style.css', '/app.js', '/app-connect.js', '/ob-path.js', '/webauthn-client.js', '/i18n.js',
  '/prf.js', '/iota-sign.js', '/identity-oid4.js', '/wallet-key.js', '/vendor/qrcode.js', '/vendor/blake2b.js',
  '/vendor/noble-ed25519.js', '/verein.html', '/verein.js', '/manifest.webmanifest', '/icons/icon.svg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Eingehende Push-Nachrichten anzeigen.
self.addEventListener('push', (e) => {
  let data = { title: 'Orange-Bar', body: 'Neue Aktivität' };
  try { data = e.data.json(); } catch { /* Standardtext */ }
  e.waitUntil(self.registration.showNotification(data.title, {
    body: data.body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.tag || 'orange-bar',
    vibrate: [80, 40, 80],
  }));
});

// Klick auf die Benachrichtigung öffnet/fokussiert die App.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then((list) => {
    for (const c of list) if ('focus' in c) return c.focus();
    return clients.openWindow('/');
  }));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Extensions (chrome-extension://) und Nicht-GET / API nicht anfassen.
  if (e.request.method !== 'GET') return;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match('/')))
  );
});

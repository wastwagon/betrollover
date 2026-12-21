/* Service worker: Web Push + lean navigation-only offline fallback (never caches dynamic odds/API). */
const OFFLINE_CACHE = 'br-offline-v1';
const OFFLINE_URL = '/offline.html';

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(OFFLINE_CACHE).then(function (cache) {
      return cache.add(new Request(OFFLINE_URL, { cache: 'reload' }));
    }).catch(function () { /* ignore offline install failures */ })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (key) { return key.startsWith('br-offline-') && key !== OFFLINE_CACHE; })
          .map(function (key) { return caches.delete(key); })
      );
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    fetch(event.request).catch(function () {
      return caches.match(OFFLINE_URL);
    })
  );
});

self.addEventListener('push', function (event) {
  let payload = { title: 'BetRollover', body: '', url: null };
  try {
    if (event.data) payload = event.data.json();
  } catch (_) {}
  const options = {
    body: payload.body || '',
    icon: payload.icon || '/BetRollover-logo.png',
    badge: '/BetRollover-logo.png',
    data: { url: payload.url || payload.link || '/' },
  };
  event.waitUntil(self.registration.showNotification(payload.title || 'BetRollover', options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});

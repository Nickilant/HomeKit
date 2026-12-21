const cacheName = 'homekit-public-v1';
const offline = '/static/offline.html';
self.addEventListener('install', e => e.waitUntil(
  caches.open(cacheName).then(c => c.addAll([offline, '/static/logo.svg'])).then(() => self.skipWaiting())
));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key.startsWith('homekit-public-') && key !== cacheName) await caches.delete(key);
  }
  await self.clients.claim();
})()));
// Never copy private library responses or range requests into Cache Storage.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match(offline)));
  else if (e.request.url === location.origin + '/static/logo.svg') {
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
  }
});

// Retirement worker: no fetch handler. Existing installations stop intercepting requests.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    await Promise.all((await caches.keys())
      .filter(key => /^hidden-side-v2-\d+$/.test(key))
      .map(key => caches.delete(key)));
    await self.registration.unregister();
  })());
});

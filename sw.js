// The game moved to games/barista-city/. This retires the old offline copy at the old address.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const ks = await caches.keys(); await Promise.all(ks.filter(k => k.startsWith('barista-city-v')).map(k => caches.delete(k)));
    await self.registration.unregister();
    const cs = await self.clients.matchAll({ type: 'window' }); cs.forEach(c => c.navigate(c.url));
  })());
});

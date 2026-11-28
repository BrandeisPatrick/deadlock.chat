// Kill switch for the old offline service worker.
//
// An earlier version of the site could register a service worker that cached "/" and
// "/index.html", which would keep serving stale pages after an update. Browsers re-check
// this file periodically, so this replacement clears those caches, unregisters itself
// and reloads any open tabs onto the live site. Safe to delete once old installs are gone.

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            const keys = await caches.keys();
            await Promise.all(keys.map((key) => caches.delete(key)));
            await self.registration.unregister();
            const clients = await self.clients.matchAll({ type: 'window' });
            clients.forEach((client) => client.navigate(client.url));
        })()
    );
});

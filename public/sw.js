/**
 * Service worker: makes the app open offline. Match data is stored by the app itself
 * (js/core/store.js), so only app files and images are handled here.
 *
 * App files: network first, so a deploy shows up on the next load; the saved copy is used offline.
 * Game images: saved copy first, because their URLs change when their content does.
 */
const APP = 'app-v3';
const IMAGES = 'images-v3';
const IMAGE_LIMIT = 500;
const SHELL = [
    '/', '/styles/app.css', '/js/app.js', '/icon.svg', '/manifest.json',
    '/data/heroes.json', '/data/items.json', '/data/ranks.json',
    '/fonts/inter-latin.woff2', '/fonts/space-mono-400.woff2', '/fonts/space-mono-700.woff2'
];

self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(APP).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names.filter((name) => name !== APP && name !== IMAGES).map((name) => caches.delete(name)));
        await self.clients.claim();
    })());
});

async function networkFirst(request) {
    const cache = await caches.open(APP);
    // All routes live behind the hash, so every page load is the same document.
    const key = request.mode === 'navigate' ? '/' : request;
    try {
        const response = await fetch(request);
        if (response.ok) await cache.put(key, response.clone());
        return response;
    } catch (error) {
        const saved = await cache.match(key);
        if (saved) return saved;
        throw error;
    }
}

async function imageFirst(request) {
    const cache = await caches.open(IMAGES);
    const saved = await cache.match(request.url);
    if (saved) return saved;
    const response = await fetch(request);
    // Cross-origin images are opaque (status 0): they can be shown and saved, not read.
    if (response.ok || response.type === 'opaque') {
        await cache.put(request.url, response.clone());
        const keys = await cache.keys();
        if (keys.length > IMAGE_LIMIT) await Promise.all(keys.slice(0, keys.length - IMAGE_LIMIT).map((old) => cache.delete(old)));
    }
    return response;
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin === self.location.origin) {
        if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/_vercel/')) return;
        event.respondWith(networkFirst(request));
    } else if (url.hostname === 'assets-bucket.deadlock-api.com' && request.destination === 'image') {
        event.respondWith(imageFirst(request));
    }
});

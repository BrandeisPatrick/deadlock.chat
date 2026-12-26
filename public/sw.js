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
const ENTRY = '/js/app.js';
const SHELL = [
    '/', '/styles/app.css', '/icon.svg', '/manifest.json',
    '/data/heroes.json', '/data/items.json', '/data/ranks.json',
    '/fonts/inter-latin.woff2', '/fonts/space-mono-400.woff2', '/fonts/space-mono-700.woff2'
];

/** Saves the entry module and everything it imports, with view styles, by following the source. */
async function saveModules(cache) {
    const seen = new Set();
    const visit = async (path) => {
        if (seen.has(path)) return;
        seen.add(path);
        const response = await fetch(path, { cache: 'no-cache' });
        if (!response.ok) throw new Error(`Could not save ${path}`);
        await cache.put(path, response.clone());
        if (!path.endsWith('.js')) return;
        const source = await response.text();
        const modules = [...source.matchAll(/(?:from|import)\s*\(?\s*'(\.{1,2}\/[^']+\.js)'/g)].map((m) => new URL(m[1], new URL(path, self.location.origin)).pathname);
        const styles = [...source.matchAll(/loadStyles\('([a-z-]+)'\)/g)].map((m) => `/styles/views/${m[1]}.css`);
        await Promise.all([...modules, ...styles].map(visit));
    };
    await visit(ENTRY);
}

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(APP);
        await Promise.all([cache.addAll(SHELL), saveModules(cache)]);
        await self.skipWaiting();
    })());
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
    // Ask with CORS: without it the response is opaque, and browsers count each opaque
    // response as several MB, which could push the app's saved data out of storage.
    const response = await fetch(request.url, { mode: 'cors', credentials: 'omit' }).catch(() => null);
    if (!response) return fetch(request);
    if (response.ok) {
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

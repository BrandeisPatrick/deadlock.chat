/**
 * Service worker: makes the app open offline. Match data is stored by the app itself
 * (js/core/store.js), so only app files and images are handled here.
 *
 * App files: network first, so a deploy shows up on the next load; the saved copy is used offline.
 * Game images: saved copy first, then a check for newer art, which shows the next time. A game update
 * can replace a picture without changing its address.
 *
 * The build writes VERSION from the app files (scripts/stamp-version.mjs). A new version makes the
 * browser install this file again, which saves all app files as one matching set.
 */
const VERSION = 'dev';
// Cache Storage is shared across projects on a github.io hostname.
const ROOT = new URL(self.registration.scope).pathname;
const PREFIX = `app-deadlock:${ROOT}:`;
const APP = `${PREFIX}${VERSION}`;
const IMAGES = `images-deadlock:${ROOT}:v3`;
const IMAGE_LIMIT = 500;
/** Pictures already checked since this worker started. The browser keeps its own copy for an hour on top. */
const checked = new Set();
const ENTRY = `${ROOT}js/app.js`;
const SHELL = [
    '', 'styles/base.css', 'icon.svg', 'manifest.json',
    'data/heroes.json', 'data/items.json', 'data/ranks.json',
    'fonts/saira-latin.woff2', 'fonts/saira-stencil-one.woff2',
    'art/paper.webp', 'art/plate-dark.webp', 'art/button-red.webp'
].map((path) => ROOT + path);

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
        const styles = [...source.matchAll(/loadStyles\('([a-z-]+)'\)/g)].map((m) => `${ROOT}styles/views/${m[1]}.css`);
        await Promise.all([...modules, ...styles].map(visit));
    };
    await visit(ENTRY);
}

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(APP);
        await Promise.all([cache.addAll(SHELL.map((path) => new Request(path, { cache: 'no-cache' }))), saveModules(cache)]);
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        const obsolete = names.filter((name) => (name.startsWith(PREFIX) && name !== APP)
            || (ROOT === '/' && name === 'deadlock-analytics-v1'));
        await Promise.all(obsolete.map((name) => caches.delete(name)));
        await self.clients.claim();
    })());
});

/** Saving can fail when the device is full. The answer from the network is still good then. */
const save = (cache, key, response) => cache.put(key, response).catch(() => {});

async function networkFirst(request) {
    const cache = await caches.open(APP);
    // All routes live behind the hash, so every page of the app is the same document. Another file
    // opened in a tab (/manifest.json, for one) is a page load too, and must not be saved in its place.
    const page = request.mode === 'navigate';
    const key = page && [ROOT, ROOT + 'index.html'].includes(new URL(request.url).pathname) ? ROOT : request;
    try {
        const response = await fetch(request);
        if (response.ok) await save(cache, key, response.clone());
        return response;
    } catch (error) {
        const saved = await cache.match(key) ?? (page ? await cache.match(ROOT) : undefined);
        if (saved) return saved;
        throw error;
    }
}

async function loadImage(cache, request) {
    // Ask with CORS: without it the response is opaque, and browsers count each opaque
    // response as several MB, which could push the app's saved data out of storage.
    const response = await fetch(request.url, { mode: 'cors', credentials: 'omit' }).catch(() => null);
    if (response?.ok) {
        checked.add(request.url);
        await save(cache, request.url, response.clone());
        const keys = await cache.keys();
        if (keys.length > IMAGE_LIMIT) await Promise.all(keys.slice(0, keys.length - IMAGE_LIMIT).map((old) => cache.delete(old)));
    }
    return response;
}

async function imageFirst(event) {
    const { request } = event;
    const cache = await caches.open(IMAGES);
    const saved = await cache.match(request.url);
    if (!saved) return await loadImage(cache, request) ?? fetch(request);
    if (!checked.has(request.url)) event.waitUntil(loadImage(cache, request));
    return saved;
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin === self.location.origin) {
        if (!url.pathname.startsWith(ROOT) || url.pathname.startsWith(ROOT + 'api/')) return;
        event.respondWith(networkFirst(request));
    } else if (url.hostname === 'assets-bucket.deadlock-api.com' && request.destination === 'image') {
        event.respondWith(imageFirst(event));
    }
});

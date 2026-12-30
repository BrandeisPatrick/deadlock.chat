/**
 * Hash router. Views are loaded on demand, so a phone only downloads the screen it opens.
 *
 * A view module exports:
 *   title                       string or (ctx) => string
 *   mount(root, ctx)            renders into root; may return a cleanup function
 * ctx = { params: string[], query: URLSearchParams, signal: AbortSignal }
 * ctx.signal aborts when the user leaves the view: stop work and do not touch root after that.
 */

const ROUTES = {
    '': { load: () => import('../views/home.js'), tab: 'home' },
    player: { load: () => import('../views/player.js'), tab: 'home' },
    import: { load: () => import('../views/import.js'), tab: 'home' },
    match: { load: () => import('../views/match.js'), tab: 'home' },
    heroes: { load: () => import('../views/heroes.js'), tab: 'stats' },
    items: { load: () => import('../views/items.js'), tab: 'stats' },
    matchups: { load: () => import('../views/matchups.js'), tab: 'stats' },
    draft: { load: () => import('../views/draft.js'), tab: 'stats' },
    coach: { load: () => import('../views/coach.js'), tab: 'coach' },
    settings: { load: () => import('../views/settings.js'), tab: 'settings' }
};

// Links shared from the previous version of the site.
const LEGACY = {
    home: '', 'player-search': '', 'match-search': '', 'hero-stats': 'heroes', 'item-stats': 'items'
};

export function parseHash(hash) {
    const raw = String(hash ?? '').replace(/^#\/?/, '');
    const [path, search = ''] = raw.split('?');
    const [name = '', ...params] = path.split('/').filter(Boolean).map((part) => { try { return decodeURIComponent(part); } catch { return part; } });
    const route = Object.hasOwn(LEGACY, name) ? LEGACY[name] : name;
    return { name: Object.hasOwn(ROUTES, route) ? route : '', params, query: new URLSearchParams(search) };
}

/*
 * Back returns to the place the user left. Every history entry gets a key in its state, and the scroll
 * position is kept under that key. The browser's own restoring runs before a view has loaded its data,
 * when the page is still too short.
 */
const PLACES_KEY = 'deadlock_places';
const PLACES = 50;
const RESTORE_MS = 4000;
let entry = null;
/** Until the view of the entry is drawn, the page still shows what was there before. */
let drawn = false;
let place = {};

function places() {
    try { return new Map(JSON.parse(sessionStorage.getItem(PLACES_KEY))); } catch { return new Map(); }
}

function leavePlace() {
    if (!entry || !drawn) return;
    const kept = places();
    const heights = Object.fromEntries([...document.querySelectorAll('[data-keep-height]')].map((e) => [e.dataset.keepHeight, e.offsetHeight]));
    kept.delete(entry);
    kept.set(entry, { top: Math.round(window.scrollY), heights });
    try { sessionStorage.setItem(PLACES_KEY, JSON.stringify([...kept].slice(-PLACES))); } catch { /* storage blocked: Back goes to the top */ }
}

/** Makes the entry on screen the current one. Returns how far down the user left it; 0 for a new one. */
function enterPlace() {
    drawn = false;
    entry = history.state?.entry ?? null;
    place = places().get(entry) ?? {};
    if (!entry) {
        entry = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        updateState({ entry });
    }
    return place.top ?? 0;
}

/**
 * Height that the element with data-keep-height="name" had when the user left this place, or 0. A part that
 * is drawn late reserves it, or it would push down what the user came back to.
 */
export const keptHeight = (name) => place.heights?.[name] ?? 0;

/** Scrolls to top as soon as the page is long enough, unless the user starts to scroll. */
function returnTo(top, signal) {
    const life = new AbortController();
    const stop = () => { observer.disconnect(); clearTimeout(timer); life.abort(); };
    const attempt = () => {
        window.scrollTo({ top, behavior: 'instant' });
        if (Math.abs(window.scrollY - top) < 2) stop();
    };
    const observer = new ResizeObserver(attempt);
    const timer = setTimeout(stop, RESTORE_MS);
    for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) window.addEventListener(type, stop, { passive: true, signal: life.signal });
    signal.addEventListener('abort', stop, { once: true });
    observer.observe(document.body);
}

/** Remembers something about this visit to a screen, for when the user comes back to it: read history.state in mount(). */
export function updateState(changes) {
    history.replaceState({ ...history.state, ...changes }, '');
}

/** Changes the query of the current route without re-mounting the view (for filters). */
export function replaceQuery(entries) {
    const { name, params, query } = parseHash(location.hash);
    for (const [key, value] of Object.entries(entries)) {
        if (value === null || value === undefined || value === '') query.delete(key); else query.set(key, value);
    }
    const text = query.toString();
    history.replaceState(history.state, '', `#/${[name, ...params.map(encodeURIComponent)].filter(Boolean).join('/')}${text ? `?${text}` : ''}`);
}

export function go(path) {
    location.hash = path.startsWith('#') ? path : `#${path}`;
}

/**
 * Loads a view. After a deploy, a new view can need newer shared modules than the ones this tab holds, and
 * only a reload replaces those, so the page is reloaded once.
 */
async function loadView(name) {
    const flag = `deadlock_reloaded_${name}`;
    try {
        const view = await ROUTES[name].load();
        try { sessionStorage.removeItem(flag); } catch { /* never set */ }
        return view;
    } catch (error) {
        if (!navigator.onLine) throw error;
        try {
            if (!sessionStorage.getItem(flag)) {
                sessionStorage.setItem(flag, '1');
                location.reload();
                return await new Promise(() => {});
            }
        } catch { /* storage blocked: without the flag this could reload forever */ }
        throw Object.assign(error, { needsReload: true });
    }
}

export function startRouter(root, { onRoute, onError }) {
    let current = null;
    history.scrollRestoration = 'manual';

    async function render() {
        leavePlace();
        const top = enterPlace();
        current?.controller.abort();
        try { current?.cleanup?.(); } catch (error) { console.error(error); }
        const controller = new AbortController();
        const mine = { controller, cleanup: null };
        current = mine;

        const { name, params, query } = parseHash(location.hash);
        const route = ROUTES[name];
        const ctx = { params, query, signal: controller.signal };
        onRoute({ name, tab: route.tab });
        try {
            const view = await loadView(name);
            if (controller.signal.aborted) return;
            const title = typeof view.title === 'function' ? view.title(ctx) : view.title;
            document.title = title ? `${title} · Deadlock Stats` : 'Deadlock Stats';
            const outlet = document.createElement('div');
            outlet.className = 'view';
            root.replaceChildren(outlet);
            window.scrollTo(0, 0);
            drawn = true;
            if (top) returnTo(top, controller.signal);
            const cleanup = await view.mount(outlet, ctx);
            if (controller.signal.aborted) cleanup?.(); else mine.cleanup = cleanup;
        } catch (error) {
            if (controller.signal.aborted) return;
            console.error(error);
            onError(root, error, error.needsReload ? () => location.reload() : render);
        }
    }

    window.addEventListener('hashchange', () => {
        const { state } = history;
        // A step into or out of a sheet stays on the same screen. Forward to a sheet draws it again, from the address.
        if (state?.entry && state.entry === entry && (!state.sheet || document.querySelector('dialog[open]'))) return;
        render();
    });
    window.addEventListener('pagehide', leavePlace);
    render();
}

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
    matchups: { load: () => import('../views/matchups.js'), tab: 'matchups' },
    draft: { load: () => import('../views/draft.js'), tab: 'draft' },
    heroes: { load: () => import('../views/heroes.js'), tab: 'heroes' },
    items: { load: () => import('../views/items.js'), tab: 'items' },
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

/** Changes the query of the current route without re-mounting the view (for filters). */
export function replaceQuery(entries) {
    const { name, params, query } = parseHash(location.hash);
    for (const [key, value] of Object.entries(entries)) {
        if (value === null || value === undefined || value === '') query.delete(key); else query.set(key, value);
    }
    const text = query.toString();
    history.replaceState(null, '', `#/${[name, ...params.map(encodeURIComponent)].filter(Boolean).join('/')}${text ? `?${text}` : ''}`);
}

export function go(path) {
    location.hash = path.startsWith('#') ? path : `#${path}`;
}

export function startRouter(root, { onRoute, onError }) {
    let current = null;

    async function render() {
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
            const view = await route.load();
            if (controller.signal.aborted) return;
            const title = typeof view.title === 'function' ? view.title(ctx) : view.title;
            document.title = title ? `${title} · Deadlock.chat` : 'Deadlock.chat';
            const outlet = document.createElement('div');
            outlet.className = 'view';
            root.replaceChildren(outlet);
            window.scrollTo(0, 0);
            const cleanup = await view.mount(outlet, ctx);
            if (controller.signal.aborted) cleanup?.(); else mine.cleanup = cleanup;
        } catch (error) {
            if (controller.signal.aborted) return;
            console.error(error);
            onError(root, error, render);
        }
    }

    window.addEventListener('hashchange', render);
    render();
}

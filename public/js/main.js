// App shell: hash router, view loading, navigation state.
//
// Routes (unchanged from the previous version so old links keep working):
//   #home  #player-search[/accountId]  #match-search[/matchId]  #hero-stats  #item-stats[/heroId]

import { loadHeroes, loadRanks } from './assets.js';
import { loadingHTML, showError } from './ui.js';

const ROUTES = {
    home: { title: 'Deadlock Stats', load: () => import('./views/home.js') },
    'player-search': { title: 'Players', load: () => import('./views/player.js') },
    'match-search': { title: 'Match analysis', load: () => import('./views/match.js') },
    'hero-stats': { title: 'Hero stats', load: () => import('./views/heroes.js') },
    'item-stats': { title: 'Item stats', load: () => import('./views/items.js') },
};

const ALIASES = {
    '': 'home',
    dashboard: 'home',
    player: 'player-search',
    players: 'player-search',
    search: 'player-search',
    match: 'match-search',
    matches: 'match-search',
    heroes: 'hero-stats',
    items: 'item-stats',
};

const views = new Map();
let currentRoute = null;
let renderToken = 0;

function parseHash() {
    let raw = location.hash.replace(/^#\/?/, '');
    try {
        raw = decodeURIComponent(raw);
    } catch {
        /* keep the raw hash */
    }
    const [name = '', ...rest] = raw.split('/');
    const key = name.toLowerCase();
    const route = ROUTES[key] ? key : ALIASES[key] || 'home';
    return { route, arg: rest.join('/') };
}

async function render() {
    const { route, arg } = parseHash();
    const mine = ++renderToken;
    const el = document.getElementById(`view-${route}`);

    document.querySelectorAll('.view').forEach((v) => (v.hidden = v !== el));
    document.querySelectorAll('[data-route]').forEach((a) => {
        if (a.dataset.route === route) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
    });
    if (route !== currentRoute) {
        window.scrollTo(0, 0);
        document.title = route === 'home' ? ROUTES.home.title : `${ROUTES[route].title} · Deadlock Stats`;
    }
    currentRoute = route;

    let view = views.get(route);
    if (!view) {
        el.innerHTML = loadingHTML();
        try {
            view = (await ROUTES[route].load()).default;
            if (!views.has(route)) {
                view.mount(el);
                views.set(route, view);
            }
            view = views.get(route);
        } catch (error) {
            console.error(error);
            showError(el, new Error('This page failed to load. Check your connection and try again.'), () => location.reload());
            return;
        }
    }
    if (mine !== renderToken) return;
    try {
        view.show(arg);
    } catch (error) {
        console.error(error);
        showError(el, error, () => view.show(arg));
    }
}

/** Old URLs: ?shortcut=search from the PWA manifest, and heroes.example.com style subdomains. */
function applyLegacyEntryPoints() {
    const params = new URLSearchParams(location.search);
    const shortcut = params.get('shortcut');
    const fromShortcut = { search: 'player-search', heroes: 'hero-stats', items: 'item-stats', match: 'match-search' }[shortcut];
    const fromHost = { heroes: 'hero-stats', items: 'item-stats', match: 'match-search', player: 'player-search' }[
        location.hostname.split('.')[0]
    ];
    const target = fromShortcut || (!location.hash && fromHost);
    if (target) history.replaceState(null, '', `${location.pathname}#${target}`);
}

function boot() {
    applyLegacyEntryPoints();
    window.addEventListener('hashchange', render);
    window.addEventListener('dlc:navigate', render);
    render();

    // Hero/rank metadata is used by almost every page; warm it up early.
    loadHeroes();
    loadRanks();

    // Fetch the other views in the background so switching tabs is instant, even on slow mobile networks.
    const prefetch = () => Object.values(ROUTES).forEach((r) => r.load().catch(() => {}));
    if ('requestIdleCallback' in window) requestIdleCallback(prefetch, { timeout: 4000 });
    else setTimeout(prefetch, 2000);

    // An old service worker (sw.js) may still be registered in some browsers and serve stale files.
    navigator.serviceWorker?.getRegistrations?.().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
}

boot();

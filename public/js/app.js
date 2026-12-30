/** App entry: shell, navigation, sync and routing. */
import { loadAssets } from './core/assets.js';
import { startRouter } from './core/router.js';
import { errorBox, html, icon, render, shareLinkOrCopy, sign, toast, watchAvatars, $ } from './core/ui.js';
import { mountSyncPill } from './core/sync-panel.js';
import { onPlayers, startBackgroundSync } from './core/players.js';
import { store } from './core/store.js';
import { plural } from './lib/format.js';

// Discard any legacy personal key without reading its value. The current app has no key entry.
for (const area of ['sessionStorage', 'localStorage']) {
    try { globalThis[area]?.removeItem('deadlock_ai'); } catch { /* storage blocked */ }
}

const TABS = [
    ['home', '#/', 'Players'],
    ['stats', '#/heroes', 'Stats'],
    ['coach', '#/coach', 'Coach']
];
/** The screens under Stats, by route. */
const STATS = [['heroes', 'Heroes'], ['items', 'Items'], ['matchups', 'Matchups'], ['draft', 'Draft']];

const view = $('#view');
const nav = $('#nav');
const subnav = $('#subnav');

render(nav, TABS.map(([id, href, label]) => html`<a href="${href}" data-tab="${id}">${sign(id)}<span>${label}</span></a>`));
render(subnav, STATS.map(([id, label]) => html`<a href="#/${id}" data-tab="${id}">${label}</a>`));
render($('#settings-link'), icon('settings', 22));
render($('#share'), icon('share', 22));
// The home page goes out as the short address, every other page as itself.
$('#share').addEventListener('click', () => shareLinkOrCopy(document.title, location.href.replace(/#\/?$/, '')));
mountSyncPill($('#sync'));
watchAvatars();
// Following the link would change the hash, which is the route.
$('.skip-link').addEventListener('click', (event) => {
    event.preventDefault();
    view.focus({ preventScroll: true });
    view.scrollIntoView();
});

function showError(root, error, retry) {
    render(root, errorBox(error));
    $('[data-retry]', root)?.addEventListener('click', retry, { once: true });
}

async function start() {
    try {
        await loadAssets();
    } catch (error) {
        showError(view, error, start);
        return;
    }
    let first = true;
    startRouter(view, {
        onRoute({ name, tab }) {
            subnav.hidden = tab !== 'stats';
            document.querySelectorAll('#nav a, #subnav a').forEach((link) => {
                const here = link.dataset.tab === (link.parentElement === nav ? tab : name);
                if (here) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
            });
            // Move focus to the new screen for keyboard and screen-reader users, but not on first load.
            if (!first) view.focus({ preventScroll: true });
            first = false;
        },
        onError: showError
    });
    onPlayers((event) => {
        if (event.type !== 'matches') return;
        const { player, fresh } = event;
        // That player's own page shows new matches by itself.
        if (location.hash.startsWith(`#/player/${player.accountId}`)) return;
        toast(`${plural(fresh.length, 'new match', 'new matches')} for ${player.label}`, { href: `#/player/${player.accountId}`, label: 'Open' });
    });
    startBackgroundSync();
    store.prune();
}

start();

const local = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && !local) window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));

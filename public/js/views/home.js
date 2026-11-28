// Home: player search front and centre, quick links, and a live meta snapshot.

import { apiGet } from '../api.js';
import { loadHeroes, hero } from '../assets.js';
import { searchBoxHTML, bindSearchBox, quickAccessHTML, bindQuickAccess } from '../search-box.js';
import { esc, fmtPct, fmtCompact, wrClass } from '../util.js';
import { heroIcon, navigate, href, skeletonRows } from '../ui.js';

let root;
let quickEl;
let metaEl;
let metaLoaded = false;

/** Start of a window at UTC midnight, so the same query (and the API's cache of it) is reused all day. */
function since(days) {
    const now = Math.floor(Date.now() / 1000);
    return Math.floor((now - days * 86400) / 86400) * 86400;
}

async function loadMeta() {
    metaEl.innerHTML = skeletonRows(5);
    try {
        const [stats] = await Promise.all([
            apiGet('/analytics/hero-stats', { params: { min_unix_timestamp: since(7) }, ttl: 30 * 60_000 }),
            loadHeroes(),
        ]);
        const total = stats.reduce((s, r) => s + r.matches, 0) / 12;
        const top = stats
            .filter((r) => r.matches >= 1000)
            .map((r) => ({ id: r.hero_id, wr: (r.wins / r.matches) * 100, pick: total ? (r.matches / total) * 100 : 0, n: r.matches }))
            .sort((a, b) => b.wr - a.wr)
            .slice(0, 5);
        metaEl.innerHTML = top.length
            ? `<ol class="mini-list">${top
                  .map(
                      (r) => `
                <li><a href="${href('item-stats', r.id)}" class="mini-row">
                    ${heroIcon(r.id, { size: 36 })}
                    <span class="mini-name">${esc(hero(r.id).name)}</span>
                    <span class="mini-sub">${fmtPct(r.pick)} pick · ${fmtCompact(r.n)}</span>
                    <b class="${wrClass(r.wr)}">${fmtPct(r.wr)}</b>
                </a></li>`
                  )
                  .join('')}</ol>`
            : '<p class="muted small">Not enough recent data.</p>';
        metaLoaded = true;
    } catch {
        metaEl.innerHTML = '<p class="muted small">Meta snapshot unavailable right now. <a href="#hero-stats">Open hero stats</a></p>';
    }
}

function renderQuick() {
    quickEl.innerHTML = quickAccessHTML();
}

function mount(el) {
    root = el;
    root.innerHTML = `
        <section class="home-hero">
            <h1 class="home-title">Deadlock <span>stats</span></h1>
            <p class="home-sub">Look up any player by Steam name, break down any match, and see what's winning right now.</p>
            ${searchBoxHTML()}
            <div data-quick></div>
        </section>

        <div class="home-grid">
            <form class="card home-card" data-home-match novalidate>
                <h2 class="card-title">Analyze a match</h2>
                <p class="muted small">Teams, ranks, damage and a team-balance check.</p>
                <div class="inline-form">
                    <label class="sr-only" for="home-match-id">Match ID</label>
                    <input id="home-match-id" class="input" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="go" placeholder="Match ID">
                    <button class="btn" type="submit">Go</button>
                </div>
            </form>

            <section class="card home-card">
                <div class="card-title-row">
                    <h2 class="card-title">Top win rates · 7d</h2>
                    <a class="link" href="#hero-stats">All heroes →</a>
                </div>
                <div data-meta></div>
            </section>

            <a class="card home-card nav-card" href="#item-stats">
                <h2 class="card-title">Item stats →</h2>
                <p class="muted small">Win rate, pick rate and buy timing for every item, overall or per hero.</p>
            </a>
        </div>`;

    quickEl = root.querySelector('[data-quick]');
    metaEl = root.querySelector('[data-meta]');

    bindSearchBox(root.querySelector('[data-player-search]'), {
        onSelect: (p) => navigate('player-search', p.accountId),
    });
    bindQuickAccess(quickEl, { onPick: (id) => navigate('player-search', id), onChange: renderQuick });

    const matchForm = root.querySelector('[data-home-match]');
    matchForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const id = matchForm.querySelector('input').value.match(/\d{5,12}/)?.[0];
        if (id) navigate('match-search', id);
        else matchForm.querySelector('input').focus();
    });
}

function show() {
    renderQuick();
    if (!metaLoaded) loadMeta();
}

export default { mount, show };

// Item statistics from /v1/analytics/item-stats, optionally for one hero.
// Route: #item-stats            -> all heroes
//        #item-stats/<heroId>   -> one hero (linked from Hero stats)

import { apiGet } from '../api.js';
import { loadHeroes, loadItems, hero } from '../assets.js';
import { esc, img, fmtPct, fmtCompact, fmtInt, fmtDuration, wrClass, store } from '../util.js';
import { loadingHTML, showError, emptyHTML, segmented, bindSegmented, navigate } from '../ui.js';

const PREFS_KEY = 'dlc:item-prefs';
const DAYS = 30;
const prefs = { slot: 'all', tier: 'all', sort: 'winrate', ...store.get(PREFS_KEY, {}) };
let heroId = 0;
let filterText = '';

let root;
let listEl;
let summaryEl;
let heroSelect;
let token = 0;
let rows = [];
let loadedFor = null;

const SLOT_LABEL = { weapon: 'Weapon', vitality: 'Vitality', spirit: 'Spirit' };

const SORTS = {
    winrate: (a, b) => b.winRate - a.winRate,
    pickrate: (a, b) => b.pickRate - a.pickRate,
    matches: (a, b) => b.matches - a.matches,
    buytime: (a, b) => a.buyTime - b.buyTime,
    cost: (a, b) => a.cost - b.cost || a.name.localeCompare(b.name),
    name: (a, b) => a.name.localeCompare(b.name),
};

function rowHTML(r) {
    return `
        <div class="item-row" role="listitem">
            <span class="item-icon slot-${esc(r.slot)}">${img(r.icon || r.card, { alt: '', size: 40 })}</span>
            <span class="ir-name">
                <span class="ir-title">${esc(r.name)}</span>
                <span class="ir-sub"><span class="tier-chip slot-${esc(r.slot)}">T${r.tier}</span> ${fmtInt(r.cost)} souls${r.active ? ' · Active' : ''}</span>
            </span>
            <span class="ir-wr"><b class="${wrClass(r.winRate)}">${fmtPct(r.winRate)}</b><small>win</small></span>
            <span class="ir-stats">
                <span class="ir-col"><b>${fmtPct(r.pickRate)}</b><small>pick</small></span>
                <span class="ir-col"><b>${fmtDuration(r.buyTime)}</b><small>avg buy</small></span>
                <span class="ir-col"><b>${fmtCompact(r.matches)}</b><small>games</small></span>
            </span>
        </div>`;
}

function renderList() {
    const needle = filterText.trim().toLowerCase();
    const list = rows
        .filter((r) => prefs.slot === 'all' || r.slot === prefs.slot)
        .filter((r) => prefs.tier === 'all' || r.tier === Number(prefs.tier))
        .filter((r) => !needle || r.name.toLowerCase().includes(needle))
        .sort(SORTS[prefs.sort] || SORTS.winrate);

    if (!list.length) {
        listEl.innerHTML = emptyHTML('No items match these filters', 'Try another slot, tier or search.');
        return;
    }
    listEl.innerHTML = `<div class="item-list" role="list">${list.map(rowHTML).join('')}</div>
        <p class="muted small note">Expensive late-game items tend to show higher win rates partly because teams that are already ahead can afford them sooner.</p>`;
}

async function load() {
    const key = String(heroId);
    const mine = ++token;
    listEl.innerHTML = loadingHTML('Loading item stats…');
    summaryEl.textContent = '';

    // No time filter: both endpoints default to the last 30 days, and the unfiltered queries are the
    // ones the API keeps warm in its cache. (A custom window on the all-heroes query can time out.)
    const itemParams = heroId ? { hero_id: heroId } : {};

    try {
        const [stats, heroStats, items] = await Promise.all([
            apiGet('/analytics/item-stats', { params: itemParams, ttl: 30 * 60_000, timeout: 25_000 }),
            apiGet('/analytics/hero-stats', { ttl: 30 * 60_000, timeout: 25_000 }),
            loadItems(),
            loadHeroes(),
        ]);
        if (mine !== token) return;

        // Pick rate = share of player-games (for the selected hero, if any) that bought the item.
        const games = heroId
            ? heroStats.find((h) => Number(h.hero_id) === heroId)?.matches || 0
            : heroStats.reduce((s, h) => s + (h.matches || 0), 0);

        rows = stats
            .map((s) => {
                const item = items.get(Number(s.item_id));
                if (!item || !s.matches) return null;
                return {
                    ...item,
                    matches: s.matches,
                    winRate: (s.wins / s.matches) * 100,
                    pickRate: games > 0 ? Math.min(100, (s.matches / games) * 100) : 0,
                    buyTime: s.avg_buy_time_s || 0,
                };
            })
            .filter(Boolean);

        loadedFor = key;
        summaryEl.textContent = `${heroId ? `${hero(heroId).name} · ` : ''}${fmtCompact(games)} player-games · last ${DAYS} days`;
        renderList();
    } catch (error) {
        if (mine !== token) return;
        showError(listEl, error, load, "Couldn't load item stats");
    }
}

async function fillHeroSelect() {
    const heroes = await loadHeroes();
    const options = [...heroes.values()]
        .filter((h) => h.playable)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((h) => `<option value="${h.id}">${esc(h.name)}</option>`)
        .join('');
    heroSelect.innerHTML = `<option value="0">All heroes</option>${options}`;
    heroSelect.value = String(heroId);
}

function savePrefs() {
    store.set(PREFS_KEY, { slot: prefs.slot, tier: prefs.tier, sort: prefs.sort });
}

function mount(el) {
    root = el;
    root.innerHTML = `
        <div class="page-head">
            <h1 class="page-title">Item stats</h1>
            <p class="page-sub">Win rate, pick rate and buy timing for every shop item over the last ${DAYS} days.</p>
        </div>
        <div class="filters card">
            <div class="filter-row">
                <label class="filter">
                    <span class="filter-label">Hero</span>
                    <select id="item-hero" class="input"><option value="0">All heroes</option></select>
                </label>
                <label class="filter">
                    <span class="filter-label">Sort by</span>
                    <select id="item-sort" class="input">
                        <option value="winrate">Win rate</option>
                        <option value="pickrate">Pick rate</option>
                        <option value="matches">Games</option>
                        <option value="buytime">Earliest buy</option>
                        <option value="cost">Cost</option>
                        <option value="name">Name</option>
                    </select>
                </label>
                <label class="filter filter-grow">
                    <span class="filter-label">Find</span>
                    <input id="item-find" class="input" type="search" placeholder="Item name" autocomplete="off" enterkeyhint="search">
                </label>
            </div>
            <div class="filter filter-seg">
                <span class="filter-label">Slot</span>
                ${segmented('slot', [
                    { value: 'all', label: 'All' },
                    { value: 'weapon', label: SLOT_LABEL.weapon },
                    { value: 'vitality', label: SLOT_LABEL.vitality },
                    { value: 'spirit', label: SLOT_LABEL.spirit },
                ], prefs.slot, 'Item slot')}
            </div>
            <div class="filter filter-seg">
                <span class="filter-label">Tier</span>
                ${segmented('tier', [
                    { value: 'all', label: 'All' },
                    { value: '1', label: 'T1' },
                    { value: '2', label: 'T2' },
                    { value: '3', label: 'T3' },
                    { value: '4', label: 'T4' },
                    { value: '5', label: 'T5' },
                ], prefs.tier, 'Item tier')}
            </div>
        </div>
        <p class="muted small summary" data-summary aria-live="polite"></p>
        <div data-list></div>`;

    listEl = root.querySelector('[data-list]');
    summaryEl = root.querySelector('[data-summary]');
    heroSelect = root.querySelector('#item-hero');

    heroSelect.addEventListener('change', () => navigate('item-stats', Number(heroSelect.value) || ''));

    const sort = root.querySelector('#item-sort');
    sort.value = prefs.sort;
    sort.addEventListener('change', () => {
        prefs.sort = sort.value;
        savePrefs();
        if (rows.length) renderList();
    });

    root.querySelector('#item-find').addEventListener('input', (event) => {
        filterText = event.target.value;
        if (rows.length) renderList();
    });

    bindSegmented(root.querySelector('.filters'), (name, value) => {
        prefs[name] = value;
        savePrefs();
        if (rows.length) renderList();
    });

    fillHeroSelect();
}

function show(arg) {
    heroId = Number(arg) > 0 ? Number(arg) : 0;
    if (heroSelect.options.length > 1) heroSelect.value = String(heroId);
    if (loadedFor !== String(heroId) || !rows.length) load();
}

export default { mount, show };

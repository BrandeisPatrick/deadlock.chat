// Hero statistics from /v1/analytics/hero-stats (real kills/deaths/assists, not estimates).
// Route: #hero-stats

import { apiGet } from '../api.js';
import { loadHeroes, loadRanks, hero } from '../assets.js';
import { esc, fmtPct, fmtDec, fmtCompact, wrClass, store } from '../util.js';
import { loadingHTML, showError, emptyHTML, heroIcon, segmented, bindSegmented, href } from '../ui.js';

const PREFS_KEY = 'dlc:hero-prefs';
const prefs = { days: '30', minRank: '0', sort: 'winrate', ...store.get(PREFS_KEY, {}) };
let filterText = '';

let root;
let listEl;
let summaryEl;
let token = 0;
let rows = [];

function tierFor(wr) {
    if (wr >= 53) return 'S';
    if (wr >= 51.5) return 'A';
    if (wr >= 49.5) return 'B';
    if (wr >= 47.5) return 'C';
    return 'D';
}

/**
 * Time filter for a period. 30 days is the API's default window, so we send nothing and share the
 * API's always-warm cache. Other periods start at a UTC midnight so the query repeats all day.
 */
function periodParams(days) {
    if (String(days) === '30') return {};
    const now = Math.floor(Date.now() / 1000);
    return { min_unix_timestamp: Math.floor((now - Number(days) * 86400) / 86400) * 86400 };
}

const SORTS = {
    winrate: (a, b) => b.winRate - a.winRate,
    pickrate: (a, b) => b.pickRate - a.pickRate,
    kda: (a, b) => b.kda - a.kda,
    matches: (a, b) => b.matches - a.matches,
    name: (a, b) => a.name.localeCompare(b.name),
};

function rowHTML(r, index) {
    return `
        <a class="hero-row" href="${href('item-stats', r.id)}" title="Best items for ${esc(r.name)}">
            <span class="hr-rank">${index + 1}</span>
            ${heroIcon(r.id, { size: 40 })}
            <span class="hr-name">
                <span class="hr-title">${esc(r.name)} <span class="tier tier-${r.tier}" title="Tier from win rate">${r.tier}</span></span>
                <span class="hr-sub">${fmtPct(r.pickRate)} pick · ${fmtDec(r.kda)} KDA · ${fmtCompact(r.matches)} games</span>
            </span>
            <span class="hr-wr"><b class="${wrClass(r.winRate)}">${fmtPct(r.winRate)}</b><span class="wr-bar" style="--pct:${Math.max(0, Math.min(100, (r.winRate - 40) * 5))}%" aria-hidden="true"></span></span>
            <span class="hr-col">${fmtPct(r.pickRate)}</span>
            <span class="hr-col">${fmtDec(r.kda)}</span>
            <span class="hr-col">${fmtDec(r.k, 1)}/${fmtDec(r.d, 1)}/${fmtDec(r.a, 1)}</span>
            <span class="hr-col">${fmtCompact(r.souls)}</span>
            <span class="hr-col">${fmtCompact(r.matches)}</span>
        </a>`;
}

function renderList() {
    const needle = filterText.trim().toLowerCase();
    const list = rows.filter((r) => !needle || r.name.toLowerCase().includes(needle)).sort(SORTS[prefs.sort] || SORTS.winrate);
    if (!list.length) {
        listEl.innerHTML = emptyHTML(rows.length ? `No hero matches “${filterText}”` : 'No hero data for these filters');
        return;
    }
    listEl.innerHTML = `
        <div class="hero-table" role="list">
            <div class="hero-row hero-row-head" aria-hidden="true">
                <span class="hr-rank">#</span><span></span><span class="hr-name">Hero</span>
                <span class="hr-wr">Win rate</span><span class="hr-col">Pick</span><span class="hr-col">KDA</span>
                <span class="hr-col">Avg K/D/A</span><span class="hr-col">Avg souls</span><span class="hr-col">Games</span>
            </div>
            ${list.map(rowHTML).join('')}
        </div>`;
}

async function load() {
    const mine = ++token;
    listEl.innerHTML = loadingHTML('Loading hero stats…');
    summaryEl.textContent = '';

    const params = periodParams(prefs.days);
    if (Number(prefs.minRank) > 0) params.min_average_badge = Number(prefs.minRank) * 10 + 1;

    try {
        const [stats, , ranks] = await Promise.all([
            apiGet('/analytics/hero-stats', { params, ttl: 30 * 60_000, timeout: 25_000 }),
            loadHeroes(),
            loadRanks(),
        ]);
        if (mine !== token) return;

        const totalPlayerGames = stats.reduce((s, r) => s + (r.matches || 0), 0);
        const totalMatches = totalPlayerGames / 12; // 12 players per match
        rows = stats
            .filter((r) => r.matches > 0)
            .map((r) => {
                const n = r.matches;
                const winRate = (r.wins / n) * 100;
                return {
                    id: r.hero_id,
                    name: hero(r.hero_id).name,
                    matches: n,
                    winRate,
                    pickRate: totalMatches > 0 ? (n / totalMatches) * 100 : 0,
                    kda: (r.total_kills + r.total_assists) / Math.max(1, r.total_deaths),
                    k: r.total_kills / n,
                    d: r.total_deaths / n,
                    a: r.total_assists / n,
                    souls: r.total_net_worth / n,
                    tier: tierFor(winRate),
                };
            });

        const minTier = Number(prefs.minRank);
        const rankName = ranks.find((r) => r.tier === minTier)?.name;
        const rankLabel = minTier > 0 && rankName ? `${rankName}+` : 'all ranks';
        summaryEl.textContent = rows.length
            ? `${fmtCompact(totalMatches)} matches · last ${prefs.days} days · ${rankLabel}. Tap a hero for their best items.`
            : '';
        renderList();
    } catch (error) {
        if (mine !== token) return;
        showError(listEl, error, load, "Couldn't load hero stats");
    }
}

async function fillRankSelect() {
    const select = root.querySelector('#hero-rank');
    const ranks = await loadRanks();
    const options = ranks
        .filter((r) => r.tier > 0)
        .map((r) => `<option value="${r.tier}">${esc(r.name)}+</option>`)
        .join('');
    select.innerHTML = `<option value="0">All ranks</option>${options}`;
    select.value = prefs.minRank;
    if (select.value !== prefs.minRank) select.value = '0';
}

function savePrefs() {
    store.set(PREFS_KEY, { days: prefs.days, minRank: prefs.minRank, sort: prefs.sort });
}

function mount(el) {
    root = el;
    root.innerHTML = `
        <div class="page-head">
            <h1 class="page-title">Hero stats</h1>
            <p class="page-sub">Win rate, pick rate and KDA for every hero from recent public matches.</p>
        </div>
        <div class="filters card">
            <div class="filter filter-seg">
                <span class="filter-label">Period</span>
                ${segmented('days', [
                    { value: '7', label: '7 days' },
                    { value: '30', label: '30 days' },
                    { value: '90', label: '90 days' },
                ], prefs.days, 'Period')}
            </div>
            <div class="filter-row">
                <label class="filter">
                    <span class="filter-label">Rank</span>
                    <select id="hero-rank" class="input"><option value="0">All ranks</option></select>
                </label>
                <label class="filter">
                    <span class="filter-label">Sort by</span>
                    <select id="hero-sort" class="input">
                        <option value="winrate">Win rate</option>
                        <option value="pickrate">Pick rate</option>
                        <option value="kda">KDA</option>
                        <option value="matches">Games</option>
                        <option value="name">Name</option>
                    </select>
                </label>
                <label class="filter filter-grow">
                    <span class="filter-label">Find</span>
                    <input id="hero-find" class="input" type="search" placeholder="Hero name" autocomplete="off" enterkeyhint="search">
                </label>
            </div>
        </div>
        <p class="muted small summary" data-summary aria-live="polite"></p>
        <div data-list></div>`;

    listEl = root.querySelector('[data-list]');
    summaryEl = root.querySelector('[data-summary]');

    const sort = root.querySelector('#hero-sort');
    sort.value = prefs.sort;
    sort.addEventListener('change', () => {
        prefs.sort = sort.value;
        savePrefs();
        renderList();
    });

    root.querySelector('#hero-rank').addEventListener('change', (event) => {
        prefs.minRank = event.target.value;
        savePrefs();
        load();
    });

    root.querySelector('#hero-find').addEventListener('input', (event) => {
        filterText = event.target.value;
        if (rows.length) renderList();
    });

    bindSegmented(root.querySelector('.filters'), (name, value) => {
        prefs[name] = value;
        savePrefs();
        load();
    });

    fillRankSelect();
}

function show() {
    if (!rows.length) load();
}

export default { mount, show };

/** Hero statistics: how often each hero wins and is picked, at a chosen rank and period. */
import { heroIcon, html, loadStyles, on, openSheet, errorBox, emptyBox, debounce, render, skeleton, stat, $ } from '../core/ui.js';
import { ensureHeroes, hero, heroList } from '../core/assets.js';
import { daysAgo, getHeroStats, getHeroTrend } from '../core/deadlock.js';
import { replaceQuery } from '../core/router.js';
import { onStatus } from '../core/sync.js';
import { compact, fixed, num, pct, points, safeUrl } from '../lib/format.js';
import { LOW_SAMPLE } from '../lib/stats.js';
import { apiFilters, countText, describe, filterQuery, RANK_MEANING, readFilters, searchField, select, timeAndRank } from '../stats/filters.js';
import { averageHero, dailyResults, heroNumbers, matchCount, trendOf } from '../stats/hero-numbers.js';
import { announce, BUSY_TEXT, createLoader, freshText } from '../stats/loader.js';
import { focusKey, onSort, plusMinus, readSort, redraw, sortControl, sortQuery, sortRows, splitFew, table } from '../stats/table.js';
import { readout, sharedSpan, sparkline, trendChart, trendPoints } from '../stats/trend-chart.js';

export const title = 'Heroes';

const TREND_DAYS = 30;
const DEFAULT_SORT = 'rate';

function changeText({ change, certain }) {
    if (change === null) return html`<span class="muted">–</span>`;
    return html`<span class="change ${certain ? (change > 0 ? 'pos' : 'neg') : 'muted'}">${points(change)}</span>`;
}

// The no-break spaces keep short headings on one line; long ones may wrap.
const COLUMNS = [
    { key: 'name', label: 'Hero', first: 'asc', value: (r) => r.name, cell: (r) => html`<span class="place">${r.place ?? '–'}</span>${heroIcon(r.id, 'sm')}<span>${r.name}</span>` },
    { key: 'rate', label: 'Win\u00a0rate', rate: true, value: (r) => r.rate, cell: (r) => html`<b>${pct(r.rate)}</b>${plusMinus(r)}` },
    { key: 'change', label: '7-day change', value: (r) => r.trend?.change ?? null, cell: (r) => (r.trend ? html`<span class="change-cell">${sparkline(r.trend.line, r.span)}${changeText(r.trend)}</span>` : '') },
    { key: 'pick', label: 'Pick\u00a0rate', value: (r) => r.pick, cell: (r) => pct(r.pick) },
    { key: 'kda', label: 'KDA', value: (r) => r.kda, cell: (r) => fixed(r.kda, 2) },
    { key: 'kills', label: 'Kills', value: (r) => r.kills, cell: (r) => fixed(r.kills) },
    { key: 'deaths', label: 'Deaths', value: (r) => r.deaths, cell: (r) => fixed(r.deaths) },
    { key: 'assists', label: 'Assists', value: (r) => r.assists, cell: (r) => fixed(r.assists) },
    { key: 'souls', label: 'Souls', value: (r) => r.souls, cell: (r) => num(r.souls) },
    { key: 'lastHits', label: 'Last\u00a0hits', value: (r) => r.lastHits, cell: (r) => num(r.lastHits) },
    { key: 'heroDamage', label: 'Hero damage', value: (r) => r.heroDamage, cell: (r) => num(r.heroDamage) },
    { key: 'objectiveDamage', label: 'Objective damage', value: (r) => r.objectiveDamage, cell: (r) => num(r.objectiveDamage) },
    { key: 'matches', label: 'Matches', value: (r) => r.matches, cell: (r) => compact(r.matches) }
];

const TYPES = [['', 'All types'], ['assassin', 'Assassins'], ['brawler', 'Brawlers'], ['healer', 'Healers'], ['marksman', 'Marksmen'], ['mystic', 'Mystics']];
const FEW_TEXT = `Under ${LOW_SAMPLE} matches: too few to rank`;

const typeName = (type) => (type ? `${type[0].toUpperCase()}${type.slice(1)}` : '');
const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;

function phoneRow(row, column) {
    const byRate = ['name', 'rate', 'change'].includes(column.key);
    return html`<li><button type="button" class="list-row stats-row hero-row" data-open="${row.id}" data-key="open-${row.id}" aria-haspopup="dialog">
        <span class="place">${row.place ?? '–'}</span>${heroIcon(row.id)}
        <span class="grow stack-tight"><strong>${row.name}</strong><span class="meta">${byRate ? `${pct(row.pick)} picked` : `${pct(row.rate)} win rate`}</span></span>
        ${row.trend ? html`<span class="row-trend">${sparkline(row.trend.line, row.span)}<small><span class="sr-only">7-day change </span>${changeText(row.trend)}</small></span>` : ''}
        <span class="row-value">${byRate ? html`<b><span class="sr-only">win rate </span>${pct(row.rate)}</b>${plusMinus(row)}` : html`<b>${column.cell(row)}</b>`}</span>
    </button></li>`;
}

function phoneList({ ranked, few }, column, hasTrend) {
    const label = ['name', 'change'].includes(column.key) ? 'Win rate' : column.label;
    return html`<div class="stats-legend" aria-hidden="true"><span class="grow">Hero</span>${hasTrend ? html`<span class="row-trend">7 days</span>` : ''}<span class="row-value">${label}</span></div>
        <ol class="list">${ranked.map((r) => phoneRow(r, column))}${few.length ? html`<li class="stats-few">${FEW_TEXT}</li>${few.map((r) => phoneRow(r, column))}` : ''}</ol>`;
}

/** chart: markup of the trend, or of its placeholder while it loads. */
function details(row, average, count, shown, chart) {
    const against = (value) => `average ${value}`;
    return html`<div class="row">${heroIcon(row.id, 'lg')}<div class="stack-tight"><p>${hero(row.id).role || typeName(row.type)}</p>
            <p class="muted small">${row.winPlace ? `${ordinal(row.winPlace)} of ${count} by win rate. ` : `${FEW_TEXT}. `}${describe(shown)}.</p></div></div>
        <dl class="stats">${stat('Win rate', pct(row.rate), plusMinus(row) ? html`${plusMinus(row)} points` : `${compact(row.matches)} matches`)}
            ${stat('Pick rate', pct(row.pick), 'of all matches')}${stat('KDA', fixed(row.kda, 2), against(fixed(average.kda, 2)))}</dl>
        ${chart}
        <section class="stack"><h3>In an average match</h3><dl class="stats match-stats">
            ${stat('Kills', fixed(row.kills), against(fixed(average.kills)))}${stat('Deaths', fixed(row.deaths), against(fixed(average.deaths)))}${stat('Assists', fixed(row.assists), against(fixed(average.assists)))}
            ${stat('Souls', num(row.souls), against(num(average.souls)))}${stat('Last hits', num(row.lastHits), against(num(average.lastHits)))}
            ${stat('Hero damage', num(row.heroDamage), against(num(average.heroDamage)))}${stat('Objective damage', num(row.objectiveDamage), against(num(average.objectiveDamage)))}</dl></section>`;
}

function meanings(trendDays) {
    const until = dayRange(1, 7);
    const before = dayRange(8, 14);
    return html`<details class="stats-more"><summary>What the numbers mean</summary><dl class="meanings">
        <dt>Win rate</dt><dd>Share of the hero's matches that were won. A figure such as ±2.1 appears when there are few matches: the true value is probably within that many points.</dd>
        <dt>Pick rate</dt><dd>Share of matches that had this hero in them, on either team. Each match has 12 heroes, so the average hero is in about ${pct(12 / heroList().length, 0)}.</dd>
        <dt>7-day change</dt><dd>Win rate of the last seven full days (${until}) minus the seven days before (${before}), in points. Grey changes are small enough to be chance. The line covers the last ${trendDays} days as a 7-day average, on the same scale for every hero.</dd>
        <dt>KDA</dt><dd>Kills plus assists, divided by deaths.</dd>
        <dt>Souls, last hits and damage</dt><dd>Averages per match. Souls is everything earned by the end. Objective damage is damage to enemy objectives, such as guardians and walkers.</dd>
        <dt>Rank</dt><dd>${RANK_MEANING}</dd>
    </dl></details>`;
}

function dayRange(from, to) {
    const name = (n) => new Date(daysAgo(n) * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    return `${name(to)} to ${name(from)}`;
}

/** Gunslinger, Skyrunner, Swan, Druid, Graf and Fortuna: their portrait is only their name on a grey square. */
const NO_PORTRAIT = new Set([38, 70, 71, 73, 74, 75]);

/** Heroes that are in the game files but cannot be picked. Test entries carry their class name. */
async function unreleasedHeroes() {
    const response = await fetch('./data/heroes.json');
    if (!response.ok) throw new Error('Could not load the hero list');
    return (await response.json())
        .filter((h) => !h.playable && safeUrl(h.icon) && !NO_PORTRAIT.has(h.id) && h.name && !/^hero_/.test(h.name))
        .sort((a, b) => a.name.localeCompare(b.name));
}

export async function mount(root, { query, signal }) {
    await loadStyles('heroes');
    if (signal.aborted) return undefined;

    const view = {
        ...readFilters(query),
        type: TYPES.some(([type]) => type === query.get('type')) ? query.get('type') : '',
        search: query.get('q') ?? '',
        sort: readSort(query, COLUMNS, DEFAULT_SORT),
        open: Number(query.get('hero')) || null
    };
    let sheet = null;
    let entries = [];
    const wide = matchMedia('(min-width: 860px)');

    render(root, html`<div class="page-head"><h1>Heroes</h1><p>Which heroes win, and how often they are picked. Set your rank first: some heroes are strong at one rank and weak at another.</p></div>
        <section class="section">
            <div class="stats-bar">${searchField('Find a hero', view.search)}<div class="filters">${timeAndRank(view)}${select('type', 'Hero type', TYPES, view.type)}</div></div>
            <div class="stats-head"><p class="fresh" role="status" data-status></p><div class="only-narrow" data-sorting></div></div>
            <div data-list>${skeleton(8)}</div>
        </section>
        <section class="section stats-foot">${meanings(TREND_DAYS)}
            <details class="stats-more" data-unreleased><summary>Unreleased heroes</summary><div data-unreleased-list></div></details></section>`);
    const list = $('[data-list]', root);

    const stats = createLoader(signal, draw);
    const trend = createLoader(signal, () => stats.state.parts && draw());

    /** Trends belong to a rank; those of another rank must not appear next to these win rates. */
    function currentTrends() {
        const { parts, shown } = trend.state;
        return parts && shown.rank === stats.state.shown?.rank ? dailyResults(parts.rows.data, daysAgo(0)) : null;
    }

    function drawStatus() {
        const { parts, shown, loading } = stats.state;
        announce($('[data-status]', root), loading ? BUSY_TEXT : parts ? `${countText(matchCount(parts.rows.data), shown)}.\n${freshText(parts.rows)}` : '');
    }

    function draw() {
        const { state } = stats;
        drawStatus();
        list.setAttribute('aria-busy', String(state.loading));
        if (state.error) {
            entries = [];
            render(list, errorBox(state.error));
            return;
        }
        if (!state.parts) {
            render(list, skeleton(8));
            return;
        }
        prepare();
        drawList();
        drawSheet();
    }

    /** Works out the rows with their trend and place; places count all heroes, not just those searched for. */
    function prepare() {
        const daily = currentTrends();
        entries = heroNumbers(stats.state.parts.rows.data, (id) => hero(id));
        if (daily) {
            entries.forEach((row) => { row.trend = trendOf(daily.get(row.id) ?? []); });
            const span = sharedSpan(entries.map((row) => row.trend));
            entries.forEach((row) => { row.span = span; });
        }
        const setPlaces = (column, field) => splitFew(sortRows(entries, column, 'desc'), column).ranked.forEach((row, i) => { row[field] = i + 1; });
        setPlaces(COLUMNS.find((c) => c.key === DEFAULT_SORT), 'winPlace');
        const column = sortColumn();
        if (column.key === 'name') entries.forEach((row) => { row.place = row.winPlace; }); else setPlaces(column, 'place');
    }

    const hasTrend = () => trend.state.loading || Boolean(trend.state.parts);
    const columns = () => COLUMNS.filter((c) => c.key !== 'change' || hasTrend());
    const sortColumn = () => columns().find((c) => c.key === view.sort.key) ?? COLUMNS.find((c) => c.key === DEFAULT_SORT);

    function drawList() {
        const column = sortColumn();
        const sort = { key: column.key, dir: view.sort.dir };
        const text = view.search.trim().toLowerCase();
        const rows = sortRows(entries.filter((r) => (!view.type || r.type === view.type) && r.name.toLowerCase().includes(text)), column, sort.dir);
        redraw($('[data-sorting]', root), sortControl(columns(), sort));
        if (!entries.length) {
            render(list, emptyBox('No matches with these filters', 'Try a longer period or a wider rank.', html`<button class="btn" type="button" data-reset>Show all ranks, 30 days</button>`));
        } else if (!rows.length) {
            render(list, emptyBox('No hero fits', text ? `Nothing found for “${view.search.trim()}”${view.type ? ' in this hero type' : ''}.` : '', html`<button class="btn" type="button" data-clear>Clear search and type</button>`));
        } else {
            const parts = splitFew(rows, column);
            redraw(list, wide.matches
                ? table({ caption: 'Hero statistics', columns: columns(), sort, fewText: FEW_TEXT, ...parts })
                : phoneList(parts, column, hasTrend()));
        }
    }

    function drawSheet() {
        if (!view.open) return;
        const known = heroList().some((h) => h.id === view.open);
        if (!known) { closeSheet(); return; }
        if (!sheet) {
            sheet = openSheet(hero(view.open).name, html`<div class="stack sheet-hero" data-hero-sheet></div>
                <div class="row row-wrap"><a class="btn btn-primary" href="#/matchups/${view.open}">Matchups</a><a class="btn" href="#/items?${itemQuery()}">What to buy</a></div>`, { onClose: closeSheet });
            on(sheet.body, 'pointermove', '[data-area]', readChart);
            on(sheet.body, 'pointerdown', '[data-area]', readChart);
        }
        const row = entries.find((r) => r.id === view.open);
        const { parts, shown } = stats.state;
        const days = currentTrends()?.get(view.open);
        const chart = days ? trendChart(trendPoints(days)) : trend.state.loading ? skeleton(1, 'card') : '';
        render($('[data-hero-sheet]', sheet.body), row
            ? details(row, averageHero(parts.rows.data), entries.filter((r) => r.winPlace).length, shown, chart)
            : emptyBox('No matches with these filters', 'Try a longer period or a wider rank.'));
    }

    function itemQuery() {
        const { days, rank } = filterQuery(view);
        return new URLSearchParams({ hero: view.open, ...(days && { days }), ...(rank && { rank }) }).toString();
    }

    /** Also runs when the user follows a link in the sheet: the address then belongs to the next view. */
    function closeSheet() {
        const id = view.open;
        sheet = null;
        view.open = null;
        if (signal.aborted) return;
        replaceQuery({ hero: null });
        if (document.activeElement === document.body) focusKey(list, `open-${id}`);
    }

    function readChart(event, area) {
        const box = area.getBoundingClientRect();
        const days = trendPoints(currentTrends()?.get(view.open) ?? []);
        if (!days.length) return;
        const at = Math.round(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * (days.length - 1));
        const cross = $('[data-cross]', area);
        cross.hidden = false;
        cross.style.left = `${(at / (days.length - 1)) * 100}%`;
        render($('[data-readout]', sheet.body), readout(days[at]));
    }

    async function heroStats(options) {
        const result = await getHeroStats(apiFilters(view), options);
        await ensureHeroes(result.data.map((r) => r.hero_id));
        return result;
    }

    function load() {
        stats.run({ days: view.days, rank: view.rank }, { rows: heroStats }).then(() => {
            const { wanted, error } = trend.state;
            if (signal.aborted || !stats.state.parts || (wanted?.rank === view.rank && !error)) return;
            trend.run({ rank: view.rank }, { rows: (options) => getHeroTrend(TREND_DAYS, apiFilters({ days: TREND_DAYS, rank: view.rank }), options) });
        });
    }

    function setSort(sort) {
        view.sort = sort;
        replaceQuery(sortQuery(sort, COLUMNS, DEFAULT_SORT));
        if (stats.state.parts) { prepare(); drawList(); }
    }

    function setSearch(entry) {
        Object.assign(view, entry);
        replaceQuery({ q: view.search.trim(), type: view.type });
        if (stats.state.parts) drawList();
    }

    on(root, 'change', '[data-filter]', (event, target) => {
        const name = target.dataset.filter;
        if (name === 'type') { setSearch({ type: target.value }); return; }
        view[name] = name === 'days' ? Number(target.value) : target.value;
        replaceQuery(filterQuery(view));
        load();
    });
    const search = debounce((value) => { if (!signal.aborted) setSearch({ search: value }); }, 120);
    on(root, 'input', '[data-search]', (event, target) => search(target.value));
    onSort(root, COLUMNS, () => view.sort, setSort);
    on(root, 'click', '[data-retry]', load);
    on(root, 'click', '[data-clear]', () => {
        $('[data-search]', root).value = '';
        $('[data-filter="type"]', root).value = '';
        setSearch({ search: '', type: '' });
    });
    on(root, 'click', '[data-reset]', () => {
        $('[data-filter="days"]', root).value = '30';
        $('[data-filter="rank"]', root).value = '';
        Object.assign(view, { days: 30, rank: '' });
        replaceQuery(filterQuery(view));
        load();
    });
    on(root, 'click', '[data-open]', (event, target) => {
        view.open = Number(target.dataset.open);
        replaceQuery({ hero: view.open });
        drawSheet();
    });

    const unreleased = $('[data-unreleased]', root);
    async function showUnreleased() {
        if (!unreleased.open || unreleased.dataset.done) return;
        const box = $('[data-unreleased-list]', root);
        render(box, skeleton(2));
        try {
            const heroes = await unreleasedHeroes();
            if (signal.aborted) return;
            unreleased.dataset.done = 'yes';
            render(box, html`<p class="muted small">Found in the game files. Nobody can pick them, so there are no statistics, and they may never be released.</p>
                <ul class="hero-grid">${heroes.map((h) => html`<li class="hero-pick">${heroIcon(h.id, 'lg')}<span>${h.name}</span></li>`)}</ul>`);
        } catch {
            if (!signal.aborted) render(box, html`<div class="notice notice-error" role="alert"><strong>That did not load</strong><button class="btn" type="button" data-retry-unreleased>Try again</button></div>`);
        }
    }
    unreleased.addEventListener('toggle', showUnreleased);
    on(unreleased, 'click', '[data-retry-unreleased]', showUnreleased);

    wide.addEventListener('change', () => stats.state.parts && drawList(), { signal });
    const stopStatus = onStatus(drawStatus);
    load();
    return () => { search.cancel(); stopStatus(); };
}

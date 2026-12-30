/** Player profile: form, heroes, people played with, and match history. */
import { readyMatches } from '../ai/site.js';
import { getConnections, getHistory, getPlayerDamage, getProfiles, getRanks } from '../core/deadlock.js';
import { ensureHeroes, hero } from '../core/assets.js';
import { isSaved, LIMIT, onPlayers, removePlayer, savedPlayers, savePlayer } from '../core/players.js';
import { replaceQuery, updateState } from '../core/router.js';
import { mountSearch, refreshRecent, shownName } from '../core/search.js';
import { minutes, onStatus, status } from '../core/sync.js';
import {
    avatar, emptyBox, errorBox, gradeTile, heroIcon, html, icon, loadStyles, on, rankTag, render, resultWord, segmented, shareLinkOrCopy, skeleton, stat, tierMark, tierRule, toast, $, $$
} from '../core/ui.js';
import { clock, fixed, num, pct, plural, safeUrl, timeAgo } from '../lib/format.js';
import { byHero, streak, summarize } from '../lib/history.js';
import { margin } from '../lib/stats.js';
import { parseQuery, profileUrl } from '../lib/steam-id.js';
import { earlier, gradeMatch, isStandard } from '../lib/tiers.js';

export const title = 'Player';

const MODES = { ranked: 'Ranked', unranked: 'Unranked', brawl: 'Street Brawl', other: 'Private and special' };
const WINDOWS = [[20, 'Last 20'], [50, '50'], [100, '100'], ['all', 'All']];
const TABS = [['matches', 'Matches'], ['heroes', 'Heroes'], ['people', 'Played with'], ['trend', 'Trend']];
/** The match history shows one of these at a time. Regular is everything but Street Brawl. */
const GAMES = [['regular', 'Regular'], ['brawl', 'Street Brawl']];
const PAGE = 10;
const MARKS = 20;
const TOP_HEROES = 6;
const TOP_PEOPLE = 5;
const THIN = 10;
const REFRESH_MS = minutes(5);
const REFRESH_FAILED = 'Could not refresh';

const wide = matchMedia('(min-width: 860px)');

/* ---------- Data ---------- */

const modeOf = (match) => (match.gameMode === 4 ? 'brawl' : { 1: 'unranked', 4: 'ranked' }[match.matchMode] ?? 'other');

/** Account id in the address: an account id, a SteamID64 or a SteamID3. Null when it is none of them. */
function readId(param = '') {
    if (/^\d{1,10}$/.test(param)) {
        const id = Number(param);
        return id > 0 && id <= 0xffffffff ? id : null;
    }
    return parseQuery(param).accountId ?? null;
}

function readFilters(query) {
    const last = query.get('last');
    const heroId = Number(query.get('hero'));
    return {
        mode: Object.hasOwn(MODES, query.get('mode') ?? '') ? query.get('mode') : '',
        hero: Number.isInteger(heroId) && heroId > 0 ? heroId : 0,
        last: last === 'all' ? 'all' : [50, 100].includes(Number(last)) ? Number(last) : 20
    };
}

/**
 * Win rate over the `span` matches up to each match of the window, oldest first.
 * matches holds scored matches only, newest first, and reaches past the window, so the first points are complete too.
 */
function rollingWinRate(matches, count, span) {
    const points = [];
    let wins = 0;
    for (let i = matches.length - 1; i >= 0; i -= 1) {
        wins += matches[i].win ? 1 : 0;
        if (i + span < matches.length) wins -= matches[i + span].win ? 1 : 0;
        if (i < count && i + span <= matches.length) points.push({ match: matches[i], rate: wins / span });
    }
    return points;
}

const DAY = { weekday: 'short', month: 'short', day: 'numeric' };
const dayKey = (ms) => new Date(ms).toDateString();
const shortDay = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
const timeOfDay = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

function dayName(ms) {
    if (dayKey(ms) === dayKey(Date.now())) return 'Today';
    if (dayKey(ms) === dayKey(Date.now() - 86_400_000)) return 'Yesterday';
    const sameYear = new Date(ms).getFullYear() === new Date().getFullYear();
    return new Date(ms).toLocaleDateString('en-US', sameYear ? DAY : { ...DAY, year: 'numeric' });
}

function byDay(matches) {
    const days = [];
    for (const match of matches) {
        const key = dayKey(match.startMs);
        if (days.at(-1)?.key !== key) days.push({ key, matches: [] });
        days.at(-1).matches.push(match);
    }
    return days;
}

const soulsPerMin = (m) => (m.durationS ? m.souls / (m.durationS / 60) : NaN);
const winLoss = ({ wins, losses }) => `${num(wins)}–${num(losses)}`;

/* ---------- Redrawing in place ---------- */

const drawn = new WeakMap();

/** Selector that finds the same control again after a redraw. */
function selectorOf({ dataset }) {
    if (dataset.key) return `[data-key="${CSS.escape(dataset.key)}"]`;
    return dataset.seg ? `[data-seg="${dataset.seg}"][data-value="${dataset.value}"]` : '';
}

/** Renders only when the markup changed, and gives focus back to the same control. Returns whether it rendered. */
function redraw(element, fragment) {
    const markup = String(html`${fragment}`);
    if (drawn.get(element) === markup) return false;
    drawn.set(element, markup);
    const focused = element.contains(document.activeElement) ? selectorOf(document.activeElement) : '';
    render(element, fragment);
    if (focused) $(focused, element)?.focus({ preventScroll: true });
    return true;
}

/** Runs a change that may add rows higher up, and keeps what the user is looking at where it was. */
function keepPlace(root, change) {
    const top = $('.topbar').getBoundingClientRect().bottom;
    const anchor = $$('[data-place]', root).find((element) => element.getBoundingClientRect().bottom > top);
    const before = anchor?.getBoundingClientRect().top;
    change();
    const after = anchor && $(`[data-place="${CSS.escape(anchor.dataset.place)}"]`, root);
    if (after) window.scrollBy({ top: after.getBoundingClientRect().top - before, behavior: 'instant' });
}

/* ---------- Trend chart ---------- */

function trendScale(rates) {
    const low = Math.min(0.5, ...rates);
    const high = Math.max(0.5, ...rates);
    const step = high - low > 0.35 ? 0.25 : 0.1;
    // The rounding undoes floating-point dust, which would otherwise add an empty step.
    const from = Math.max(0, Math.floor(Number((low / step - 0.2).toFixed(4))) * step);
    const to = Math.min(1, Math.ceil(Number((high / step + 0.2).toFixed(4))) * step);
    const ticks = Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
    return { ticks, y: (rate) => ((to - rate) / (to - from)) * 100 };
}

const percentText = (rate) => pct(rate, 0);

function trendChart(series, span) {
    const { ticks, y } = trendScale(series.map((point) => point.rate));
    const x = (index) => (index / (series.length - 1)) * 100;
    const at = (index) => `${x(index).toFixed(2)} ${y(series[index].rate).toFixed(2)}`;
    const last = series.length - 1;
    const lowest = series.reduce((a, b) => (b.rate < a.rate ? b : a));
    const highest = series.reduce((a, b) => (b.rate > a.rate ? b : a));
    return html`<div class="section-head"><h2>Win rate</h2><p>${span} matches per point</p></div>
        <p class="trend-readout"><strong class="mono" data-trend-value>${percentText(series[last].rate)}</strong><span class="muted" data-trend-text>${trendText(series, last)}</span></p>
        <p class="sr-only">Over ${plural(series.length, 'match', 'matches')} the win rate of the latest ${span} went from ${percentText(series[0].rate)} on ${shortDay(series[0].match.startMs)} to ${percentText(series[last].rate)} on ${shortDay(series[last].match.startMs)}. Lowest ${percentText(lowest.rate)} on ${shortDay(lowest.match.startMs)}, highest ${percentText(highest.rate)} on ${shortDay(highest.match.startMs)}.</p>
        <div class="trend" data-key="trend" tabindex="0" role="slider" aria-label="Win rate trend, oldest match to newest" aria-valuemin="1" aria-valuemax="${series.length}" aria-valuenow="${series.length}" aria-valuetext="${percentText(series[last].rate)}, ${trendText(series, last)}">
            <div class="trend-plot">
                ${ticks.map((tick) => html`<div class="trend-grid${Math.abs(tick - 0.5) < 0.001 ? ' trend-even' : ''}" style="top:${y(tick).toFixed(2)}%"><span>${percentText(tick)}</span></div>`)}
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M${series.map((_, i) => at(i)).join('L')}"/></svg>
                <i class="trend-cross" style="left:100%"></i><i class="trend-dot" style="left:100%;top:${y(series[last].rate).toFixed(2)}%"></i>
            </div>
            <div class="trend-dates" aria-hidden="true"><span>${shortDay(series[0].match.startMs)}</span><span>${shortDay(series[last].match.startMs)}</span></div>
        </div>`;
}

function trendText(series, index) {
    const { match } = series[index];
    return index === series.length - 1 ? 'now' : `after ${shortDay(match.startMs)}, ${match.win ? 'win' : 'loss'} as ${hero(match.heroId).name}`;
}

/** Moves the marker with the pointer or the arrow keys. */
function wireTrend(element, series) {
    const { y } = trendScale(series.map((point) => point.rate));
    const slider = $('.trend', element);
    const plot = $('.trend-plot', element);
    const last = series.length - 1;
    let index = last;
    const select = (next) => {
        index = Math.min(last, Math.max(0, next));
        const left = `${(index / last) * 100}%`;
        $('.trend-cross', plot).style.left = left;
        Object.assign($('.trend-dot', plot).style, { left, top: `${y(series[index].rate)}%` });
        $('[data-trend-value]', element).textContent = percentText(series[index].rate);
        $('[data-trend-text]', element).textContent = trendText(series, index);
        slider.setAttribute('aria-valuenow', String(index + 1));
        slider.setAttribute('aria-valuetext', `${percentText(series[index].rate)}, ${trendText(series, index)}`);
        slider.classList.toggle('reading', index !== last);
    };
    const follow = (event) => {
        const box = plot.getBoundingClientRect();
        select(Math.round(((event.clientX - box.left) / box.width) * last));
    };
    slider.addEventListener('pointermove', follow);
    slider.addEventListener('pointerdown', follow);
    slider.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse') select(last); });
    slider.addEventListener('blur', () => select(last));
    slider.addEventListener('keydown', (event) => {
        const next = { ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, PageDown: index - 10, PageUp: index + 10, Home: 0, End: last }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        select(next);
    });
}

/* ---------- Pieces ---------- */

/** Change since the previous window: "+4.1 points vs previous" or "Same as previous". The caller adds the window size. */
function changeText(change, format, unit) {
    const size = format(Math.abs(change));
    return Number(size) === 0 ? 'Same as previous' : `${change > 0 ? '+' : '−'}${size}${unit} vs previous`;
}

const kdaText = (m) => `${m.kills}/${m.deaths}/${m.assists}`;
const matchHref = (match, accountId) => `#/match/${match.matchId}?focus=${accountId}`;

function dayScore(matches) {
    const { wins, losses, scored } = summarize(matches);
    const left = matches.length - scored;
    return `${plural(wins, 'win')}, ${plural(losses, 'loss', 'losses')}${left ? `, ${left} not scored` : ''}`;
}

/** One number with its small tier, for the lists. */
const graded = (text, grade) => html`<span class="graded">${text}${tierMark(grade, 'sm')}</span>`;

function matchRows(days, accountId, fresh, gradesOf, reviewed) {
    return days.map(({ key, matches }) => html`<section class="day" data-place="day-${key}">
        <h3><span>${dayName(matches[0].startMs)}</span><small class="muted">${dayScore(matches)}</small></h3>
        <ul class="list">${matches.map((m) => html`<li data-place="${m.matchId}"><a class="list-row match-row" href="${matchHref(m, accountId)}" data-key="m${m.matchId}">
            ${heroIcon(m.heroId)}
            <span class="grow stack-tight">
                <span class="row match-line">${resultWord(m)}<span class="truncate">${hero(m.heroId).name}</span>${fresh.has(m.matchId) ? html`<span class="tag">New</span>` : ''}</span>
                <span class="meta truncate">${modeOf(m) === 'unranked' ? '' : `${MODES[modeOf(m)]} · `}${clock(m.durationS)}${m.abandoned ? ' · left early' : ''}${reviewed.has(m.matchId) ? html` · <span class="has-review">${icon('spark', 12)} <span class="sr-only">AI </span>review</span>` : ''}</span>
            </span>
            <span class="match-numbers"><span class="sr-only">Kills, deaths, assists: </span>${graded(html`<b>${kdaText(m)}</b>`, gradesOf(m).kda)}${graded(html`<span class="meta">${num(soulsPerMin(m))} souls/min</span>`, gradesOf(m).souls)}</span>
        </a></li>`)}</ul>
    </section>`);
}

function matchTable(days, accountId, fresh, gradesOf, reviewed) {
    return html`<div class="table-wrap"><table class="table match-table">
        <thead><tr><th scope="col">Hero</th><th scope="col">Result</th><th scope="col">K/D/A</th><th scope="col">Souls a minute</th><th scope="col">Length</th><th scope="col">Mode</th><th scope="col">Time</th></tr></thead>
        ${days.map(({ key, matches }) => html`<tbody data-place="day-${key}">
            <tr class="day-row"><th colspan="7" scope="rowgroup"><span>${dayName(matches[0].startMs)}</span><small>${dayScore(matches)}</small></th></tr>
            ${matches.map((m) => html`<tr class="match-link" data-place="${m.matchId}">
                <td><a href="${matchHref(m, accountId)}" data-key="m${m.matchId}">${heroIcon(m.heroId, 'sm')}<span class="truncate">${hero(m.heroId).name}</span>${fresh.has(m.matchId) ? html`<span class="tag">New</span>` : ''}${reviewed.has(m.matchId) ? html`<span class="tag">${icon('spark', 12)}AI review</span>` : ''}</a></td>
                <td class="words wrap">${resultWord(m)}</td><td>${graded(kdaText(m), gradesOf(m).kda)}</td><td>${graded(num(soulsPerMin(m)), gradesOf(m).souls)}</td><td>${clock(m.durationS)}</td>
                <td class="words wrap muted">${MODES[modeOf(m)]}${m.abandoned ? ', left early' : ''}</td><td class="words muted">${timeOfDay(m.startMs)}</td>
            </tr>`)}
        </tbody>`)}
    </table></div>`;
}

function heroRow(row) {
    return html`<li><a class="list-row" href="#/matchups/${row.heroId}" data-key="h${row.heroId}">
        ${heroIcon(row.heroId)}
        <span class="grow stack-tight"><strong class="truncate">${hero(row.heroId).name}</strong><span class="meta">${winLoss(row)}, ${pct(row.winRate, 0)} won</span></span>
        <span class="match-numbers"><span><b>${fixed(row.kda, 1)}</b><span class="meta"> KDA</span></span><span class="meta">${num(row.soulsPerMin)} souls/min</span></span>
    </a></li>`;
}

function personRow(person, profile, against) {
    const name = shownName(profile?.name, person.accountId);
    const losses = person.matches - person.wins;
    // A percentage of three matches says nothing, so short records stay as counts.
    const record = person.matches >= THIN ? pct(person.wins / person.matches, 0) : `${person.wins}–${losses}`;
    return html`<li><a class="list-row" href="#/player/${person.accountId}" data-key="p${person.accountId}">
        ${avatar(profile?.avatar, name)}
        <span class="grow stack-tight"><strong class="truncate">${name}</strong><span class="meta">${plural(person.matches, 'match', 'matches')} ${against ? 'against' : 'together'}</span></span>
        <span class="match-numbers"><span class="mono">${record}</span>${person.matches >= THIN ? html`<span class="meta">${person.wins}–${losses}</span>` : ''}</span>
    </a></li>`;
}

/* ---------- View ---------- */

function mountInvalid(root, signal) {
    render(root, html`<section class="section">
        <div class="page-head"><h1>No such player</h1><p>That link does not hold a Steam account ID. Search for the Steam name, or paste a link to the Steam profile.</p></div>
        <div data-search></div>
    </section>`);
    mountSearch($('[data-search]', root), { signal, autofocus: true });
}

export async function mount(root, { params, query, signal }) {
    await Promise.all([loadStyles('player'), loadStyles('home')]);
    if (signal.aborted) return undefined;
    const accountId = readId(params[0]);
    if (!accountId) return mountInvalid(root, signal);
    if (String(accountId) !== params[0]) history.replaceState(history.state, '', `#/player/${accountId}${query.size ? `?${query}` : ''}`);

    const saved = savedPlayers().find((p) => p.accountId === accountId);
    const filters = readFilters(query);
    let tab = TABS.some(([id]) => id === query.get('show')) ? query.get('show') : 'matches';
    let games = query.get('games') === 'brawl' ? 'brawl' : 'regular';
    let profile = null;
    let profileDone = false;
    let badge;
    let matches = null;
    let updatedAt = null;
    // True while saved matches are on screen and newer ones are on their way.
    let old = false;
    // Damage of the matches in the window: the request it belongs to, and its rows once they are here.
    let damage = { key: '' };
    let syncing = false;
    let outcome = '';
    // Kept for the way back from a match or a player, which needs the same rows.
    const { state: left } = history;
    let reviewed = new Set();
    readyMatches(accountId).then((found) => {
        if (signal.aborted || !found.size) return;
        reviewed = found;
        if (matches?.length) drawBody();
    });
    let limit = left?.limit ?? PAGE;
    let allHeroes = Boolean(left?.allHeroes);
    const fresh = new Set();
    const people = { mate: { all: Boolean(left?.allMate) }, enemy: { all: Boolean(left?.allEnemy) } };
    const profiles = new Map();

    render(root, html`<header class="player-head" data-head></header><p class="sr-only" role="status" data-live></p><div class="player-body" data-body></div>`);
    const head = $('[data-head]', root);
    const body = $('[data-body]', root);
    const name = () => shownName(profile?.name ?? saved?.label, accountId);

    function filtered() {
        return matches.filter((m) => (!filters.mode || modeOf(m) === filters.mode) && (!filters.hero || m.heroId === filters.hero));
    }

    const isBrawl = (m) => modeOf(m) === 'brawl';
    /** A mode filter has already picked one kind, and a player with only one kind needs no choice. */
    const splits = () => !filters.mode && matches.some(isBrawl) && !matches.every(isBrawl);
    const inHistory = () => (splits() ? filtered().filter((m) => isBrawl(m) === (games === 'brawl')) : filtered());

    /* Header */

    function syncLine() {
        if (syncing) return 'Refreshing';
        const verb = outcome && outcome !== REFRESH_FAILED ? 'Checked' : 'Updated';
        const { state } = status();
        const now = state === 'offline' ? 'You are offline' : old && state === 'syncing' ? 'Refreshing' : '';
        return [outcome, updatedAt ? `${verb} ${timeAgo(updatedAt)}` : '', now].filter(Boolean).join('. ');
    }

    function drawHead() {
        const keep = isSaved(accountId);
        const known = profileDone || profile || saved;
        const label = savedPlayers().find((p) => p.accountId === accountId)?.label;
        const last = matches?.[0]?.startMs;
        redraw(head, html`
            ${avatar(profile?.avatarLarge || profile?.avatar || saved?.avatar, known ? name() : ' ', 'lg')}
            <div class="player-title">
                <h1>${known ? html`<bdi>${name()}</bdi>` : html`<span class="sr-only">Loading player</span><span class="skeleton player-wait"></span>`}</h1>
                <p class="player-facts">${badge === undefined ? '' : rankTag(badge)}${last ? html`<span>Last played ${timeAgo(last)}</span>` : ''}${label && profile && label !== name().slice(0, 60) ? html`<span>${keep ? 'Saved' : 'Listed'} as <bdi>${label}</bdi></span>` : ''}
                </p>
            </div>
            <div class="player-actions">
                <button class="btn${known && !keep ? ' btn-primary' : ''} player-save" type="button" data-save data-key="save" aria-pressed="${String(keep)}" ${known ? '' : html`disabled`}>${icon('star')}${keep ? 'Saved' : 'Save'}</button>
                <button class="icon-btn" type="button" data-refresh data-key="refresh" aria-label="Refresh" aria-busy="${String(syncing)}">${icon('sync')}</button>
                <button class="icon-btn" type="button" data-share data-key="share" aria-label="Share this player">${icon('share')}</button>
                <a class="icon-btn" href="${profileUrl(accountId)}" target="_blank" rel="noopener noreferrer" data-key="steam" aria-label="Steam profile, opens in a new tab">${icon('external')}</a>
                <p class="player-sync small">${matches || syncing || outcome ? syncLine() : ''}</p>
            </div>`);
    }

    /* Body */

    function drawBody() {
        if (!matches.length) {
            const changed = redraw(body, html`${emptyBox('No matches on record', 'The Deadlock API has not recorded a match for this account. Check that it is the right player, or refresh to ask Steam again.')}<div data-search></div>`);
            if (changed) mountSearch($('[data-search]', body), { signal });
            return;
        }
        if (!$('[data-filters]', body)) {
            render(body, html`<div class="player-filters" data-filters></div>
                <section class="section" data-summary data-place="summary" aria-label="Summary"></section>
                <div class="player-tabs" data-tabs></div>
                <section class="section" data-history data-tab="matches"></section>
                <section class="section" data-heroes data-tab="heroes"></section>
                <div class="player-people" data-tab="people"><section class="section" data-people="mate"></section><section class="section" data-people="enemy"></section></div>
                <div class="section" data-tab="trend"><section class="section" data-more-numbers></section><section class="section" data-trend data-place="trend"></section></div>`);
            drawTabs();
            drawPeople('mate');
            drawPeople('enemy');
        }
        const list = filtered();
        const count = filters.last === 'all' ? list.length : filters.last;
        const inWindow = list.slice(0, count);
        drawFilters();
        loadDamage(inWindow);
        drawSummary(inWindow);
        drawNumbers(list, inWindow, count);
        drawTrend(list, inWindow, count);
        drawHeroes(inWindow);
        drawHistory();
    }

    function drawFilters() {
        const modes = Object.keys(MODES).filter((mode) => mode === filters.mode || matches.some((m) => modeOf(m) === mode));
        const inMode = matches.filter((m) => !filters.mode || modeOf(m) === filters.mode);
        const heroes = byHero(inMode).sort((a, b) => hero(a.heroId).name.localeCompare(hero(b.heroId).name));
        if (filters.hero && !heroes.some((row) => row.heroId === filters.hero)) heroes.push({ heroId: filters.hero, matches: 0 });
        const selected = (yes) => (yes ? html`selected` : '');
        redraw($('[data-filters]', body), html`
            ${segmented('last', WINDOWS, filters.last, 'Matches counted')}
            <details class="rule" data-filter-box ${$('[data-filter-box]', body)?.open ? html`open` : ''}><summary>${filters.mode ? MODES[filters.mode] : 'All modes'}, ${filters.hero ? hero(filters.hero).name : 'all heroes'}</summary><div class="player-selects">
            ${modes.length > 1 ? html`<select class="select" data-filter="mode" data-key="mode" aria-label="Mode"><option value="">All modes</option>${modes.map((mode) => html`<option value="${mode}" ${selected(mode === filters.mode)}>${MODES[mode]}</option>`)}</select>` : ''}
            <select class="select" data-filter="hero" data-key="hero" aria-label="Hero"><option value="">All heroes</option>${heroes.map((row) => html`<option value="${row.heroId}" ${selected(row.heroId === filters.hero)}>${hero(row.heroId).name} (${row.matches})</option>`)}</select></div></details>`);
    }

    /* Letters and damage */

    /** Each match against this player's own matches on the hero before it, whatever the filters show. */
    const gradesOf = (m) => (isStandard(m) ? gradeMatch(m, earlier(matches, m)) : {});

    /** Average per minute of 'damage' or 'objective' in the window, or NaN. */
    function damageOf(inWindow, metric) {
        const games = new Map(byHero(inWindow.filter(isStandard)).map((row) => [row.heroId, row.matches]));
        const rows = (damage.rows ?? []).map((row) => ({ value: row[metric], weight: games.get(row.heroId) ?? 0 })).filter((row) => row.weight && Number.isFinite(row.value));
        return rows.reduce((sum, row) => sum + row.value * row.weight, 0) / rows.reduce((sum, row) => sum + row.weight, 0);
    }

    async function loadDamage(inWindow) {
        const standard = inWindow.filter(isStandard);
        const key = standard.length ? [filters.hero, filters.mode, standard.at(-1).matchId, standard[0].matchId].join() : '';
        if (damage.key === key) return;
        const mine = { key, pending: Boolean(key) };
        damage = mine;
        if (!key) return;
        const update = ({ data }) => { mine.rows = data; };
        try {
            update(await getPlayerDamage(accountId, { heroId: filters.hero, mode: filters.mode || undefined, from: standard.at(-1).matchId, to: standard[0].matchId }, { signal }));
        } catch { /* the page says that the damage is missing */ }
        mine.pending = false;
        if (!signal.aborted && damage === mine) drawBody();
    }

    function drawSummary(inWindow) {
        const section = $('[data-summary]', body);
        if (!inWindow.length) {
            redraw(section, emptyBox('No matches fit these filters', '', html`<button class="btn" type="button" data-clear-filters>Clear filters</button>`));
            return;
        }
        const now = summarize(inWindow);
        const [main] = byHero(inWindow);
        const card = safeUrl(hero(main.heroId).card);
        const dealt = (metric) => {
            const found = damageOf(inWindow, metric);
            return gradeTile(metric === 'damage' ? 'Damage' : 'Objectives', Number.isFinite(found) ? num(found) : damage.pending ? '…' : '–', !Number.isFinite(found) && !damage.pending ? 'Not on record' : metric === 'damage' ? 'a minute' : 'damage a minute');
        };
        const marks = inWindow.filter((m) => !m.notScored).slice(0, MARKS).reverse();
        redraw(section, html`<div class="record${card ? ' has-card' : ''}">
                <div><p>${windowText(inWindow)}</p>
                    <p class="record-score">${now.scored ? html`${num(now.wins)}<small>won</small> ${num(now.losses)}<small>lost</small>` : 'Not scored'}</p>
                    <span class="form-marks" aria-hidden="true">${marks.map((m) => html`<i class="${m.win ? 'win' : 'loss'}"></i>`)}</span>
                    <p>Mostly ${hero(main.heroId).name}</p></div>
                ${card ? html`<img src="${card}" alt="" width="280" height="380" decoding="async">` : ''}
            </div>
            <dl class="grades">
                ${gradeTile('KDA', fixed(now.kda, 2), [now.kills, now.deaths, now.assists].map((v) => fixed(v, 1)).join(' / '))}
                ${gradeTile('Souls', num(now.soulsPerMin), 'a minute')}
                ${inWindow.some(isStandard) ? [dealt('damage'), dealt('objective')] : ''}
            </dl>`);
    }

    /** What the summary leaves out: how the numbers moved, and how far to trust them. */
    function drawNumbers(list, inWindow, count) {
        const section = $('[data-more-numbers]', body);
        if (!inWindow.length) { redraw(section, ''); return; }
        const now = summarize(inWindow);
        const before = list.slice(count, count * 2);
        const past = filters.last !== 'all' && before.length === count ? summarize(before) : null;
        const against = (key, format, unit = '') => (past && Number.isFinite(now[key] - past[key]) ? html`<span class="stat-change">${changeText(now[key] - past[key], format, unit)} ${count}</span>` : '');
        const run = streak(list);
        const runText = !run ? 'No scored matches' : Math.abs(run) === 1 ? `${run > 0 ? 'Won' : 'Lost'} the last ${list[0].notScored ? 'scored ' : ''}match` : `${plural(Math.abs(run), run > 0 ? 'win' : 'loss', run > 0 ? 'wins' : 'losses')} in a row`;
        const decimals = (value) => fixed(value, 1);
        const left = now.matches - now.scored;
        const kind = left ? 'scored match' : 'match';
        const sure = !now.scored ? '' : now.scored < THIN
            ? `Only ${plural(now.scored, kind, `${kind}es`)} here, so these numbers are thin. One more match can move them a lot.`
            // Two extra wins and losses: without them, a record without a loss would seem to leave nothing to luck.
            : `Over ${num(now.scored)} ${kind}es, luck alone can move a win rate by about ${Math.round(margin((now.wins + 2) / (now.scored + 4), now.scored + 4) * 100)} points either way.`;
        const unscored = left ? ` The game did not score ${left === 1 ? 'one match' : `${num(left)} matches`} here, so ${left === 1 ? 'it is' : 'they are'} neither a win nor a loss.` : '';
        redraw(section, html`<dl class="stats player-stats">
                ${stat('Win rate', pct(now.winRate), html`${winLoss(now)}${against('winRate', (rate) => decimals(rate * 100), ' points')}`)}
                ${stat('KDA', fixed(now.kda, 2), html`${decimals(now.kills)} / ${decimals(now.deaths)} / ${decimals(now.assists)}${against('kda', (value) => fixed(value, 2))}`)}
                ${stat('Souls per minute', num(now.soulsPerMin), against('soulsPerMin', num))}
                ${stat('Last hits per minute', decimals(now.lastHitsPerMin), against('lastHitsPerMin', decimals))}
                ${stat('Streak', html`<span class="stat-words">${runText}</span>`)}
            </dl><p class="small muted">${sure}${unscored}</p>`);
    }

    function drawTrend(list, inWindow, count) {
        const section = $('[data-trend]', body);
        const scored = list.filter((m) => !m.notScored);
        const span = scored.length >= 200 && count > 100 ? 50 : scored.length >= 40 ? 20 : 10;
        const series = rollingWinRate(scored, summarize(inWindow).scored, span);
        section.hidden = series.length < 5;
        if (section.hidden) return;
        if (redraw(section, trendChart(series, span))) wireTrend(section, series);
    }

    function drawTabs() {
        redraw($('[data-tabs]', body), segmented('show', TABS, tab, 'Section'));
        $$('[data-tab]', body).forEach((section) => section.classList.toggle('tab-off', section.dataset.tab !== tab));
    }

    function drawHeroes(inWindow) {
        const section = $('[data-heroes]', body);
        const rows = byHero(inWindow);
        const shown = allHeroes ? rows : rows.slice(0, TOP_HEROES);
        redraw(section, html`<div class="section-head"><h2>Heroes</h2><p>${windowText(inWindow)}</p></div>
            ${rows.length ? html`<ul class="list">${shown.map((row) => heroRow(row))}</ul>` : html`<p class="muted">No heroes in these matches.</p>`}
            ${rows.length > TOP_HEROES ? html`<button class="btn" type="button" data-all-heroes data-key="all-heroes" aria-expanded="${String(allHeroes)}">${allHeroes ? 'Show fewer' : `Show all ${rows.length}`}</button>` : ''}`);
    }

    function windowText({ length }) {
        if (!length) return '';
        return `${length === filters.last ? 'Last' : 'All'} ${plural(length, 'match', 'matches')}`;
    }

    /** Each time as many again, so that a long history is a few presses away. */
    const step = () => Math.min(limit, 100);

    function drawHistory() {
        const list = inHistory();
        const section = $('[data-history]', body);
        const days = byDay(list.slice(0, limit));
        redraw(section, html`<div class="section-head"><h2>Match history</h2><p>${plural(list.length, 'match', 'matches')}</p></div>
            ${splits() ? segmented('games', GAMES, games, 'Kind of match') : ''}
            ${list.some(isStandard) ? tierRule('Each Standard match is measured against this player\'s own last 20 matches on the same hero before it, not against other players. Souls are compared per minute. Street Brawl gets no letters.') : ''}
            ${list.length ? (wide.matches ? matchTable : matchRows)(days, accountId, fresh, gradesOf, reviewed) : html`<p class="muted">No ${splits() ? `${games === 'brawl' ? 'Street Brawl' : 'regular'} ` : ''}matches fit these filters.</p>`}
            ${list.length > limit ? html`<button class="btn btn-block" type="button" data-more data-key="more">Show ${Math.min(step(), list.length - limit)} more</button>` : ''}`);
    }

    /* People: two requests of their own, after the main content. They cover all matches, not the filters. */

    function drawPeople(kind) {
        const section = $(`[data-people="${kind}"]`, body);
        if (!section) return;
        const { rows, error, all } = people[kind];
        const against = kind === 'enemy';
        const heading = html`<div class="section-head"><h2>${against ? 'Played against' : 'Played with'}</h2><p>All time</p></div>`;
        if (error) return void redraw(section, html`${heading}${errorBox(error)}`);
        if (!rows) return void redraw(section, html`${heading}${skeleton(TOP_PEOPLE)}`);
        const shown = all ? rows : rows.slice(0, TOP_PEOPLE);
        redraw(section, html`${heading}
            ${rows.length ? html`<ul class="list">${shown.map((person) => personRow(person, profiles.get(person.accountId), against))}</ul>`
                : html`<p class="muted">${against ? 'Nobody met three times or more as an opponent.' : 'Nobody played five matches or more on the same team.'}</p>`}
            ${rows.length > TOP_PEOPLE ? html`<button class="btn" type="button" data-all-people="${kind}" data-key="all-${kind}" aria-expanded="${String(all)}">${all ? 'Show fewer' : `Show all ${rows.length}`}</button>` : ''}
            ${rows.length && matches?.some((m) => m.notScored) ? html`<p class="small muted">The losses can include matches that the game did not score.</p>` : ''}`);
    }

    async function loadPeople(kind) {
        const group = people[kind];
        group.error = null;
        const update = ({ data }) => { group.rows = data.filter((person) => person.accountId !== accountId); };
        try {
            update(await getConnections(accountId, kind, { signal, onUpdate: (next) => { update(next); loadNames(kind); } }));
            await loadNames(kind);
        } catch (error) {
            group.error = error;
            if (!signal.aborted) drawPeople(kind);
        }
    }

    /** Names of the people on screen only: a Steam profile comes with its whole friends list, so 30 of them are heavy. */
    async function loadNames(kind) {
        const { rows, all } = people[kind];
        const ids = rows.slice(0, all ? rows.length : TOP_PEOPLE).map((person) => person.accountId).filter((id) => !profiles.has(id));
        try {
            if (ids.length) (await getProfiles(ids, { signal })).data.forEach((row) => profiles.set(row.accountId, row));
        } catch { /* the rows show account ids instead */ }
        if (!signal.aborted) drawPeople(kind);
    }

    /* Loading */

    function apply({ data, at, stale }) {
        if (signal.aborted) return 0;
        const known = matches && new Set(matches.map((m) => m.matchId));
        const added = known ? data.filter((m) => !known.has(m.matchId)) : [];
        const first = !matches;
        added.forEach((m) => fresh.add(m.matchId));
        matches = data;
        updatedAt = at;
        old = stale;
        if (added.length) {
            limit += added.length;
            outcome = plural(added.length, 'new match', 'new matches');
            $('[data-live]', root).textContent = outcome;
        }
        keepPlace(root, () => { drawHead(); if (first || added.length || !stale) drawBody(); });
        const heroes = [...new Set(data.map((m) => m.heroId))].filter((id) => hero(id).unknown);
        if (heroes.length) ensureHeroes(heroes).then(() => { if (!signal.aborted) drawBody(); });
        return added.length;
    }

    async function loadMatches() {
        render(body, html`<div class="player-loading"><div class="skeleton"></div><div class="skeleton"></div></div>${skeleton(8)}`);
        drawn.delete(body);
        try {
            apply(await getHistory(accountId, { signal, onUpdate: apply }));
        } catch (error) {
            if (signal.aborted) return;
            redraw(body, errorBox(error, { title: 'The matches did not load' }));
            return;
        }
        if (signal.aborted) return;
        if (matches.length) { loadPeople('mate'); loadPeople('enemy'); }
    }

    async function loadProfile() {
        const update = ({ data }) => {
            if (signal.aborted) return;
            profile = data[0] ?? null;
            if (profile) refreshRecent(profile);
        };
        try { update(await getProfiles([accountId], { signal, onUpdate: (next) => { update(next); drawHead(); } })); } catch { /* the account id stands in for the name */ }
        if (signal.aborted) return;
        profileDone = true;
        document.title = `${name()} · Deadlock Stats`;
        drawHead();
    }

    async function loadRank() {
        // The API leaves protected accounts out, and then the rank is unknown instead of missing.
        const update = ({ data }) => { badge = data[0]?.badge; if (signal.aborted) return; drawHead(); if (matches?.length) drawBody(); };
        try { update(await getRanks([accountId], { signal, onUpdate: update })); } catch { /* the header does without a rank */ }
    }

    async function refresh() {
        if (syncing) return;
        // The browser may still answer from its own cache, which would look like a successful refresh.
        if (!navigator.onLine) {
            outcome = REFRESH_FAILED;
            $('[data-live]', root).textContent = `${REFRESH_FAILED}. You are offline.`;
            drawHead();
            return;
        }
        syncing = true;
        outcome = '';
        drawHead();
        $('[data-live]', root).textContent = 'Refreshing';
        const hadPeople = Boolean(matches?.length);
        let result;
        try { result = await getHistory(accountId, { force: true, signal }); } catch (error) { result = { error }; }
        if (signal.aborted) return;
        syncing = false;
        if (result.error) outcome = REFRESH_FAILED;
        // Refetching from Steam is strictly limited. The API then answers from what it has collected.
        else if (!apply(result)) outcome = result.refetched ? 'Up to date' : 'No new matches collected yet';
        if (!result.error && !hadPeople && matches.length) { loadPeople('mate'); loadPeople('enemy'); }
        if (!result.error) loadRank();
        $('[data-live]', root).textContent = outcome;
        drawHead();
    }

    /** Picks up matches found by the background sync, and syncs players who are not saved while their page is open. */
    async function keepCurrent() {
        if (document.visibilityState !== 'visible' || !navigator.onLine || syncing || !matches) return;
        try {
            const result = await getHistory(accountId, { ttl: REFRESH_MS, signal, onUpdate: apply });
            if (result.at !== updatedAt) apply(result);
        } catch { /* the page keeps what it has */ }
    }

    /* Events */

    function setFilter(changes) {
        Object.assign(filters, changes);
        limit = PAGE;
        updateState({ limit });
        replaceQuery({ mode: filters.mode, hero: filters.hero || '', last: filters.last === 20 ? '' : filters.last });
        drawBody();
    }

    on(root, 'click', '[data-seg="last"]', (event, button) => setFilter({ last: button.dataset.value === 'all' ? 'all' : Number(button.dataset.value) }));
    on(root, 'click', '[data-seg="show"]', (event, button) => {
        tab = button.dataset.value;
        replaceQuery({ show: tab === 'matches' ? '' : tab });
        drawTabs();
        $(`[data-seg="show"][data-value="${tab}"]`, body).focus({ preventScroll: true });
    });
    on(root, 'click', '[data-seg="games"]', (event, button) => {
        games = button.dataset.value;
        limit = PAGE;
        updateState({ limit });
        replaceQuery({ games: games === 'brawl' ? 'brawl' : '' });
        drawHistory();
    });
    on(root, 'change', '[data-filter]', (event, select) => setFilter({ [select.dataset.filter]: select.dataset.filter === 'hero' ? Number(select.value) : select.value }));
    on(root, 'click', '[data-clear-filters]', () => setFilter({ mode: '', hero: 0 }));
    on(root, 'click', '[data-all-heroes]', () => { allHeroes = !allHeroes; updateState({ allHeroes }); drawBody(); });
    on(root, 'click', '[data-all-people]', (event, button) => {
        const kind = button.dataset.allPeople;
        people[kind].all = !people[kind].all;
        updateState({ [kind === 'mate' ? 'allMate' : 'allEnemy']: people[kind].all });
        drawPeople(kind);
        loadNames(kind);
    });
    on(root, 'click', '[data-more]', () => {
        const next = inHistory()[limit];
        limit += step();
        updateState({ limit });
        drawBody();
        $(`[data-key="m${next.matchId}"]`, body)?.focus({ preventScroll: true });
    });
    on(root, 'click', '[data-retry]', (event, button) => {
        const kind = button.closest('[data-people]')?.dataset.people;
        if (!kind) return void loadMatches();
        people[kind].error = null;
        drawPeople(kind);
        loadPeople(kind);
    });
    on(root, 'click', '[data-save]', () => {
        if (isSaved(accountId)) removePlayer(accountId);
        else {
            const dropped = savePlayer({ accountId, label: saved?.sample ? name() : saved?.label ?? name(), avatar: profile?.avatar ?? '' });
            if (dropped) toast(`${dropped.label} left the list, which holds ${LIMIT} players`);
        }
    });
    on(root, 'click', '[data-refresh]', refresh);
    on(root, 'click', '[data-share]', () => shareLinkOrCopy(`${name()}: Deadlock stats`, location.href));
    // The hero cell holds the real link; the rest of the row is a larger target for the mouse, also to open a new tab.
    const openRow = (event, row) => {
        if (event.target.closest('a') || getSelection().toString()) return;
        const { ctrlKey, metaKey, shiftKey } = event;
        $('a', row).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, ctrlKey, metaKey, shiftKey }));
    };
    on(root, 'click', '.match-link', openRow);
    on(root, 'auxclick', '.match-link', (event, row) => {
        if (event.button === 1 && !event.target.closest('a')) window.open($('a', row).href, '_blank', 'noopener');
    });

    wide.addEventListener('change', () => { if (matches?.length) drawBody(); }, { signal });
    document.addEventListener('visibilitychange', keepCurrent, { signal });
    const stopPlayers = onPlayers((event) => {
        if (event.type === 'changed') drawHead();
        else if (event.player.accountId === accountId) keepCurrent();
    });
    const stopStatus = onStatus(() => drawHead());
    const timer = setInterval(() => { drawHead(); keepCurrent(); }, 60_000);

    drawHead();
    loadProfile();
    loadRank();
    loadMatches();
    return () => { stopPlayers(); stopStatus(); clearInterval(timer); };
}

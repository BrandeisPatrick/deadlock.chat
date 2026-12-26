/**
 * Time window and rank band, shared by the hero and item statistics.
 * In the URL: ?days=7&rank=7 (Emissary only) or &rank=7-11 (Emissary and up).
 */
import { compact, html, trusted } from '../lib/format.js';
import { rankTiers } from '../core/assets.js';

const DEFAULT_DAYS = 30;
const WINDOWS = [7, 14, 30].map((days) => [days, `Last ${days} days`]);

function rankOptions() {
    const tiers = rankTiers();
    const top = tiers.at(-1)?.tier;
    return [
        ['', 'All ranks'],
        { group: 'One rank', options: tiers.map((r) => [String(r.tier), r.name]) },
        { group: 'This rank and up', options: tiers.slice(1, -1).map((r) => [`${r.tier}-${top}`, `${r.name} and up`]) }
    ];
}

const flat = (options) => options.flatMap((option) => option.options ?? [option]);

export function readFilters(query) {
    const days = Number(query.get('days'));
    const rank = query.get('rank') ?? '';
    return {
        days: WINDOWS.some(([value]) => value === days) ? days : DEFAULT_DAYS,
        rank: flat(rankOptions()).some(([value]) => value === rank) ? rank : ''
    };
}

/** Query entries for the URL; defaults are left out so links stay short. */
export function filterQuery({ days, rank }) {
    return { days: days === DEFAULT_DAYS ? null : days, rank };
}

/** Filters in the form core/deadlock.js takes. A tier covers badges tier * 10 + 1 to tier * 10 + 6. */
export function apiFilters({ days, rank }) {
    if (!rank) return { days };
    const [from, to = from] = rank.split('-').map(Number);
    return { days, minBadge: from * 10 + 1, maxBadge: to * 10 + 6 };
}

export function rankName(rank) {
    return rank ? flat(rankOptions()).find(([value]) => value === rank)[1] : 'all ranks';
}

/** "Last 7 days, Emissary and up" */
export function describe({ days, rank }) {
    return `Last ${days} days, ${rankName(rank)}`;
}

/**
 * The API knows a match's average rank for ranked matches only (17% of Standard matches in
 * December 2026), so choosing any rank also leaves unranked matches out. Users have to be told.
 */
export const RANK_MEANING = 'The average rank of everyone in the match. Unranked matches have no rank, so they count only under “All ranks”. Street Brawl is not included.';

export function countText(matches, { rank }) {
    return `${compact(matches)} ${rank ? 'ranked matches' : 'matches'}`;
}

/** options: [value, label] or { group, options }. Listen for change on [data-filter]. */
export function select(name, label, options, selected) {
    const option = ([value, text]) => html`<option value="${value}" ${String(value) === String(selected) ? trusted('selected') : ''}>${text}</option>`;
    return html`<label><span class="sr-only">${label}</span><select class="select" data-filter="${name}">${options.map((entry) => (entry.group
        ? html`<optgroup label="${entry.group}">${entry.options.map(option)}</optgroup>`
        : option(entry)))}</select></label>`;
}

export function timeAndRank({ days, rank }) {
    return html`${select('days', 'Period', WINDOWS, days)}${select('rank', 'Rank', rankOptions(), rank)}`;
}

export function searchField(label, value) {
    return html`<label class="stats-search"><span class="sr-only">${label}</span><input class="input" type="search" placeholder="${label}" value="${value}" autocomplete="off" spellcheck="false" enterkeyhint="search" data-search></label>`;
}

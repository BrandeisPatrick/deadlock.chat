/** Time window and rank range, shared by the matchup and draft screens. Kept in the URL as ?days=7&rank=1-3. */
import { html } from '../core/ui.js';
import { rankTiers } from '../core/assets.js';
import { replaceQuery } from '../core/router.js';

const WINDOWS = [7, 14, 30];
const DEFAULT_DAYS = 30;
// First tier of each band. Each band holds at least 13% of all matches; two-tier
// bands at the ends would leave too few matches per matchup to say anything.
const BAND_STARTS = [1, 4, 6, 8];

function rankBands() {
    return BAND_STARTS.map((from, i) => {
        const tiers = rankTiers().filter((t) => t.tier >= from && t.tier < (BAND_STARTS[i + 1] ?? Infinity));
        const [first, last] = [tiers[0], tiers.at(-1)];
        return { id: `${first.tier}-${last.tier}`, label: `${first.name} to ${last.name}`, minBadge: first.tier * 10 + 1, maxBadge: last.tier * 10 + 6 };
    });
}

export function readFilters(query) {
    const days = Number(query.get('days'));
    const band = rankBands().find((b) => b.id === query.get('rank'));
    return {
        days: WINDOWS.includes(days) ? days : DEFAULT_DAYS,
        rank: band?.id ?? '',
        rankLabel: band?.label ?? 'All ranks',
        minBadge: band?.minBadge,
        maxBadge: band?.maxBadge
    };
}

/** Query entries for these filters. Defaults are left out so shared links stay short. */
export function filterEntries({ days, rank }) {
    return { days: days === DEFAULT_DAYS ? '' : days, rank };
}

/** Builds a link to another screen that keeps the filters. */
export function linkTo(path, filters, extra = {}) {
    const entries = Object.entries({ ...extra, ...filterEntries(filters) }).filter(([, value]) => value !== '' && value !== undefined && value !== null);
    // Commas are valid in a hash; keeping them makes draft links readable.
    return `#${path}${entries.length ? `?${entries.map(([key, value]) => `${key}=${encodeURIComponent(value).replaceAll('%2C', ',')}`).join('&')}` : ''}`;
}

export function describeFilters({ days, rankLabel, sameLane }) {
    return `${rankLabel === 'All ranks' ? 'all ranks' : rankLabel}, last ${days} days${sameLane ? ', same lane' : ''}`;
}

export function filterSelects({ days, rank }) {
    const option = (value, label, selected) => html`<option value="${value}" ${selected ? html`selected` : ''}>${label}</option>`;
    return html`<label><span class="sr-only">Time window</span><select class="select" data-filter-days>${WINDOWS.map((n) => option(n, `${n} days`, n === days))}</select></label>
        <label><span class="sr-only">Rank range</span><select class="select" data-filter-rank>${option('', 'All ranks', !rank)}${rankBands().map((b) => option(b.id, b.label, b.id === rank))}</select></label>`;
}

/** Calls onChange(filters) when a select changes, after putting the choice in the URL. */
export function onFilters(root, onChange) {
    root.addEventListener('change', (event) => {
        if (!event.target.matches('[data-filter-days], [data-filter-rank]')) return;
        const next = readFilters(new URLSearchParams({
            days: root.querySelector('[data-filter-days]').value,
            rank: root.querySelector('[data-filter-rank]').value
        }));
        replaceQuery(filterEntries(next));
        onChange(next);
    });
}

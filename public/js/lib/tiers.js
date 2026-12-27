/**
 * Tiers: where one number stands among other matches on the same hero at a similar rank.
 * S is the top 10%, A the top 25%, B the top half, C the next quarter, D the bottom quarter. Pure functions.
 * The spreads come from data/tiers.json (scripts/gather-tiers.mjs).
 */

/** Percentiles kept for each number. */
export const CUTS = [10, 25, 50, 75, 90];

/** field: name in the API answer. low: a smaller number is better. */
export const METRICS = {
    kda: { field: 'kda' },
    souls: { field: 'net_worth_per_min' },
    damage: { field: 'player_damage_per_min' },
    objective: { field: 'boss_damage_per_min' },
    deaths: { field: 'deaths', low: true }
};

/** Rank bands by average rank of the match (badge = rank * 10 + step). */
export const BANDS = [
    { id: 'all', min: null, max: null },
    { id: '1-2', min: 11, max: 26 },
    { id: '3-4', min: 31, max: 46 },
    { id: '5-6', min: 51, max: 66 },
    { id: '7-8', min: 71, max: 86 },
    { id: '9-11', min: 91, max: 116 }
];

export const RULE = 'S is the top 10%, A the top 25%, B the top half, C the next quarter and D the bottom quarter.';

/** The band of a badge, or the one for all ranks when the rank is unknown. */
export function bandOf(badge) {
    const rank = Math.floor((badge ?? 0) / 10);
    return BANDS.find(({ min, max }) => min && rank >= Math.floor(min / 10) && rank <= Math.floor(max / 10)) ?? BANDS[0];
}

/** Letter for a share of matches beaten, 0 to 100. */
export function tierAt(standing) {
    if (!Number.isFinite(standing)) return null;
    return standing >= 90 ? 'S' : standing >= 75 ? 'A' : standing >= 50 ? 'B' : standing >= 25 ? 'C' : 'D';
}

/** Share of matches this value beats, 0 to 100, estimated between the known percentiles. Null without a fair comparison. */
export function standing(value, spread, { low = false } = {}) {
    if (!Number.isFinite(value) || !spread?.every(Number.isFinite)) return null;
    // Equal percentiles (many matches without objective damage, say) cannot tell values apart.
    if (spread[0] === spread.at(-1)) return null;
    let place;
    if (value < spread[0]) place = spread[0] > 0 ? (Math.max(0, value) / spread[0]) * CUTS[0] : 0;
    else if (value >= spread.at(-1)) place = CUTS.at(-1);
    else {
        const i = spread.findLastIndex((v) => v <= value);
        place = CUTS[i] + ((value - spread[i]) / (spread[i + 1] - spread[i])) * (CUTS[i + 1] - CUTS[i]);
    }
    return low ? 100 - place : place;
}

/** @returns {{ tier, standing, band } | null} for one number of one match */
export function judge(table, heroId, metric, value, badge) {
    const hero = table?.heroes?.[heroId];
    if (!hero) return null;
    const wanted = bandOf(badge);
    const band = hero[wanted.id] ? wanted : BANDS[0];
    const place = standing(value, hero[band.id]?.[metric], METRICS[metric]);
    return place === null ? null : { tier: tierAt(place), standing: place, band };
}

/** Below this many comparable matches a typical match says nothing. */
export const ENOUGH = 5;

/** Middle of several standings, as { tier, standing }. weight: how many matches a standing speaks for. Null when they are too few. */
export function typical(places) {
    const place = middle(places);
    const matches = places.reduce((sum, p) => sum + (p && Number.isFinite(p.standing) ? p.weight : 0), 0);
    return place === null || matches < ENOUGH ? null : { tier: tierAt(place), standing: place };
}

/** The value in the middle, weighted; between two values when the weight splits evenly. */
export function middle(places) {
    const known = places.filter((p) => p && Number.isFinite(p.standing) && p.weight > 0).sort((a, b) => a.standing - b.standing);
    const total = known.reduce((sum, p) => sum + p.weight, 0);
    if (!total) return null;
    let seen = 0;
    for (let i = 0; i < known.length; i += 1) {
        seen += known[i].weight;
        if (seen === total / 2) return (known[i].standing + known[i + 1].standing) / 2;
        if (seen > total / 2) return known[i].standing;
    }
    return null;
}

/** Places in a ranking as letters: the best 10% of the list get S, and so on. Rows come best first; answers Map of row -> { tier }. */
export function rankTiers(rows) {
    return new Map(rows.map((row, i) => [row, { tier: tierAt(((rows.length - i - 0.5) / rows.length) * 100) }]));
}

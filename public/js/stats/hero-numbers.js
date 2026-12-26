/** Hero statistics worked out from /analytics/hero-stats rows. Pure functions. */
import { LOW_SAMPLE, margin } from '../lib/stats.js';

const DAY_S = 86400;
const TEAM_SLOTS = 12;
export const TREND_WINDOW = 7;

const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] ?? 0), 0);

/** Every match has 12 heroes, so 12 rows' worth of matches make one match. */
export function matchCount(rows) {
    return sum(rows, 'matches') / TEAM_SLOTS;
}

function perMatch(row, matches) {
    return {
        kda: row.total_deaths ? (row.total_kills + row.total_assists) / row.total_deaths : null,
        kills: row.total_kills / matches,
        deaths: row.total_deaths / matches,
        assists: row.total_assists / matches,
        souls: row.total_net_worth / matches,
        lastHits: row.total_last_hits / matches,
        heroDamage: row.total_player_damage / matches,
        objectiveDamage: row.total_boss_damage / matches
    };
}

/** One entry per hero with matches. info(id) gives { name, type }. */
export function heroNumbers(rows, info) {
    const total = matchCount(rows);
    return rows.filter((r) => r.matches > 0).map((r) => {
        const { name, type } = info(r.hero_id);
        const rate = r.wins / r.matches;
        return {
            id: r.hero_id, name, type,
            matches: r.matches,
            rate,
            margin: margin(rate, r.matches),
            few: r.matches < LOW_SAMPLE,
            pick: r.matches / total,
            ...perMatch(r, r.matches)
        };
    });
}

/** The same numbers for the average player on any hero, to compare one hero with. */
export function averageHero(rows) {
    const totals = {};
    for (const key of ['total_kills', 'total_deaths', 'total_assists', 'total_net_worth', 'total_last_hits', 'total_player_damage', 'total_boss_damage']) totals[key] = sum(rows, key);
    return perMatch(totals, sum(rows, 'matches'));
}

/**
 * Day-by-day results per hero: Map of hero id -> [{ day, wins, matches }], one entry
 * per calendar day, oldest first. today (Unix seconds, midnight UTC) is left out: it is not over yet.
 */
export function dailyResults(rows, today) {
    const full = rows.filter((r) => r.bucket < today);
    if (!full.length) return new Map();
    const first = Math.min(...full.map((r) => r.bucket));
    const length = Math.round((today - first) / DAY_S);
    const heroes = new Map();
    for (const r of full) {
        if (!heroes.has(r.hero_id)) heroes.set(r.hero_id, Array.from({ length }, (_, i) => ({ day: first + i * DAY_S, wins: 0, matches: 0 })));
        const day = heroes.get(r.hero_id)[Math.round((r.bucket - first) / DAY_S)];
        day.wins += r.wins;
        day.matches += r.matches;
    }
    return heroes;
}

/** Win rate over the seven days up to each day; null where there are too few matches to say. */
export function movingRate(days, size = TREND_WINDOW) {
    return days.map((day, i) => {
        if (i < size - 1) return { day: day.day, matches: 0, rate: null };
        const span = days.slice(i - size + 1, i + 1);
        const matches = sum(span, 'matches');
        return { day: day.day, matches, rate: matches >= LOW_SAMPLE ? sum(span, 'wins') / matches : null };
    });
}

/**
 * Last seven full days against the seven before.
 * certain is false when a change this size also happens by chance.
 */
export function trendOf(days) {
    const line = movingRate(days);
    const now = line.at(-1);
    const before = line.at(-1 - TREND_WINDOW);
    if (!now?.rate || !before?.rate) return { line, change: null, certain: false };
    const change = now.rate - before.rate;
    return { line, change, certain: Math.abs(change) > Math.hypot(margin(now.rate, now.matches), margin(before.rate, before.matches)) };
}

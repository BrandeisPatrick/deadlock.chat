/** Match-history normalisation and player summaries. Pure functions. */

export const GAME_MODES = { 1: 'Standard', 4: 'Street Brawl' };
export const MATCH_MODES = { 1: 'Unranked', 2: 'Private', 3: 'Bots', 4: 'Ranked', 7: 'Hero Labs', 8: 'Placement' };

function normalizeMatch(row) {
    return {
        matchId: row.match_id,
        heroId: row.hero_id,
        win: row.match_result === row.player_team,
        // Lost, but the game counts it neither as a win nor as a loss (a teammate left, for one).
        notScored: row.player_match_outcome === 5,
        abandoned: row.abandoned_time_s > 0,
        kills: row.player_kills ?? 0,
        deaths: row.player_deaths ?? 0,
        assists: row.player_assists ?? 0,
        souls: row.net_worth ?? 0,
        lastHits: row.last_hits ?? 0,
        denies: row.denies ?? 0,
        level: row.hero_level ?? 0,
        durationS: row.match_duration_s ?? 0,
        startMs: (row.start_time ?? 0) * 1000,
        gameMode: row.game_mode,
        matchMode: row.match_mode,
        badge: row.ranked_display_badge ?? null
    };
}

/** API rows -> newest-first normalised matches, without duplicates. */
export function normalizeHistory(rows) {
    const seen = new Set();
    return (Array.isArray(rows) ? rows : [])
        .filter((row) => row?.match_id && !seen.has(row.match_id) && seen.add(row.match_id))
        .map(normalizeMatch)
        .sort((a, b) => b.startMs - a.startMs);
}

export function kda(kills, deaths, assists) {
    return (kills + assists) / Math.max(1, deaths);
}

/** Totals of some matches. Matches that were not scored count for everything except wins, losses and win rate. */
export function summarize(matches) {
    const n = matches.length;
    const scored = matches.filter((m) => !m.notScored).length;
    const total = (key) => matches.reduce((sum, m) => sum + (m[key] || 0), 0);
    const minutes = total('durationS') / 60;
    const wins = matches.filter((m) => m.win && !m.notScored).length;
    const kills = total('kills');
    const deaths = total('deaths');
    const assists = total('assists');
    return {
        matches: n,
        scored,
        wins,
        losses: scored - wins,
        winRate: scored ? wins / scored : NaN,
        kills: n ? kills / n : NaN,
        deaths: n ? deaths / n : NaN,
        assists: n ? assists / n : NaN,
        kda: n ? kda(kills, deaths, assists) : NaN,
        soulsPerMin: minutes ? total('souls') / minutes : NaN,
        lastHitsPerMin: minutes ? total('lastHits') / minutes : NaN,
        streak: streak(matches)
    };
}

/** Positive = current win streak, negative = current losing streak. Matches that were not scored do not break it. */
export function streak(all) {
    const matches = all.filter((m) => !m.notScored);
    if (!matches.length) return 0;
    const first = matches[0].win;
    let length = 0;
    while (length < matches.length && matches[length].win === first) length += 1;
    return first ? length : -length;
}

/** Per-hero summaries, most played first. */
export function byHero(matches) {
    const groups = new Map();
    for (const match of matches) {
        if (!groups.has(match.heroId)) groups.set(match.heroId, []);
        groups.get(match.heroId).push(match);
    }
    return [...groups.entries()]
        .map(([heroId, list]) => ({ heroId, lastPlayed: list[0].startMs, ...summarize(list) }))
        .sort((a, b) => b.matches - a.matches);
}

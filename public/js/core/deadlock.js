/**
 * Typed access to the public Deadlock API (https://api.deadlock-api.com/docs).
 * Every function returns { data, at, stale } from the sync engine and accepts
 * { force, onUpdate, signal }. Responses are trimmed before they are saved.
 */
import { getJson } from './http.js';
import { load, minutes } from './sync.js';
import { normalizeHistory } from '../lib/history.js';
import { normalizeMeta } from '../lib/match.js';

export const API = 'https://api.deadlock-api.com/v1';
const DAY_S = 86400;

export function apiUrl(path, params = {}) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== '') query.set(key, Array.isArray(value) ? value.join(',') : String(value));
    }
    const text = query.toString();
    return `${API}${path}${text ? `?${text}` : ''}`;
}

/** Midnight UTC n days ago. Day-aligned windows hit the API's cache; arbitrary ones time out. */
export function daysAgo(n, now = Date.now()) {
    return (Math.floor(now / 1000 / DAY_S) - n) * DAY_S;
}

/**
 * Turns UI filters into API parameters.
 *   days: 7 | 14 | 30 (30 is the API default, so it is left out)
 *   minBadge / maxBadge: rank badge = tier * 10 + subrank (71 = Emissary 1)
 */
export function filterParams({ days = 30, minBadge, maxBadge } = {}) {
    return {
        min_unix_timestamp: days && days !== 30 ? daysAgo(days) : undefined,
        min_average_badge: minBadge || undefined,
        max_average_badge: maxBadge || undefined
    };
}

function cached(path, params, { ttl, trim = (x) => x, attempts, ...options }) {
    const url = apiUrl(path, params);
    return load(url, async () => trim(await getJson(url, { attempts })), { ttl, ...options });
}

const trimProfile = (p) => ({
    accountId: p.account_id,
    name: p.personaname || `Player ${p.account_id}`,
    avatar: p.avatarmedium || p.avatar || '',
    avatarLarge: p.avatarfull || p.avatarmedium || '',
    country: p.countrycode || null,
    matches30d: p.matches_played_last_30d ?? null,
    // Average rank of this player's last team, not their own rank (that is getRanks)
    teamBadge: p.last_team_avg_badge ?? null
});

/**
 * Search Steam display names. Players active in the last 30 days come first;
 * when there are none the search is repeated without the activity filter.
 */
export async function searchPlayers(name, { limit = 10, ...options } = {}) {
    const query = name.trim().toLowerCase();
    return load(`search:${limit}:${query}`, async () => {
        const run = async (minMatches) => {
            try {
                return await getJson(apiUrl('/players/steam-search', { search_query: query, limit, min_matches_played_last_30d: minMatches }), { attempts: 2 });
            } catch (error) {
                if (error.kind === 'missing') return [];
                throw error;
            }
        };
        const activePlayers = await run(1);
        return (activePlayers.length ? activePlayers : await run(0)).map(trimProfile);
    }, { ttl: minutes(60), ...options });
}

/** Steam profiles for up to 100 account ids, in any order. */
export function getProfiles(accountIds, options = {}) {
    return cached('/players/steam', { account_ids: [...accountIds].sort((a, b) => a - b) },
        { ttl: minutes(6 * 60), trim: (rows) => rows.map(trimProfile), ...options });
}

/** Rank badges: [{ accountId, badge, tier, subrank }]. badge 0 means unranked. */
export function getRanks(accountIds, options = {}) {
    return cached('/players/rank', { account_ids: [...accountIds].sort((a, b) => a - b) }, {
        ttl: minutes(30),
        trim: (rows) => rows.map((r) => ({ accountId: r.account_id, badge: r.badge, tier: r.rank, subrank: r.subrank })),
        ...options
    });
}

/**
 * Full match history, newest first, normalised (see lib/history.js).
 * A forced sync asks the API to refetch from Steam; if that is rate limited, the stored history is used
 * and the result carries refetched: false.
 */
export async function getHistory(accountId, options = {}) {
    const url = apiUrl(`/players/${accountId}/match-history`);
    let refetched = Boolean(options.force);
    const result = await load(`history:${accountId}`, async () => {
        if (options.force) {
            try { return normalizeHistory(await getJson(`${url}?force_refetch=true`, { attempts: 1 })); } catch { refetched = false; }
        }
        return normalizeHistory(await getJson(url));
    }, { ttl: minutes(3), ...options });
    return options.force ? { ...result, refetched } : result;
}

/** Teammates or opponents met most often. kind: 'mate' | 'enemy'. */
export function getConnections(accountId, kind, options = {}) {
    return cached(`/players/${accountId}/${kind}-stats`, { min_matches_played: kind === 'mate' ? 5 : 3 }, {
        ttl: minutes(60),
        trim: (rows) => rows
            .map((r) => ({ accountId: r[`${kind}_id`], wins: r.wins, matches: r.matches_played }))
            .sort((a, b) => b.matches - a.matches)
            .slice(0, 30),
        ...options
    });
}

/**
 * Numbers on specific heroes for several players (one row per player and hero).
 * until: Unix seconds at midnight UTC; only matches before it count.
 */
export function getPlayersHeroStats(accountIds, heroIds, { days = 90, until, ...options } = {}) {
    return cached('/players/hero-stats', {
        account_ids: [...accountIds].sort((a, b) => a - b),
        hero_ids: [...new Set(heroIds)].sort((a, b) => a - b),
        min_unix_timestamp: days ? (until ? until - days * DAY_S : daysAgo(days)) : undefined,
        max_unix_timestamp: until
    }, { ttl: until ? minutes(7 * 24 * 60) : minutes(60), trim: (rows) => rows.map(({ matches, mvp_rank_counts, ...row }) => row), ...options });
}

/** One finished match, normalised (see lib/match.js). It never changes, so it is kept for a month. */
export function getMatch(matchId, options = {}) {
    return cached(`/matches/${matchId}/metadata`, {}, { ttl: minutes(30 * 24 * 60), trim: normalizeMeta, attempts: 2, ...options });
}

export function getHeroStats(filters = {}, options = {}) {
    return cached('/analytics/hero-stats', filterParams(filters), { ttl: minutes(60), ...options });
}

/** Win/loss rows per hero and day: rows carry `bucket` (Unix seconds). */
export function getHeroTrend(days = 30, filters = {}, options = {}) {
    return cached('/analytics/hero-stats', { ...filterParams({ ...filters, days }), min_unix_timestamp: daysAgo(days), bucket: 'start_time_day' }, {
        ttl: minutes(6 * 60),
        trim: (rows) => rows.map((r) => ({ hero_id: r.hero_id, bucket: r.bucket, wins: r.wins, matches: r.matches })),
        ...options
    });
}

/** Hero-versus-hero rows. sameLane: true counts only heroes who shared a lane. */
export function getCounters({ sameLane = false, ...filters } = {}, options = {}) {
    return cached('/analytics/hero-counter-stats', { same_lane_filter: sameLane, ...filterParams(filters) }, { ttl: minutes(6 * 60), ...options });
}

export function getSynergy({ sameLane = false, ...filters } = {}, options = {}) {
    return cached('/analytics/hero-synergy-stats', { same_lane_filter: sameLane, ...filterParams(filters) }, {
        ttl: minutes(6 * 60),
        trim: (rows) => rows.map(({ hero_id1, hero_id2, wins, matches_played }) => ({ hero_id1, hero_id2, wins, matches_played })),
        ...options
    });
}

/** Item win rates. heroId limits to one hero; enemyIds to matches against those heroes. */
export function getItemStats({ heroId, enemyIds, ...filters } = {}, options = {}) {
    return cached('/analytics/item-stats', {
        hero_id: heroId, enemy_hero_ids: enemyIds?.length ? enemyIds : undefined,
        same_lane_filter: enemyIds?.length ? false : undefined, ...filterParams(filters)
    }, { ttl: minutes(3 * 60), ...options });
}

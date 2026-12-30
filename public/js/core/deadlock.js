/**
 * Typed access to the public Deadlock API (https://api.deadlock-api.com/docs).
 * Every function returns { data, at, stale } from the sync engine and accepts
 * { force, onUpdate, signal }. Responses are trimmed before they are saved.
 */
import { getAnswer, getJson } from './http.js';
import { load, minutes } from './sync.js';
import { store } from './store.js';
import { packMetadata, readMetadata } from './match-record.js';
import { normalizeHistory } from '../lib/history.js';
import { normalizeMeta } from '../lib/match.js';
import { KIND_METRICS } from '../lib/kinds.js';
import { METRICS } from '../lib/style.js';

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

function cached(path, params, { ttl, trim = (x) => x, attempts, key, ...options }) {
    const url = apiUrl(path, params);
    return load(key ?? url, async () => trim(await getJson(url, { attempts })), { ttl, ...options });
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
    // An old "nobody found" says nothing: the player may have shown up since.
    }, { ttl: minutes(60), trust: (players) => players.length > 0, ...options });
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
 *
 * The browser and the API's CDN both keep an answer for five minutes. The browser's copy is always
 * skipped, and `at` is the time the CDN got its copy. w changes every five minutes, so that a sync does
 * not get the copy of the one before it; visitors still share one copy per window. A forced sync changes
 * the address every minute and asks the API to look at Steam again. The API does that for few accounts
 * and not often; the result carries refetched: true only when it did.
 */
export async function getHistory(accountId, options = {}) {
    const url = (params) => apiUrl(`/players/${accountId}/match-history`, params);
    let refetched = false;
    const result = await load(`history:${accountId}`, async (answer) => {
        const read = async (params, attempts) => {
            const { data, headers } = await getAnswer(url(params), { attempts, cache: 'no-store' });
            answer.ageMs = (Number(headers.get('age')) || 0) * 1000;
            return { matches: normalizeHistory(data), asked: headers.get('called-steam') === 'true' };
        };
        if (!options.force) return (await read({ w: Math.floor(Date.now() / minutes(5)) })).matches;
        const t = Math.floor(Date.now() / 60_000);
        try {
            const { matches, asked } = await read({ force_refetch: true, t }, 1);
            refetched = asked;
            return matches;
        } catch { return (await read({ t })).matches; }
    }, { ttl: minutes(3), ...options });
    return options.force ? { ...result, refetched } : result;
}

/** Teammates or opponents met most often. kind: 'mate' | 'enemy'. */
export function getConnections(accountId, kind, options = {}) {
    return cached(`/players/${accountId}/${kind}-stats`, { min_matches_played: kind === 'mate' ? 5 : 3, game_mode: 'normal,street_brawl' }, {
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
 * brawl: count Street Brawl matches instead of Standard ones.
 */
export function getPlayersHeroStats(accountIds, heroIds, { days = 90, until, brawl = false, ...options } = {}) {
    return cached('/players/hero-stats', {
        account_ids: [...accountIds].sort((a, b) => a - b),
        hero_ids: [...new Set(heroIds)].sort((a, b) => a - b),
        min_unix_timestamp: days ? (until ? until - days * DAY_S : daysAgo(days)) : undefined,
        max_unix_timestamp: until,
        game_mode: brawl ? 'street_brawl' : undefined
    }, { ttl: until ? minutes(7 * 24 * 60) : minutes(60), trim: (rows) => rows.map(({ matches, mvp_rank_counts, ...row }) => row), ...options });
}

/** Same response supplies the scoreboard, movement estimates and optional full download. */
const MATCH_FORMAT = 4;

export async function getMatch(matchId, options = {}) {
    const url = apiUrl(`/matches/${matchId}/metadata`);
    try {
        return await load(`match:${MATCH_FORMAT}:${matchId}`, async () => {
            const { data, text } = await getAnswer(url, { attempts: 2, retainText: true });
            const match = normalizeMeta(data);
            if (String(match.matchId) !== String(matchId)) throw new Error('The match number did not match the request.');
            return { ...match, archive: await packMetadata(text) };
        }, { ttl: minutes(30 * 24 * 60), ...options });
    } catch (error) {
        // Upgrade on the next successful visit, even if the old score is still fresh.
        for (const version of [3, 2]) {
            const previous = await store.get(`match:${version}:${matchId}`);
            if (!previous || String(previous.data?.matchId) !== String(matchId)) continue;
            // Older summaries used zero for absent stats. Recover the original values offline, too.
            const archive = previous.data.archive;
            const raw = await readMetadata(archive);
            if (raw) {
                try {
                    const match = normalizeMeta(JSON.parse(raw.text));
                    if (String(match.matchId) === String(matchId)) return { ...previous, data: { ...match, archive }, stale: true, error };
                } catch { /* a saved scoreboard still works without its archive */ }
            }
            return { ...previous, stale: true, error };
        }
        throw error;
    }
}

export function getHeroStats(filters = {}, options = {}) {
    return cached('/analytics/hero-stats', filterParams(filters), { ttl: minutes(60), ...options });
}

/**
 * One player's average damage per minute, per hero, over some of their Standard matches: { heroId, damage, objective }.
 * The match history has no damage. from, to: match ids; mode: 'ranked' | 'unranked' | undefined for both.
 */
export function getPlayerDamage(accountId, { heroId, mode, from, to }, options = {}) {
    return cached('/analytics/player-stats/metrics', {
        account_ids: accountId, bucket: 'hero', hero_ids: heroId || undefined, match_mode: mode, min_unix_timestamp: 0, min_match_id: from, max_match_id: to
    }, {
        ttl: minutes(60),
        trim: (rows) => rows.map((r) => ({ heroId: r.bucket, damage: r.player_damage_per_min.avg, objective: r.boss_damage_per_min.avg })),
        ...options
    });
}

/** Only the averages that lib/style.js and lib/kinds.js read. */
const USED = [...new Set([...METRICS, ...KIND_METRICS])];
const onlyUsed = (rows) => rows.map((row) => Object.fromEntries([['bucket', row.bucket], ...USED.map((field) => [field, { avg: row[field]?.avg }])]));

/** What all players make on each hero, one row per hero (see lib/style.js). */
export function getPlayerAverages(options = {}) {
    // Its own key, so that older copies, which hold less, are not used.
    return cached('/analytics/player-stats/metrics', { bucket: 'hero' }, { ttl: minutes(6 * 60), trim: onlyUsed, key: 'metrics:every', ...options });
}

/** The same for the matches of one player between two match ids. */
export function getPlayerMetrics(accountId, { from, to }, options = {}) {
    return cached('/analytics/player-stats/metrics', { account_ids: accountId, bucket: 'hero', min_unix_timestamp: 0, min_match_id: from, max_match_id: to },
        { ttl: minutes(60), trim: onlyUsed, key: `metrics:${accountId}:${from}:${to}`, ...options });
}

/** One player's damage in single matches: { matchId, damage, objective }. Matches that are not collected are left out. */
export function getMatchDamage(accountId, matchIds, options = {}) {
    return cached('/matches/metadata', {
        account_ids: accountId, match_ids: [...matchIds].sort((a, b) => a - b), only_filtered_players: true, include_player_final_stats: true, limit: matchIds.length
    }, {
        ttl: minutes(24 * 60),
        trim: (rows) => rows.map(({ match_id: matchId, players }) => {
            const stats = players?.find((p) => p.account_id === accountId)?.final_stats;
            return { matchId, damage: stats?.player_damage, objective: stats?.boss_damage };
        }),
        ...options
    });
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

// Player lookups: Steam name search, profiles, custom-URL resolution, saved & recent profiles.

import { apiGet, getJson, ApiError } from './api.js';
import { accountIdToSteam64, steam64ToAccountId, parsePlayerQuery, store } from './util.js';

// ---------------------------------------------------------------- search & profiles

function slimProfile(p) {
    return {
        accountId: Number(p.account_id),
        name: p.personaname || `Player ${p.account_id}`,
        avatar: p.avatarmedium || p.avatar || p.avatarfull || null,
        avatarFull: p.avatarfull || p.avatarmedium || p.avatar || null,
        profileUrl: p.profileurl || `https://steamcommunity.com/profiles/${accountIdToSteam64(p.account_id)}/`,
        recentMatches: Number(p.matches_played_last_30d) || 0,
        country: p.countrycode || null,
    };
}

/**
 * Search Steam profiles by display name (or account id) using the Deadlock API's index of
 * Deadlock players. Falls back to including inactive players when nobody active matches.
 */
export async function searchPlayers(query, { limit = 8 } = {}) {
    const q = String(query || '').trim();
    if (q.length < 2) return [];
    const base = { search_query: q, limit };
    let results = await apiGet('/players/steam-search', { params: base, ttl: 10 * 60_000, notFound: [] });
    if (!results.length) {
        results = await apiGet('/players/steam-search', {
            params: { ...base, min_matches_played_last_30d: 0 },
            ttl: 10 * 60_000,
            notFound: [],
        });
    }
    return results.map(slimProfile);
}

/** Steam profiles for up to 1000 account ids in one request. Returns Map accountId -> profile. */
export async function getProfiles(accountIds) {
    const ids = [...new Set(accountIds.map(Number).filter((id) => id > 0))];
    if (!ids.length) return new Map();
    const list = await apiGet('/players/steam', { params: { account_ids: ids }, ttl: 30 * 60_000, notFound: [] });
    return new Map(list.map((p) => [Number(p.account_id), slimProfile(p)]));
}

export async function getProfile(accountId) {
    const map = await getProfiles([accountId]);
    return map.get(Number(accountId)) || null;
}

/** Ranks for many players in one request. Returns Map accountId -> badge (0 = unranked). */
export async function getRanks(accountIds) {
    const ids = [...new Set(accountIds.map(Number).filter((id) => id > 0))];
    if (!ids.length) return new Map();
    const list = await apiGet('/players/rank', { params: { account_ids: ids }, ttl: 10 * 60_000, notFound: [] });
    return new Map(list.map((r) => [Number(r.account_id), Number(r.badge) || 0]));
}

export function getMatchHistory(accountId) {
    return apiGet(`/players/${accountId}/match-history`, { ttl: 2 * 60_000, timeout: 25_000 });
}

/**
 * Turn a steamcommunity.com/id/<vanity> name into an account id.
 * 1. Our /api/steam-user function (needs STEAM_API_KEY on the server).
 * 2. Otherwise, look for a Deadlock player whose profile URL uses that custom name.
 */
export async function resolveVanity(vanity) {
    try {
        const data = await getJson(`/api/steam-user?vanityurl=${encodeURIComponent(vanity)}`, { ttl: 60 * 60_000 });
        if (data?.steamid) return steam64ToAccountId(data.steamid);
    } catch {
        /* fall through to the search-based lookup */
    }

    const target = `/id/${vanity}`.toLowerCase();
    const candidates = await searchPlayers(vanity, { limit: 50 }).catch(() => []);
    const match = candidates.find((p) => p.profileUrl.toLowerCase().replace(/\/$/, '').endsWith(target));
    if (match) return match.accountId;

    throw new ApiError(
        `Couldn't find the Steam custom URL "${vanity}". Try searching by Steam name, or paste the steamcommunity.com/profiles/… link instead.`,
        { status: 404 }
    );
}

/** Resolve any saved query / typed text that points at exactly one account. Returns accountId or null. */
export async function resolveToAccount(raw) {
    const parsed = parsePlayerQuery(raw);
    if (parsed.kind === 'account') return parsed.accountId;
    if (parsed.kind === 'vanity') return resolveVanity(parsed.vanity);
    return null;
}

// ---------------------------------------------------------------- saved & recent profiles

const SAVED_KEY = 'deadlock_saved_profiles'; // same key as the previous version, so saved profiles carry over
const RECENT_KEY = 'dlc:recent-players';
const SAVED_SEEDED_KEY = 'dlc:saved-seeded';

const DEFAULT_SAVED = [
    { id: 'profile_m_vestappen', name: 'M Vestappen', query: 'https://steamcommunity.com/profiles/76561198148166542/' },
    { id: 'profile_anthony_bourdain', name: 'Anthony Bourdain Swag', query: 'https://steamcommunity.com/id/TheDolanizor' },
    { id: 'profile_frog', name: 'Frog', query: 'https://steamcommunity.com/profiles/76561199836706201' },
    { id: 'profile_garbage', name: "I'm Garbage", query: 'https://steamcommunity.com/profiles/76561198148166542' },
    { id: 'profile_pepto', name: 'Pepto-Bismol', query: 'https://steamcommunity.com/id/fisting_300_bucks' },
    { id: 'profile_bat', name: 'Bat', query: 'https://steamcommunity.com/profiles/76561199866750761/' },
];

// Emoji prefixes used by an older version of the app.
const LEGACY_NAMES = {
    '🏎️ M Vestappen': 'M Vestappen',
    '🍳 Anthony Bourdain Swag': 'Anthony Bourdain Swag',
    '🐸 Frog': 'Frog',
    "🗑️ I'm Garbage": "I'm Garbage",
    '💊 Pepto-Bismol': 'Pepto-Bismol',
    '🦇 Bat': 'Bat',
};

function normaliseSaved(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const name = LEGACY_NAMES[entry.name] || entry.name || 'Player';
    let accountId = Number(entry.accountId) || null;
    if (!accountId && entry.query) {
        const parsed = parsePlayerQuery(entry.query);
        if (parsed.kind === 'account') accountId = parsed.accountId;
    }
    if (!accountId && !entry.query) return null;
    return { id: entry.id || `acct_${accountId}`, name, accountId, query: entry.query || null, avatar: entry.avatar || null };
}

export function getSaved() {
    let list = store.get(SAVED_KEY, null);
    const seeded = store.get(SAVED_SEEDED_KEY, false);
    // Seed the defaults once. After that an empty list stays empty (the user removed them).
    if (!Array.isArray(list) || (!list.length && !seeded)) {
        list = DEFAULT_SAVED;
        store.set(SAVED_KEY, list);
    }
    if (!seeded) store.set(SAVED_SEEDED_KEY, true);
    return list.map(normaliseSaved).filter(Boolean);
}

function writeSaved(list) {
    store.set(SAVED_KEY, list);
}

export function isSaved(accountId) {
    return getSaved().some((p) => p.accountId === Number(accountId));
}

export function saveProfile(profile) {
    const list = getSaved().filter((p) => p.accountId !== profile.accountId);
    list.unshift({ id: `acct_${profile.accountId}`, name: profile.name, accountId: profile.accountId, avatar: profile.avatar || null });
    writeSaved(list.slice(0, 30));
}

export function removeSaved(id) {
    writeSaved(getSaved().filter((p) => p.id !== id));
}

/** Once a saved custom-URL entry has been resolved, remember its account id so it never needs resolving again. */
export function rememberResolved(savedId, accountId, profile) {
    const list = getSaved().map((p) =>
        p.id === savedId ? { ...p, accountId, avatar: profile?.avatar || p.avatar } : p
    );
    writeSaved(list);
}

export function getRecent() {
    const list = store.get(RECENT_KEY, []);
    return Array.isArray(list) ? list.filter((p) => p && Number(p.accountId) > 0) : [];
}

export function addRecent(profile) {
    const list = getRecent().filter((p) => p.accountId !== profile.accountId);
    list.unshift({ accountId: profile.accountId, name: profile.name, avatar: profile.avatar || null });
    store.set(RECENT_KEY, list.slice(0, 8));
}

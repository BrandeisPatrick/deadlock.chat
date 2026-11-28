// Thin wrappers around the Steam Web API. Used by api/steam-user.mjs.

const BASE_URL = 'https://api.steampowered.com';
const TIMEOUT_MS = 8000;
const STEAM64_BASE = 76561197960265728n;

async function steamGet(path, params) {
    const url = new URL(path, BASE_URL);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const response = await fetch(url, {
        headers: { 'User-Agent': 'deadlock.chat/1.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
        const error = new Error(`Steam API returned ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return response.json();
}

/** Resolve a custom profile name (steamcommunity.com/id/<vanity>) to a SteamID64, or null. */
export async function resolveVanityUrl(vanityUrl, apiKey) {
    const data = await steamGet('/ISteamUser/ResolveVanityURL/v0001/', { key: apiKey, vanityurl: vanityUrl });
    return data?.response?.success === 1 ? data.response.steamid : null;
}

/** Profile summaries for up to 100 comma-separated SteamID64s. */
export async function getPlayerSummaries(steamIds, apiKey) {
    const data = await steamGet('/ISteamUser/GetPlayerSummaries/v0002/', { key: apiKey, steamids: steamIds });
    for (const player of data?.response?.players || []) {
        if (player.steamid) player.deadlockAccountId = calculateDeadlockAccountId(player.steamid);
    }
    return data;
}

/**
 * Keyless fallback: the public community profile XML includes the SteamID64.
 * Returns null when the custom URL does not exist.
 */
export async function resolveVanityViaCommunity(vanityUrl) {
    const url = `https://steamcommunity.com/id/${encodeURIComponent(vanityUrl)}/?xml=1`;
    const response = await fetch(url, {
        headers: { 'User-Agent': 'deadlock.chat/1.0', Accept: 'text/xml' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
        const error = new Error(`Steam community returned ${response.status}`);
        error.status = response.status;
        throw error;
    }
    const xml = await response.text();
    const match = xml.match(/<steamID64>(7656119\d{10})<\/steamID64>/);
    return match ? match[1] : null;
}

export function calculateDeadlockAccountId(steamId) {
    return (BigInt(steamId) - STEAM64_BASE).toString();
}

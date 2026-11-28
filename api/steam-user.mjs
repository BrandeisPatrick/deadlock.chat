// Steam lookups done server-side.
//
//   GET /api/steam-user?vanityurl=<custom name>   -> { resolved, steamid, deadlockAccountId }
//       Uses the Steam Web API when STEAM_API_KEY is set, otherwise the public community
//       profile XML, so steamcommunity.com/id/<name> links work even without a key.
//   GET /api/steam-user?steamids=<id64>[,<id64>…] -> Steam GetPlayerSummaries response (needs STEAM_API_KEY)
//
// The frontend only calls this for /id/<name> links. Name search, profiles and avatars come
// from the Deadlock API, which needs no key.

import { resolveVanityUrl, resolveVanityViaCommunity, getPlayerSummaries, calculateDeadlockAccountId } from './steam-api.mjs';

const STEAM_ID64 = /^7656119\d{10}$/;
const VANITY = /^[A-Za-z0-9_-]{2,32}$/;

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
    }
    if (req.method !== 'GET') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const vanity = String(req.query.vanityurl || req.query.player_name || '').trim();
    const steamids = String(req.query.steamids || '').trim();

    if (!vanity && !steamids) {
        return res.status(400).json({
            error: 'steamids or vanityurl parameter required',
            examples: ['/api/steam-user?vanityurl=username', '/api/steam-user?steamids=76561197960361544'],
        });
    }

    const ids = steamids ? steamids.split(',').map((s) => s.trim()).filter(Boolean) : [];
    if (ids.length > 100 || ids.some((id) => !STEAM_ID64.test(id))) {
        return res.status(400).json({ error: 'steamids must be up to 100 comma-separated SteamID64 values.' });
    }
    if (vanity && !VANITY.test(vanity)) {
        return res.status(400).json({ error: 'vanityurl must be 2-32 letters, numbers, "_" or "-".' });
    }

    const apiKey = process.env.STEAM_API_KEY;

    try {
        if (vanity && !ids.length) {
            // Steam Web API when a key is configured; the public community XML otherwise (or if the API fails).
            let steamid = null;
            let resolvedByApi = false;
            if (apiKey) {
                try {
                    steamid = await resolveVanityUrl(vanity, apiKey);
                    resolvedByApi = true;
                } catch (error) {
                    console.warn('ResolveVanityURL failed, trying community profile:', error.message);
                }
            }
            if (!resolvedByApi) steamid = await resolveVanityViaCommunity(vanity);

            if (!steamid) {
                res.setHeader('Cache-Control', 's-maxage=600');
                return res.status(404).json({ error: 'Player not found', message: 'No Steam user has that custom URL.', vanityurl: vanity });
            }
            res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
            return res.status(200).json({
                resolved: true,
                vanityurl: vanity,
                steamid,
                deadlockAccountId: calculateDeadlockAccountId(steamid),
            });
        }

        if (!apiKey) {
            return res.status(503).json({
                error: 'Steam API key not configured',
                details: 'Set STEAM_API_KEY in the Vercel project environment variables to enable profile summaries.',
            });
        }
        const data = await getPlayerSummaries(ids.join(','), apiKey);
        res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
        return res.status(200).json(data);
    } catch (error) {
        const timedOut = error?.name === 'TimeoutError';
        console.error('steam-user error:', error);
        return res.status(timedOut ? 504 : 502).json({
            error: timedOut ? 'Steam API timed out' : 'Failed to fetch Steam data',
        });
    }
}

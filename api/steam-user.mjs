/**
 * Steam lookups that a browser cannot do itself.
 *   /api/steam-user?vanityurl=name    custom URL -> { steamid, deadlockAccountId }
 *   /api/steam-user?steamids=1,2      profiles (needs STEAM_API_KEY)
 *
 * Custom URLs also resolve without STEAM_API_KEY, through Steam's public profile feed.
 */
import { calculateDeadlockAccountId, getPlayerSummaries, resolveVanityPublic, resolveVanityUrl } from './_steam-api.mjs';

const VANITY = /^[A-Za-z0-9_-]{2,64}$/;
const STEAM_IDS = /^\d{17}(,\d{17}){0,99}$/;

export default async function handler(req, res) {
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

    const { steamids, vanityurl } = req.query;
    const apiKey = process.env.STEAM_API_KEY;

    try {
        if (vanityurl) {
            if (!VANITY.test(vanityurl)) return res.status(400).json({ error: 'That is not a valid Steam custom URL.' });
            const steamid = apiKey ? await resolveVanityUrl(vanityurl, apiKey) : await resolveVanityPublic(vanityurl);
            if (!steamid) return res.status(404).json({ error: 'No Steam profile uses that custom URL.' });
            res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
            return res.status(200).json({ resolved: true, vanityurl, steamid, deadlockAccountId: calculateDeadlockAccountId(steamid) });
        }
        if (steamids) {
            if (!STEAM_IDS.test(steamids)) return res.status(400).json({ error: 'steamids must be 17-digit SteamID64 values, separated by commas.' });
            if (!apiKey) return res.status(503).json({ error: 'Steam profiles need STEAM_API_KEY on the server.' });
            res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
            return res.status(200).json(await getPlayerSummaries(steamids, apiKey));
        }
        return res.status(400).json({ error: 'Pass vanityurl or steamids.' });
    } catch (error) {
        console.error('Steam lookup failed:', error.message);
        res.setHeader('Cache-Control', 'no-store');
        return res.status(502).json({ error: 'Steam did not answer. Try again in a moment.' });
    }
}

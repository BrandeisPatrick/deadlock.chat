// Same-origin proxy for the Deadlock API: /api/deadlock-proxy?url=<encoded api.deadlock-api.com URL>
//
// Only https://api.deadlock-api.com URLs are allowed. (This used to fetch any URL it was given,
// which made it an open proxy.) The frontend normally calls the API directly or through the
// /api/* rewrite in vercel.json; this function is kept for compatibility.

const ALLOWED_HOSTS = new Set(['api.deadlock-api.com']);
const TIMEOUT_MS = 9000; // under the 10 s function limit in vercel.json

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
    }
    if (req.method !== 'GET') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
    }

    let target;
    try {
        target = new URL(String(req.query.url || ''));
    } catch {
        res.status(400).json({ error: 'Missing or invalid "url" query parameter.' });
        return;
    }
    if (target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname)) {
        res.status(400).json({ error: 'Only https://api.deadlock-api.com URLs can be proxied.' });
        return;
    }

    try {
        const upstream = await fetch(target, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const body = await upstream.text();
        res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
        if (upstream.ok) res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
        res.status(upstream.status).send(body);
    } catch (error) {
        const timedOut = error?.name === 'TimeoutError';
        res.status(timedOut ? 504 : 502).json({ error: timedOut ? 'Deadlock API timed out.' : 'Could not reach the Deadlock API.' });
    }
}

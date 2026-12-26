/**
 * GET proxy for the public Deadlock API, for clients that cannot call it directly.
 *   /api/deadlock-proxy?url=https://api.deadlock-api.com/v1/...
 * Only that host is allowed: an open proxy would let anyone use this server to reach other sites.
 */
const ALLOWED_ORIGIN = 'https://api.deadlock-api.com';

export default async function handler(req, res) {
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

    let target;
    try { target = new URL(String(req.query.url ?? '')); } catch { return res.status(400).json({ error: 'Pass a full URL in the "url" parameter.' }); }
    if (target.origin !== ALLOWED_ORIGIN || !target.pathname.startsWith('/v1/') || target.username || target.password) {
        return res.status(403).json({ error: `Only ${ALLOWED_ORIGIN}/v1/ can be proxied.` });
    }

    try {
        // No redirects: a redirect could lead off the allowed host.
        const response = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(9000) });
        if (!response.ok) return res.status(response.status).json({ error: response.statusText || 'Deadlock API error' });
        return res.status(200).json(await response.json());
    } catch (error) {
        console.error('Deadlock proxy error:', error);
        return res.status(502).json({ error: 'The Deadlock API did not answer.' });
    }
}

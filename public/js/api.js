// One fetch layer for the whole app.
//
// - Calls https://api.deadlock-api.com/v1 directly (it sends CORS headers), so each visitor's
//   requests count against their own rate limit instead of one shared Vercel IP.
// - If a direct call fails at the network level (blocked, CORS, DNS), it switches to the
//   /api/* rewrite in vercel.json for a few minutes.
// - Every request has a timeout, retries 429/5xx/network errors with backoff (honouring
//   Retry-After), de-duplicates identical in-flight requests and caches successes in memory.

const DIRECT_BASE = 'https://api.deadlock-api.com/v1';
const PROXY_BASE = '/api';

// After a direct call fails at the network level, use the /api rewrite for a while, then try direct again.
// (Gateway errors from the API's CDN arrive without CORS headers and look like network failures.)
const PROXY_FOR_MS = 5 * 60_000;
let proxyUntil = 0;
const proxyActive = () => Date.now() < proxyUntil;

export class ApiError extends Error {
    constructor(message, { status = 0, kind = 'http', retryAfter = 0, detail = '' } = {}) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.kind = kind; // 'http' | 'network' | 'timeout' | 'offline' | 'parse'
        this.retryAfter = retryAfter; // seconds the server asked us to wait (0 if not given)
        this.detail = detail; // the API's own error text, if any
    }
}

/** Longest Retry-After we will sit and wait for before giving up and telling the user. */
const MAX_WAIT_S = 10;

const cache = new Map(); // key -> { data, expires }
const inflight = new Map(); // key -> Promise

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function toQuery(params) {
    if (!params) return '';
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null || value === '') continue;
        search.set(key, Array.isArray(value) ? value.join(',') : String(value));
    }
    const qs = search.toString();
    return qs ? `?${qs}` : '';
}

export function waitText(seconds) {
    if (!seconds || seconds <= 60) return 'in a minute';
    const minutes = Math.ceil(seconds / 60);
    return minutes >= 60 ? `in about ${Math.round(minutes / 60)} hour${minutes >= 90 ? 's' : ''}` : `in about ${minutes} minutes`;
}

function friendlyHttpMessage(status, detail, retryAfter) {
    if (status === 429) return `The Deadlock API is rate limiting requests. Please try again ${waitText(retryAfter)}.`;
    if (status >= 500) {
        const why = detail ? detail.replace(/\s*Retry after the delay in the Retry-After header\.?/i, '').trim() : '';
        return `The Deadlock API couldn't complete this request${why ? ` (${why.replace(/\.$/, '')})` : ` (HTTP ${status})`}. Please try again ${waitText(retryAfter)}.`;
    }
    if (status === 404) return detail || 'Not found.';
    return detail || `Request failed (HTTP ${status}).`;
}

async function fetchWithTimeout(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    } catch (error) {
        if (controller.signal.aborted) {
            throw new ApiError('The request timed out. The API may be slow right now; please try again.', { kind: 'timeout' });
        }
        throw new ApiError('Could not reach the server. Check your connection and try again.', { kind: 'network' });
    } finally {
        clearTimeout(timer);
    }
}

function retryAfterSeconds(response) {
    const value = Number(response?.headers?.get('Retry-After'));
    return Number.isFinite(value) && value > 0 ? value : 0;
}

function backoffDelay(attempt, retryAfter = 0) {
    if (retryAfter > 0) return retryAfter * 1000;
    return Math.min(500 * 2 ** attempt, 4000) + Math.random() * 250;
}

/**
 * Low-level request with retries. `urlFor(proxied)` returns the URL to hit.
 * `canProxy` enables the direct -> /api fallback (Deadlock API paths only).
 */
async function request(urlFor, { timeout, retries, canProxy }) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new ApiError("You're offline. Reconnect and try again.", { kind: 'offline' });
    }

    let lastError;
    let switchedToProxy = false;
    let proxied = canProxy && proxyActive();

    for (let attempt = 0; attempt <= retries; attempt++) {
        let response;
        try {
            response = await fetchWithTimeout(urlFor(proxied), timeout);
        } catch (error) {
            lastError = error;
            // A direct call that never reached the API: try the same-origin rewrite straight away.
            if (canProxy && !proxied && !switchedToProxy && error.kind === 'network') {
                proxyUntil = Date.now() + PROXY_FOR_MS;
                proxied = true;
                switchedToProxy = true;
                attempt--; // the switch does not count as a retry
                continue;
            }
            if (attempt < retries) await sleep(backoffDelay(attempt));
            continue;
        }

        if (response.ok) {
            try {
                return await response.json();
            } catch {
                throw new ApiError('The server sent an unreadable response.', { status: response.status, kind: 'parse' });
            }
        }

        let detail = '';
        try {
            const body = await response.json();
            detail = body?.error || body?.message || '';
        } catch {
            /* body was not JSON */
        }

        const retryAfter = retryAfterSeconds(response);
        const retryable = response.status === 429 || response.status >= 500;
        lastError = new ApiError(friendlyHttpMessage(response.status, detail, retryAfter), {
            status: response.status,
            retryAfter,
            detail,
        });
        // Don't retry client errors, or when the server asks us to wait longer than is reasonable.
        if (!retryable || retryAfter > MAX_WAIT_S) throw lastError;
        if (attempt < retries) await sleep(backoffDelay(attempt, retryAfter));
    }

    throw lastError;
}

function cached(key, ttl, run) {
    const hit = cache.get(key);
    if (hit && hit.expires > Date.now()) return Promise.resolve(hit.data);
    if (inflight.has(key)) return inflight.get(key);

    const promise = run()
        .then((data) => {
            if (ttl > 0) cache.set(key, { data, expires: Date.now() + ttl });
            return data;
        })
        .finally(() => inflight.delete(key));
    inflight.set(key, promise);
    return promise;
}

/**
 * GET a Deadlock API path, e.g. apiGet('/players/123/match-history').
 * Options: params, ttl (ms, default 5 min), timeout (ms), retries, notFound (value to return on 404).
 */
export function apiGet(path, { params, ttl = 5 * 60_000, timeout = 15_000, retries = 2, notFound } = {}) {
    const query = toQuery(params);
    const key = `api:${path}${query}`;
    return cached(key, ttl, async () => {
        try {
            return await request((proxied) => `${proxied ? PROXY_BASE : DIRECT_BASE}${path}${query}`, {
                timeout,
                retries,
                canProxy: true,
            });
        } catch (error) {
            if (notFound !== undefined && error.status === 404) return notFound;
            throw error;
        }
    });
}

/** GET any same-origin JSON endpoint (our own serverless functions). */
export function getJson(url, { ttl = 5 * 60_000, timeout = 10_000, retries = 1 } = {}) {
    return cached(`url:${url}`, ttl, () => request(() => url, { timeout, retries, canProxy: false }));
}

export function clearApiCache() {
    cache.clear();
}

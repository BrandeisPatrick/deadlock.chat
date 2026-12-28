/**
 * Network layer: request scheduling, retries and friendly errors.
 * Works in the browser and in Node (the AI endpoint and the unit tests use it).
 */

const MAX_CONCURRENT = 6;
/** Statistics over millions of matches can take many seconds. They leave room for players and matches. */
const MAX_SLOW = 4;
const isSlow = (url) => url.includes('/analytics/');
const MAX_ATTEMPTS = 4;
const TIMEOUT_MS = 30_000;
const RETRY_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

const MESSAGES = {
    offline: 'You are offline. Saved data still works.',
    timeout: 'The Deadlock API took too long to answer. Try again in a moment.',
    limited: 'Too many requests right now. Wait a few seconds and try again.',
    missing: 'Nothing found.',
    bad: 'The Deadlock API did not accept that request.',
    server: 'The Deadlock API is having trouble right now. Try again in a moment.'
};

export class ApiError extends Error {
    constructor(kind, status = 0, detail = '') {
        super(MESSAGES[kind] ?? MESSAGES.server);
        this.name = 'ApiError';
        this.kind = kind;
        this.status = status;
        this.detail = detail;
    }

    /** The API's hourly limit on Steam lookups, shared by everyone. Waiting a few seconds does not help. */
    get usedUp() { return this.status === 429 && /global/i.test(this.detail); }
}

function kindOf(status) {
    if (status === 404) return 'missing';
    if (status === 429) return 'limited';
    if (status === 408 || status === 504 || status === 522 || status === 524) return 'timeout';
    if (status >= 400 && status < 500) return 'bad';
    return 'server';
}

const running = { all: 0, slow: 0 };
const waiting = [];

/** Claims a place for a request, if there is one. */
function claim(slow) {
    if (running.all >= MAX_CONCURRENT || (slow && running.slow >= MAX_SLOW)) return false;
    running.all += 1;
    if (slow) running.slow += 1;
    return true;
}

async function slot(slow, task) {
    if (!claim(slow)) await new Promise((start) => waiting.push({ slow, start }));
    try { return await task(); } finally {
        running.all -= 1;
        if (slow) running.slow -= 1;
        // The place is claimed before the waiting request wakes up, so nothing can slip in between.
        const next = waiting.findIndex((request) => claim(request.slow));
        if (next >= 0) waiting.splice(next, 1)[0].start();
    }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function retryDelay(attempt, response) {
    const header = Number(response?.headers?.get?.('retry-after'));
    if (Number.isFinite(header) && header > 0) return Math.min(header, 20) * 1000;
    return 600 * 2 ** attempt + Math.random() * 300;
}

async function once(url, timeoutMs, cache, retainText) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        // No custom headers: that keeps this a simple CORS request with no preflight.
        const response = await fetch(url, { signal: controller.signal, cache });
        if (!response.ok) {
            const detail = (await response.text().catch(() => '')).slice(0, 200);
            return { response, error: new ApiError(kindOf(response.status), response.status, detail) };
        }
        // A raw match download must preserve the original decimal and 64-bit integer literals.
        if (retainText) {
            const text = await response.text();
            return { data: JSON.parse(text), text, headers: response.headers };
        }
        return { data: await response.json(), headers: response.headers };
    } catch (error) {
        if (error?.name === 'AbortError') return { error: new ApiError('timeout') };
        if (globalThis.navigator?.onLine === false) return { error: new ApiError('offline') };
        return { error: new ApiError('server', 0, String(error?.message ?? error)) };
    } finally {
        clearTimeout(timer);
    }
}

/**
 * GET a JSON document, with up to 6 requests in flight and retries on transient failures.
 * cache: fetch cache mode; 'no-store' skips the browser's own copy.
 * Resolves with { data, headers } and, only with retainText, the original JSON text.
 */
export async function getAnswer(url, { attempts = MAX_ATTEMPTS, timeoutMs = TIMEOUT_MS, cache = 'default', retainText = false } = {}) {
    let failure;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
        const answer = await slot(isSlow(url), () => once(url, timeoutMs, cache, retainText));
        const { error, response } = answer;
        if (!error) return answer;
        failure = error;
        const retryable = !error.usedUp && (error.status === 0 ? error.kind !== 'offline' : RETRY_STATUS.has(error.status));
        if (!retryable || attempt === attempts - 1) break;
        await sleep(retryDelay(attempt, response));
    }
    throw failure;
}

/** The same, for callers that only need the document. */
export const getJson = async (url, options) => (await getAnswer(url, options)).data;

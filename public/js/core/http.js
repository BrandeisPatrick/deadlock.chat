/**
 * Network layer: request scheduling, retries and friendly errors.
 * Works in the browser and in Node (the AI endpoint and the unit tests use it).
 */

const MAX_CONCURRENT = 6;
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
}

function kindOf(status) {
    if (status === 404) return 'missing';
    if (status === 429) return 'limited';
    if (status === 408 || status === 504 || status === 522 || status === 524) return 'timeout';
    if (status >= 400 && status < 500) return 'bad';
    return 'server';
}

let active = 0;
const waiting = [];

async function slot(task) {
    if (active >= MAX_CONCURRENT) await new Promise((resolve) => waiting.push(resolve));
    else active += 1;
    try { return await task(); } finally {
        const next = waiting.shift();
        if (next) next(); else active -= 1;
    }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function retryDelay(attempt, response) {
    const header = Number(response?.headers?.get?.('retry-after'));
    if (Number.isFinite(header) && header > 0) return Math.min(header, 20) * 1000;
    return 600 * 2 ** attempt + Math.random() * 300;
}

async function once(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        // No custom headers: that keeps this a simple CORS request with no preflight.
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) {
            const detail = (await response.text().catch(() => '')).slice(0, 200);
            return { response, error: new ApiError(kindOf(response.status), response.status, detail) };
        }
        return { data: await response.json() };
    } catch (error) {
        if (error?.name === 'AbortError') return { error: new ApiError('timeout') };
        if (globalThis.navigator?.onLine === false) return { error: new ApiError('offline') };
        return { error: new ApiError('server', 0, String(error?.message ?? error)) };
    } finally {
        clearTimeout(timer);
    }
}

/** GET a JSON document, with up to 6 requests in flight and retries on transient failures. */
export async function getJson(url, { attempts = MAX_ATTEMPTS, timeoutMs = TIMEOUT_MS } = {}) {
    let failure;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
        const { data, error, response } = await slot(() => once(url, timeoutMs));
        if (!error) return data;
        failure = error;
        // The API's hourly limit, shared by everyone, does not clear within a few retries.
        const usedUp = error.status === 429 && /global/i.test(error.detail);
        const retryable = !usedUp && (error.status === 0 ? error.kind !== 'offline' : RETRY_STATUS.has(error.status));
        if (!retryable || attempt === attempts - 1) break;
        await sleep(retryDelay(attempt, response));
    }
    throw failure;
}

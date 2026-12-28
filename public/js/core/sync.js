/**
 * Sync engine. Every read goes through load(): saved data is returned at once,
 * and refreshed in the background when it is older than its time-to-live.
 *
 * Listeners get a 'status' event with { state, pending, lastSync } where state is
 * 'syncing' | 'synced' | 'offline' | 'limited' | 'error'. lastSync is null until something was synced.
 */
import { store } from './store.js';

const events = new EventTarget();
const inflight = new Map();
let pending = 0;
let lastSync = null;
/** What went wrong last: 'error', 'limited' or '' */
let problem = '';

export const minutes = (n) => n * 60 * 1000;

export function status() {
    const offline = globalThis.navigator?.onLine === false;
    const state = offline ? 'offline' : pending > 0 ? 'syncing' : problem || 'synced';
    return { state, pending, lastSync };
}

function announce() {
    events.dispatchEvent(new CustomEvent('status', { detail: status() }));
}

/** Counts saved data that is still fresh as synced at the moment it was downloaded. */
export function noteSync(at) {
    if (at <= (lastSync ?? 0)) return;
    lastSync = at;
    announce();
}

/** Subscribe to sync status. Returns an unsubscribe function. */
export function onStatus(listener) {
    const handler = (event) => listener(event.detail);
    events.addEventListener('status', handler);
    listener(status());
    return () => events.removeEventListener('status', handler);
}

export function onReconnect(listener, options) {
    events.addEventListener('reconnect', listener, options);
}

if (typeof window !== 'undefined') {
    let wasOffline = false;
    let timer;
    function checkConnection() {
        clearTimeout(timer);
        const offline = navigator.onLine === false;
        // After an offline reload Firefox can change onLine without firing "online".
        // Check the browser flag only while visible and offline. This makes no network requests.
        if (offline && !document.hidden) timer = setTimeout(checkConnection, 3000);
        if (offline === wasOffline) return;
        wasOffline = offline;
        announce();
        if (!offline) events.dispatchEvent(new Event('reconnect'));
    }
    window.addEventListener('online', checkConnection);
    window.addEventListener('offline', checkConnection);
    document.addEventListener('visibilitychange', checkConnection);
    checkConnection();
}

function refresh(key, fetcher) {
    if (inflight.has(key)) return inflight.get(key);
    pending += 1;
    announce();
    const job = (async () => {
        try {
            const answer = { ageMs: 0 };
            const data = await fetcher(answer);
            const at = Date.now() - answer.ageMs;
            // A copy from the API's CDN can be older than what a forced sync, here or in another tab, has saved in the meantime.
            const kept = answer.ageMs ? await store.get(key, { shared: true }) : null;
            const record = kept?.at > at ? kept : await store.set(key, data, at);
            lastSync = Math.max(lastSync ?? 0, record.at);
            problem = '';
            return record;
        } catch (error) {
            // "Not found" is an answer. The hourly limit on Steam lookups only affects matches nobody has opened yet.
            if (error?.kind === 'limited') problem = error.usedUp ? problem : 'limited';
            else if (!['missing', 'bad'].includes(error?.kind)) problem = 'error';
            throw error;
        } finally {
            pending -= 1;
            inflight.delete(key);
            announce();
        }
    })();
    inflight.set(key, job);
    return job;
}

/**
 * Read through the cache.
 *
 * @param {string} key       cache key
 * @param {Function} fetcher async function returning plain JSON-serialisable data; it can set ageMs on the
 *                           object it is given when the answer was already that old
 * @param {object} options
 *   ttl       ms during which saved data counts as fresh
 *   force     skip saved data and fetch now (saved data is still used if that fails)
 *   trust     (data) => boolean: whether out-of-date data may be shown while it refreshes
 *   onUpdate  called with { data, at, stale } when a background refresh finishes
 *   signal    AbortSignal of the view; onUpdate is not called after it aborts
 * @returns {Promise<{data:any, at:number, stale:boolean, error?:Error}>}
 */
export async function load(key, fetcher, { ttl = minutes(5), force = false, trust = () => true, onUpdate, signal } = {}) {
    const saved = await store.get(key);
    if (saved && !force) {
        if (Date.now() - saved.at < ttl) return { ...saved, stale: false };
        if (trust(saved.data)) {
            const job = refresh(key, fetcher);
            job.then(
                (record) => { if (!signal?.aborted) onUpdate?.({ ...record, stale: false }); },
                () => { /* the status pill reports it; saved data stays on screen */ }
            );
            return { ...saved, stale: true };
        }
    }
    // A background refresh that is already running would answer a forced one without asking again.
    if (force) await inflight.get(key)?.catch(() => {});
    try {
        return { ...(await refresh(key, fetcher)), stale: false };
    } catch (error) {
        if (saved && trust(saved.data)) return { ...saved, stale: true, error };
        throw error;
    }
}

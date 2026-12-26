/**
 * Sync engine. Every read goes through load(): saved data is returned at once,
 * and refreshed in the background when it is older than its time-to-live.
 *
 * Listeners get a 'status' event with { state, pending, lastSync } where state is
 * 'syncing' | 'synced' | 'offline' | 'error'.
 */
import { store } from './store.js';

const events = new EventTarget();
const inflight = new Map();
let pending = 0;
let lastSync = null;
let failed = false;

export const minutes = (n) => n * 60 * 1000;

export function status() {
    const offline = globalThis.navigator?.onLine === false;
    const state = offline ? 'offline' : pending > 0 ? 'syncing' : failed ? 'error' : 'synced';
    return { state, pending, lastSync };
}

function announce() {
    events.dispatchEvent(new CustomEvent('status', { detail: status() }));
}

/** Subscribe to sync status. Returns an unsubscribe function. */
export function onStatus(listener) {
    const handler = (event) => listener(event.detail);
    events.addEventListener('status', handler);
    listener(status());
    return () => events.removeEventListener('status', handler);
}

if (typeof window !== 'undefined') {
    window.addEventListener('online', announce);
    window.addEventListener('offline', announce);
}

function refresh(key, fetcher) {
    if (inflight.has(key)) return inflight.get(key);
    pending += 1;
    announce();
    const job = (async () => {
        try {
            const data = await fetcher();
            const record = await store.set(key, data);
            lastSync = record.at;
            failed = false;
            return record;
        } catch (error) {
            // "Not found" is an answer and a rate limit is a pause; neither means that syncing is broken.
            if (!['missing', 'bad', 'limited'].includes(error?.kind)) failed = true;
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
 * @param {Function} fetcher async function returning plain JSON-serialisable data
 * @param {object} options
 *   ttl       ms during which saved data counts as fresh
 *   force     skip saved data and fetch now (saved data is still used if that fails)
 *   onUpdate  called with { data, at, stale } when a background refresh finishes
 *   signal    AbortSignal of the view; onUpdate is not called after it aborts
 * @returns {Promise<{data:any, at:number, stale:boolean, error?:Error}>}
 */
export async function load(key, fetcher, { ttl = minutes(5), force = false, onUpdate, signal } = {}) {
    const saved = await store.get(key);
    if (saved && !force) {
        if (Date.now() - saved.at < ttl) return { ...saved, stale: false };
        const job = refresh(key, fetcher);
        job.then(
            (record) => { if (!signal?.aborted) onUpdate?.({ ...record, stale: false }); },
            () => { /* the status pill reports it; saved data stays on screen */ }
        );
        return { ...saved, stale: true };
    }
    try {
        return { ...(await refresh(key, fetcher)), stale: false };
    } catch (error) {
        if (saved) return { ...saved, stale: true, error };
        throw error;
    }
}

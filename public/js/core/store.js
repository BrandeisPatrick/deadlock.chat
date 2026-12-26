/**
 * Small key-value store on IndexedDB, so data survives reloads and works offline.
 * Falls back to memory when IndexedDB is unavailable (private windows, old webviews).
 */

const DB_NAME = 'deadlock-chat';
const STORE = 'kv';
/** Twice the longest time-to-live (30 days), so whatever was opened in the last month is still here. */
const MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000;
/** AI reviews cannot be downloaded again and cost the user money, so only remove() deletes them. */
const isKept = (key) => String(key).startsWith('ai:');

const memory = new Map();
let dbPromise;

function openDb() {
    dbPromise ??= new Promise((resolve) => {
        if (!('indexedDB' in globalThis)) return resolve(null);
        let request;
        try { request = indexedDB.open(DB_NAME, 1); } catch { return resolve(null); }
        request.onupgradeneeded = () => request.result.createObjectStore(STORE);
        request.onsuccess = () => {
            request.result.onversionchange = () => request.result.close();
            resolve(request.result);
        };
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
    });
    return dbPromise;
}

async function run(mode, action) {
    const db = await openDb();
    if (!db) return undefined;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(STORE, mode);
            const request = action(tx.objectStore(STORE));
            tx.oncomplete = () => resolve(request?.result);
            tx.onerror = tx.onabort = () => resolve(undefined);
        } catch { resolve(undefined); }
    });
}

function deleteWhere(matches) {
    return run('readwrite', (s) => {
        const request = s.openCursor();
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return;
            if (matches(cursor.value, cursor.key)) cursor.delete();
            cursor.continue();
        };
        return request;
    });
}

export const store = {
    /** Returns { data, at } or undefined. shared: read what other tabs saved, not this tab's copy. */
    async get(key, { shared = false } = {}) {
        if (memory.has(key) && !shared) return memory.get(key);
        const record = await run('readonly', (s) => s.get(key));
        if (record) memory.set(key, record);
        return record ?? memory.get(key);
    },
    async set(key, data, at = Date.now()) {
        const record = { data, at };
        memory.set(key, record);
        await run('readwrite', (s) => s.put(record, key));
        return record;
    },
    async remove(key) {
        memory.delete(key);
        await run('readwrite', (s) => s.delete(key));
    },
    /** Deletes everything that can be downloaded again. */
    async clear() {
        [...memory.keys()].filter((key) => !isKept(key)).forEach((key) => memory.delete(key));
        await deleteWhere((record, key) => !isKept(key));
    },
    /** Deletes the saved AI reviews. */
    async clearReviews() {
        [...memory.keys()].filter(isKept).forEach((key) => memory.delete(key));
        await deleteWhere((record, key) => isKept(key));
    },
    /** Drops records that have not been downloaded again for two months. */
    async prune(now = Date.now()) {
        await deleteWhere((record, key) => !isKept(key) && now - (record?.at ?? 0) > MAX_AGE_MS);
    }
};

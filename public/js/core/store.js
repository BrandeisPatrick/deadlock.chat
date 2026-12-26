/**
 * Small key-value store on IndexedDB, so data survives reloads and works offline.
 * Falls back to memory when IndexedDB is unavailable (private windows, old webviews).
 */

const DB_NAME = 'deadlock-chat';
const STORE = 'kv';
const MAX_AGE_MS = 21 * 24 * 60 * 60 * 1000;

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

export const store = {
    /** Returns { data, at } or undefined. */
    async get(key) {
        if (memory.has(key)) return memory.get(key);
        const record = await run('readonly', (s) => s.get(key));
        if (record) memory.set(key, record);
        return record;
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
    async clear() {
        memory.clear();
        await run('readwrite', (s) => s.clear());
    },
    /** Drops records that have not been refreshed for three weeks. */
    async prune(now = Date.now()) {
        await run('readwrite', (s) => {
            const request = s.openCursor();
            request.onsuccess = () => {
                const cursor = request.result;
                if (!cursor) return;
                if (now - (cursor.value?.at ?? 0) > MAX_AGE_MS) cursor.delete();
                cursor.continue();
            };
            return request;
        });
    }
};

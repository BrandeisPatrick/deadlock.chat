/**
 * The user's own AI key: provider, key and model, kept in this browser only.
 *
 * The key stays in sessionStorage (gone when the tab closes) unless the user ticks
 * "Remember on this device", which moves it to localStorage. It must never reach the
 * data store, a URL, a log, an error message or our own server; only ai/providers.js
 * reads it, to send it to the provider it belongs to.
 */
const SLOT = 'deadlock_ai';

// Used when the browser blocks web storage: the key then lasts until the page is reloaded.
let memory = null;

const area = (name) => { try { return globalThis[name] ?? null; } catch { return null; } };

function read(name) {
    try {
        const saved = JSON.parse(area(name)?.getItem(SLOT) ?? 'null');
        return saved?.provider && saved.key ? saved : null;
    } catch { return null; }
}

function write(name, config) {
    try { area(name).setItem(SLOT, JSON.stringify(config)); return true; } catch { return false; }
}

function erase(name) {
    try { area(name)?.removeItem(SLOT); } catch { /* storage is blocked, so nothing is in it */ }
}

/** Returns { provider, key, model, remembered } or null. */
export function aiConfig() {
    const session = read('sessionStorage');
    if (session) return { ...session, remembered: false };
    const local = read('localStorage');
    if (local) return { ...local, remembered: true };
    return memory && { ...memory, remembered: false };
}

/** Saves the key in one place and removes it from the other. */
export function saveAiConfig({ provider, key, model }, remember = false) {
    removeKey();
    const config = { provider, key, model };
    if (!write(remember ? 'localStorage' : 'sessionStorage', config)) memory = config;
}

export function setModel(model) {
    const config = aiConfig();
    if (config) saveAiConfig({ ...config, model }, config.remembered);
}

export function removeKey() {
    memory = null;
    erase('sessionStorage');
    erase('localStorage');
}

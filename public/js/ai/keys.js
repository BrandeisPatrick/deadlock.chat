/** Personal keys live only in this document. A reload must require a new key.
 * Other GitHub Pages projects can share this origin's web storage.
 */
let current = null;

export function aiConfig() {
    return current;
}

export function saveAiConfig({ provider, key, model }) {
    current = { provider, key, model };
}

export function setModel(model) {
    if (current) current = { ...current, model };
}

export function removeKey() {
    current = null;
}

// Discard credentials from an older version without ever reading or reusing them.
for (const area of ['sessionStorage', 'localStorage']) {
    try { globalThis[area]?.removeItem('deadlock_ai'); } catch { /* Storage may be blocked. */ }
}

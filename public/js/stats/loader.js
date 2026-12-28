/**
 * Loads the numbers for the selected filters. Uncommon filters can take over ten
 * seconds, so what is already on screen stays there until the answer arrives, and
 * answers for filters that are no longer selected are dropped.
 */

import { timeAgo } from '../lib/format.js';
import { status } from '../core/sync.js';

export const BUSY_TEXT = 'Loading. This can take 10 seconds';

/** Age of an answer. A refresh that failed or cannot start (offline) must not read as "Refreshing" forever. */
export function freshText({ at, stale }) {
    return stale && status().state === 'syncing' ? 'Refreshing' : `Updated ${timeAgo(at)}`;
}

/** Sets a live region's text only when it differs, so screen readers do not repeat it. */
export function announce(element, text) {
    if (element.textContent !== text) element.textContent = text;
}

/** Saved data answers within milliseconds; waiting this long avoids a flash of the busy state. */
const BUSY_AFTER_MS = 150;

/**
 * draw(state) is called on every change. state:
 *   shown    the filters that `parts` belongs to
 *   wanted   the filters selected now
 *   parts    { name: { data, at, stale } | null } or null before the first answer
 *   loading, error
 */
export function createLoader(viewSignal, draw) {
    const state = { shown: null, wanted: null, parts: null, loading: false, error: null };
    let current = new AbortController();
    viewSignal.addEventListener('abort', () => current.abort(), { once: true });

    /** sources: { name: (options) => Promise }. The first one has to succeed; the others may fail. */
    async function run(filters, sources) {
        current.abort();
        current = new AbortController();
        const { signal } = current;
        const names = Object.keys(sources);
        const newer = {};
        Object.assign(state, { wanted: filters, loading: true, error: null });
        const busy = setTimeout(() => draw(state), state.parts ? BUSY_AFTER_MS : 0);

        const answers = await Promise.allSettled(names.map((name) => sources[name]({
            signal,
            onUpdate(next) {
                newer[name] = next;
                if (state.loading) return;
                state.parts = { ...state.parts, [name]: next };
                draw(state);
            }
        })));
        clearTimeout(busy);
        if (signal.aborted) return;

        state.loading = false;
        if (answers[0].status === 'rejected') {
            Object.assign(state, { parts: null, shown: null, error: answers[0].reason });
        } else {
            state.shown = filters;
            state.parts = Object.fromEntries(names.map((name, i) => [name, newer[name] ?? answers[i].value ?? null]));
        }
        draw(state);
    }

    return { state, run };
}

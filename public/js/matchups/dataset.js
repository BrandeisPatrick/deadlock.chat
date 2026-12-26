/**
 * Loads the numbers one screen needs for one set of filters.
 *
 * On the first load each part appears as soon as it arrives. When the filters
 * change, the previous numbers stay (busy is true) until every part of the new
 * set has arrived or failed, so nothing on screen mixes two sets of filters.
 */
import { onStatus, status } from '../core/sync.js';
import { freshness, html } from '../core/ui.js';
import { redraw } from './dom.js';
import { describeFilters } from './filters.js';

/** sources: { name: (filters, options) => Promise<{data, at, stale}> } */
export function createDataSet(sources, { signal, onChange }) {
    let shown = null;
    let next = null;
    let names = [];

    const settled = (set) => names.every((name) => set.results[name] || set.errors[name]);

    function changed(set) {
        if (signal.aborted || (set !== next && set !== shown)) return;
        if (set === next && settled(set)) shown = next;
        onChange();
    }

    function start(set, name) {
        if (set.started.has(name)) return;
        set.started.add(name);
        delete set.errors[name];
        const accept = (result) => { set.results[name] = result; changed(set); };
        sources[name](set.filters, { signal, onUpdate: accept })
            .then(accept, (error) => { set.errors[name] = error; changed(set); });
    }

    function retry() {
        for (const name of Object.keys(next?.errors ?? {})) {
            next.started.delete(name);
            start(next, name);
        }
        onChange();
    }
    window.addEventListener('online', retry, { signal });

    return {
        /** wanted: names of the sources this screen needs now. Pass the same filters object to add to the current set. */
        show(filters, wanted) {
            names = wanted;
            if (next?.filters !== filters) next = { filters, results: {}, errors: {}, started: new Set() };
            shown ??= next;
            names.forEach((name) => start(next, name));
            if (settled(next)) shown = next;
            onChange();
        },
        retry,
        data: (name) => shown?.results[name]?.data,
        error: (name) => shown?.errors[name],
        get filters() { return shown.filters; },
        get wantedFilters() { return next.filters; },
        get busy() { return shown !== next; },
        /** Age of the oldest part on screen. */
        get age() {
            const results = names.map((name) => shown?.results[name]).filter(Boolean);
            return results.length ? { at: Math.min(...results.map((r) => r.at)), stale: results.some((r) => r.stale) } : null;
        }
    };
}

/** Says what is loading, and how old the numbers are otherwise. */
export function drawStatus(element, set) {
    const age = set.age;
    redraw(element, set.busy
        ? html`<span role="status">Loading ${describeFilters(set.wantedFilters)}. This can take 15 seconds. Until then you see ${describeFilters(set.filters)}.</span>`
        // Only ranked matches have an average rank, so choosing one leaves the others out.
        : age ? html`${freshness(age.at, age.stale && status().state === 'syncing')}${set.filters.rank ? html` <span class="meta">Ranked matches only.</span>` : ''}` : '');
}

/** Keeps the age line right when a background refresh ends, also when it fails. Returns an unsubscribe function. */
export function followStatus(element, set) {
    return onStatus(() => { if (set.age && !set.busy) drawStatus(element, set); });
}

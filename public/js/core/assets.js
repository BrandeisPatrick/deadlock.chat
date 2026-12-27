/**
 * Hero, item and rank metadata. Loaded from the trimmed snapshot in /data
 * (built by scripts/gather-data.mjs: 13 KB compressed instead of 560 KB from the API).
 * Heroes or items released after the snapshot are fetched one by one.
 */
import { getJson } from './http.js';
import { API } from './deadlock.js';
import { store } from './store.js';
import { slimHero, slimItem } from '../lib/slim.js';

const heroes = new Map();
const items = new Map();
/** Unknown or unavailable ids are asked for once per visit. */
const notItems = new Set();
let ranks = [];
let ready;

async function snapshot(name) {
    const response = await fetch(`./data/${name}.json`);
    if (!response.ok) throw new Error(`Could not load ${name} data`);
    return response.json();
}

/** Resolves once hero(), item() and rank() can be used. Safe to call repeatedly. */
export function loadAssets() {
    ready ??= (async () => {
        const [heroRows, itemRows, rankRows, extra] = await Promise.all([
            snapshot('heroes'), snapshot('items'), snapshot('ranks'), store.get('assets:extra')
        ]);
        heroRows.forEach((row) => heroes.set(row.id, row));
        itemRows.forEach((row) => items.set(row.id, row));
        ranks = rankRows;
        extra?.data.heroes.forEach((row) => heroes.has(row.id) || heroes.set(row.id, row));
        extra?.data.items.forEach((row) => items.has(row.id) || items.set(row.id, row));
    })().catch((error) => { ready = undefined; throw error; });
    return ready;
}

let tiers;
/** How matches spread per hero and rank, for lib/tiers.js. Null when it does not load: the numbers then stand alone. */
export function loadTiers() {
    tiers ??= snapshot('tiers').catch(() => { tiers = undefined; return null; });
    return tiers;
}

/** Fetches heroes the snapshot does not know yet. */
export async function ensureHeroes(ids) {
    const missing = [...new Set(ids)].filter((id) => id && !heroes.has(id));
    if (!missing.length) return;
    await Promise.all(missing.map(async (id) => {
        try { heroes.set(id, slimHero(await getJson(`${API}/assets/heroes/${id}`, { attempts: 2 }))); } catch { /* a placeholder is shown */ }
    }));
    const saved = (await store.get('assets:extra'))?.data ?? { heroes: [], items: [] };
    saved.heroes = [...saved.heroes.filter((h) => !missing.includes(h.id)), ...missing.map((id) => heroes.get(id)).filter(Boolean)];
    await store.set('assets:extra', saved);
}

/** Alternate forms can have signature abilities outside a hero's four standard slots. */
export async function ensureItems(ids) {
    const missing = [...new Set(ids)].filter((id) => id && !items.has(id) && !notItems.has(id)).slice(0, 12);
    if (!missing.length) return;
    await Promise.all(missing.map(async (id) => {
        try {
            const row = await getJson(`${API}/assets/items/${id}`, { attempts: 1 });
            if (row.id === id && row.type === 'upgrade') items.set(id, slimItem(row));
            else if (row.id === id && row.type === 'ability' && row.ability_type === 'signature' && row.name) {
                items.set(id, { id, name: row.name, type: 'ability', shopable: false });
            } else notItems.add(id);
        } catch { notItems.add(id); }
    }));
    const learned = missing.map((id) => items.get(id)).filter(Boolean);
    if (learned.length) {
        const saved = (await store.get('assets:extra'))?.data ?? { heroes: [], items: [] };
        saved.items = [...saved.items.filter((i) => !missing.includes(i.id)), ...learned];
        await store.set('assets:extra', saved);
    }
}

export function hero(id) {
    return heroes.get(Number(id)) ?? { id: Number(id), name: `Hero ${id}`, icon: '', card: '', color: '#777777', role: '', unknown: true };
}

/** Playable heroes, sorted by name. */
export function heroList() {
    return [...heroes.values()].filter((h) => h.playable).sort((a, b) => a.name.localeCompare(b.name));
}

export function item(id) {
    return items.get(Number(id));
}

/** badge = tier * 10 + subrank. Returns { tier, subrank, name, short, color, image } or null when unranked. */
export function rank(badge) {
    if (!badge) return null;
    const tier = Math.floor(badge / 10);
    const row = ranks.find((r) => r.tier === tier);
    if (!row || tier === 0) return null;
    const subrank = badge % 10;
    return { tier, subrank, name: subrank ? `${row.name} ${subrank}` : row.name, short: row.name, color: row.color, image: row.image };
}

export function rankTiers() {
    return ranks.filter((r) => r.tier > 0);
}

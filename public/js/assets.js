// Game metadata (heroes, items, ranks) from https://api.deadlock-api.com/v1/assets.
//
// The old assets.deadlock-api.com host no longer resolves, and hard-coded hero image names
// went stale (Abrams is "bull", not "atlas"). Everything here comes from the live API instead.
//
// Responses are slimmed down and kept in localStorage: a cached copy younger than a day is
// used straight away, and an older one is still used if the API is unreachable.

import { apiGet } from './api.js';
import { store } from './util.js';

const DAY = 24 * 60 * 60 * 1000;
const CACHE_VERSION = 1;

async function cachedAsset(name, fetcher) {
    const key = `dlc:asset:${name}:v${CACHE_VERSION}`;
    const saved = store.get(key);
    if (saved && Date.now() - saved.at < DAY && saved.data) return saved.data;
    try {
        const data = await fetcher();
        store.set(key, { at: Date.now(), data });
        return data;
    } catch (error) {
        if (saved?.data) return saved.data; // stale beats broken
        throw error;
    }
}

// ---------------------------------------------------------------- heroes

let heroMap = new Map();
let heroesPromise = null;

function slimHero(h) {
    const im = h.images || {};
    return {
        id: h.id,
        name: h.name,
        color: h.colors?.style_hex || h.colors?.ui_hex || null,
        icon: im.icon_image_small_webp || im.icon_image_small || im.minimap_image_webp || null,
        card: im.icon_hero_card_webp || im.icon_hero_card || null,
        playable: Boolean(h.player_selectable) && !h.disabled,
    };
}

/** Load hero metadata once; resolves to a Map of id -> hero. Never rejects. */
export function loadHeroes() {
    if (!heroesPromise) {
        heroesPromise = cachedAsset('heroes', async () => {
            const heroes = await apiGet('/assets/heroes', { ttl: DAY, timeout: 20_000 });
            return heroes.filter((h) => h && h.id != null && h.name).map(slimHero);
        })
            .then((list) => {
                heroMap = new Map(list.map((h) => [h.id, h]));
                return heroMap;
            })
            .catch((error) => {
                console.warn('Hero metadata unavailable, showing ids instead:', error);
                heroesPromise = null; // allow a later retry
                return heroMap;
            });
    }
    return heroesPromise;
}

/** Synchronous lookup (call after loadHeroes()). Always returns an object. */
export function hero(id) {
    return heroMap.get(Number(id)) || { id, name: `Hero ${id}`, color: null, icon: null, card: null, playable: false };
}

// ---------------------------------------------------------------- items

let itemsPromise = null;

function slimItem(it) {
    return {
        id: it.id,
        name: it.name,
        slot: it.item_slot_type || 'unknown',
        tier: Number(it.item_tier) || 0,
        cost: Number(it.cost) || 0,
        icon: it.image_webp || it.image || null,
        card: it.shop_image_webp || it.shop_image || null,
        active: Boolean(it.is_active_item),
    };
}

/** Shop items (upgrades). Resolves to a Map of id -> item. Rejects if nothing is available. */
export function loadItems() {
    if (!itemsPromise) {
        itemsPromise = cachedAsset('items', async () => {
            const items = await apiGet('/assets/items/by-type/upgrade', { ttl: DAY, timeout: 25_000 });
            return items.filter((it) => it && it.shopable && !it.disabled && it.name).map(slimItem);
        })
            .then((list) => new Map(list.map((it) => [it.id, it])))
            .catch((error) => {
                itemsPromise = null;
                throw error;
            });
    }
    return itemsPromise;
}

// ---------------------------------------------------------------- ranks

let ranksPromise = null;
let rankList = [];

/** Rank tiers. Resolves to an array (possibly empty). Never rejects. */
export function loadRanks() {
    if (!ranksPromise) {
        ranksPromise = cachedAsset('ranks', async () => {
            const ranks = await apiGet('/assets/ranks', { ttl: DAY });
            return ranks.map((r) => ({
                tier: r.tier,
                name: r.name,
                color: r.color || null,
                images: Object.fromEntries(
                    [1, 2, 3, 4, 5, 6].map((s) => [s, r.images?.[`small_subrank${s}_webp`] || r.images?.[`small_subrank${s}`] || r.images?.small_webp || r.images?.small || null])
                ),
            }));
        })
            .then((list) => (rankList = list))
            .catch(() => {
                ranksPromise = null;
                return rankList;
            });
    }
    return ranksPromise;
}

/**
 * Describe a rank badge (tier * 10 + subrank, e.g. 33 = Acolyte 3).
 * Returns null for unranked (0 / missing).
 */
export function rankInfo(badge) {
    const b = Number(badge);
    if (!Number.isFinite(b) || b <= 0) return null;
    const tier = Math.floor(b / 10);
    const sub = b % 10;
    const r = rankList.find((x) => x.tier === tier);
    return {
        badge: b,
        tier,
        sub,
        name: r ? `${r.name}${sub ? ` ${sub}` : ''}` : `Tier ${tier}${sub ? `.${sub}` : ''}`,
        color: r?.color || null,
        image: r?.images?.[sub] || null,
        // Linear "steps" so differences between badges can be compared (6 subranks per tier).
        steps: tier * 6 + Math.max(sub, 1) - 1,
    };
}

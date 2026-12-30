#!/usr/bin/env node
/**
 * Gathers hero, ability, item and rank metadata from the Deadlock API and writes trimmed
 * snapshots to public/data. Runs on every build, so each deploy ships current data.
 * If the API is down, the committed snapshot is kept and the build goes on.
 *
 *   npm run gather
 */
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getJson } from '../public/js/core/http.js';
import { heroKinds } from '../public/js/lib/kinds.js';
import { abilityText, itemText, slimHero, slimItem, slimRank } from '../public/js/lib/slim.js';

const API = 'https://api.deadlock-api.com/v1/assets', AVERAGES = 'https://api.deadlock-api.com/v1/analytics/player-stats/metrics?bucket=hero';
const OUT = fileURLToPath(new URL(process.argv.includes('--pages') ? '../_site/data/' : '../public/data/', import.meta.url));

// A partial answer must never replace a good snapshot.
const MINIMUM = { heroes: 30, abilities: 100, items: 100, ranks: 10 };

async function gather() {
    const [heroes, items, abilities, ranks, averages] = await Promise.all([
        getJson(`${API}/heroes`), getJson(`${API}/items/by-type/upgrade`), getJson(`${API}/items/by-type/ability`), getJson(`${API}/ranks`), getJson(AVERAGES)
    ]);
    const byClass = new Map(abilities.map((a) => [a.class_name, a]));
    const slimHeroes = heroes.map((h) => slimHero(h, byClass)).sort((a, b) => a.id - b.id);
    if (averages.length < MINIMUM.heroes) throw new Error(`averages of only ${averages.length} heroes returned`);
    // What kind of hero each one is, for when the averages do not load. What is easy or hard is in complexity.
    const kinds = heroKinds(slimHeroes, averages);
    for (const h of slimHeroes) h.kinds = (kinds.get(h.id) ?? []).filter((kind) => !['easy', 'hard'].includes(kind));
    const used = new Set(slimHeroes.filter((h) => h.playable).flatMap((h) => h.abilities.map((a) => a.id)));
    // Alternate forms (e.g. Silver) can upgrade skills outside their four default slots.
    // Both the browser and the Worker resolve those records via the item lookup.
    const alternate = abilities.filter((a) => a.ability_type === 'signature' && !used.has(a.id) &&
        a.name && a.name !== a.class_name && !a.name.includes('_'))
        .map(({ id, name }) => ({ id, name, type: 'ability', shopable: false }));
    const data = {
        heroes: slimHeroes,
        // What abilities and items do. Only the coach's Worker reads it, so it stays out of the other two.
        abilities: abilities.filter((a) => used.has(a.id)).map((a) => ({ id: a.id, text: abilityText(a) }))
            .concat(items.filter((i) => i.shopable && i.item_slot_type).map((i) => ({ id: i.id, text: itemText(i) }))).sort((a, b) => a.id - b.id),
        items: items.filter((i) => i.name && i.item_slot_type).map(slimItem).concat(alternate).sort((a, b) => a.id - b.id),
        ranks: ranks.map(slimRank).sort((a, b) => a.tier - b.tier)
    };
    for (const [name, rows] of Object.entries(data)) {
        if (rows.length < MINIMUM[name]) throw new Error(`only ${rows.length} ${name} returned`);
    }
    await mkdir(OUT, { recursive: true });
    for (const [name, rows] of Object.entries(data)) {
        const body = `[\n${rows.map((row) => JSON.stringify(row)).join(',\n')}\n]\n`;
        await writeFile(`${OUT}${name}.json`, body);
        console.log(`${name}: ${rows.length} records, ${(body.length / 1024).toFixed(0)} KB`);
    }
}

try {
    await gather();
} catch (error) {
    console.warn(`Kept the existing snapshot: ${error.message}`);
}

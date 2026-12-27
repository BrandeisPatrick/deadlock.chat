/**
 * Writes public/data/tiers.json: how single matches spread on every hero, per rank band, over the last 30 days.
 * lib/tiers.js turns a number into S, A, B, C or D with it. A snapshot, because asking for all heroes at once times out.
 *   node scripts/gather-tiers.mjs
 */
import { readFile, writeFile } from 'node:fs/promises';
import { BANDS, CUTS, METRICS } from '../public/js/lib/tiers.js';

const API = 'https://api.deadlock-api.com/v1/analytics/player-stats/metrics';
const AT_ONCE = 4;
const DAY_S = 86400;
const until = Math.floor(Date.now() / 1000 / DAY_S) * DAY_S;
const from = until - 30 * DAY_S;

const heroes = JSON.parse(await readFile(new URL('../public/data/heroes.json', import.meta.url), 'utf8')).filter((h) => h.playable);
const jobs = heroes.flatMap((h) => BANDS.map((band) => ({ heroId: h.id, band })));
const out = {};
const failed = [];

async function read({ heroId, band }, attempt = 1) {
    const query = new URLSearchParams({ hero_ids: heroId, min_unix_timestamp: from, max_unix_timestamp: until });
    if (band.min) { query.set('min_average_badge', band.min); query.set('max_average_badge', band.max); }
    const response = await fetch(`${API}?${query}`, { signal: AbortSignal.timeout(40_000) }).catch(() => null);
    if (response?.ok) {
        const data = await response.json();
        const rows = Object.fromEntries(Object.entries(METRICS).map(([key, { field }]) => [key, CUTS.map((cut) => data[field]?.[`percentile${cut}`])]));
        if (Object.values(rows).every((row) => row.every(Number.isFinite))) {
            (out[heroId] ??= {})[band.id] = Object.fromEntries(Object.entries(rows).map(([key, row]) => [key, row.map((v) => Number(v.toPrecision(4)))]));
            return;
        }
    }
    if (attempt < 4) {
        await new Promise((resolve) => { setTimeout(resolve, 1500 * attempt); });
        await read({ heroId, band }, attempt + 1);
        return;
    }
    failed.push(`${heroId}/${band.id}: ${response?.status ?? 'no answer'}`);
}

await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (jobs.length) await read(jobs.shift()); }));
if (failed.length) console.warn(`Missing (${failed.length}): ${failed.join(', ')}`);
if (!Object.keys(out).length) throw new Error('No data; the old file is kept');
await writeFile(new URL('../public/data/tiers.json', import.meta.url), JSON.stringify({ from, until, cuts: CUTS, heroes: out }));
console.log(`${Object.keys(out).length} heroes, ${BANDS.length} rank bands`);

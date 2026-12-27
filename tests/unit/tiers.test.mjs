import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BANDS, bandOf, judge, METRICS, middle, rankTiers, standing, tierAt, typical } from '../../public/js/lib/tiers.js';
import { gradesOf, matchBadge } from '../../public/js/match/grades.js';

const table = JSON.parse(readFileSync(new URL('../../public/data/tiers.json', import.meta.url)));
const spread = [10, 20, 30, 40, 50];

test('letters follow the published cuts', () => {
    assert.deepEqual([100, 90, 89.9, 75, 74.9, 50, 49.9, 25, 24.9, 0].map(tierAt), ['S', 'S', 'A', 'A', 'B', 'B', 'C', 'C', 'D', 'D']);
    assert.equal(tierAt(NaN), null);
});

test('a standing lies between the percentiles, and few deaths are good', () => {
    assert.equal(standing(30, spread, {}), 50);
    assert.equal(standing(35, spread, {}), 62.5);
    assert.ok(standing(50, spread, {}) >= 90);
    assert.ok(standing(5, spread, {}) < 25);
    assert.ok(standing(5, spread, { low: true }) >= 90);
    assert.ok(standing(60, spread, { low: true }) < 25);
    assert.equal(standing(undefined, spread, {}), null);
    assert.equal(standing(5, undefined, {}), null);
});

test('ranks fall into bands, and unknown ranks into all ranks', () => {
    assert.deepEqual([11, 26, 33, 56, 71, 91, 116].map((badge) => bandOf(badge).id), ['1-2', '1-2', '3-4', '5-6', '7-8', '9-11', '9-11']);
    for (const badge of [null, undefined, 0]) assert.equal(bandOf(badge).id, 'all');
});

test('the snapshot has rising numbers for every hero, band and metric', () => {
    const heroes = JSON.parse(readFileSync(new URL('../../public/data/heroes.json', import.meta.url))).filter((h) => h.playable);
    for (const { id, name } of heroes) for (const band of BANDS) for (const metric of Object.keys(METRICS)) {
        const values = table.heroes[id]?.[band.id]?.[metric];
        assert.equal(values?.length, 5, `${name} ${band.id} ${metric}`);
        assert.ok(values.every((v, i) => Number.isFinite(v) && (i === 0 || v >= values[i - 1])), `${name} ${band.id} ${metric}`);
    }
});

test('no letter without a comparison', () => {
    assert.equal(judge(null, 1, 'souls', 900, 33), null);
    assert.equal(judge(table, 99999, 'souls', 900, 33), null);
    assert.equal(judge(table, 1, 'souls', NaN, 33), null);
    const median = table.heroes[1]['3-4'].souls[2];
    assert.deepEqual(judge(table, 1, 'souls', median, 33), { tier: 'B', standing: 50, band: bandOf(33) });
});

test('a typical match is the middle one and needs five', () => {
    const places = (values) => values.map((v) => ({ standing: v, weight: 1 }));
    assert.equal(middle(places([10, 90, 20])), 20);
    assert.equal(middle(places([10, 20, 30, 40])), 25);
    assert.equal(typical(places([95, 95, 95, 95])), null);
    assert.equal(typical([...places([95, 95, 95, 95]), null]), null);
    assert.deepEqual(typical(places([95, 95, 95, 5, 5])), { tier: 'S', standing: 95 });
    assert.deepEqual(typical([{ standing: 80, weight: 9 }, { standing: 5, weight: 2 }]), { tier: 'A', standing: 80 });
});

test('a ranking gives the best tenth an S', () => {
    const rows = Array.from({ length: 40 }, (_, i) => i);
    const letters = [...rankTiers(rows).values()].map((g) => g.tier).join('');
    assert.equal(letters, 'SSSS' + 'A'.repeat(6) + 'B'.repeat(10) + 'C'.repeat(10) + 'D'.repeat(10));
    assert.equal(rankTiers([]).size, 0);
});

test('a match is graded per minute, never in Street Brawl or without numbers', () => {
    const player = { heroId: 1, kills: 5, deaths: 0, assists: 5, souls: 30000, heroDamage: 30000, objectiveDamage: undefined };
    const dossier = (gameMode) => ({ match: { durationS: 1800, gameMode }, before: { rank: null } });
    const grades = gradesOf(player, { dossier: dossier('Standard'), tiers: table });
    assert.equal(grades.souls.standing, judge(table, 1, 'souls', 1000, null).standing);
    assert.equal(grades.damage.standing, judge(table, 1, 'damage', 1000, null).standing);
    assert.equal(grades.kda.standing, judge(table, 1, 'kda', 10, null).standing);
    assert.equal(grades.objective, null);
    assert.equal(matchBadge(dossier('Standard')), null);
    assert.deepEqual(gradesOf(player, { dossier: dossier('Standard'), tiers: null }), {});
    assert.deepEqual(gradesOf(player, { dossier: dossier('Street Brawl'), tiers: table }), {});
});

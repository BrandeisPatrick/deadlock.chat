import test from 'node:test';
import assert from 'node:assert/strict';
import { isClear, isEven, itemLifts, partsInPoints, standouts, suggestionReasons, threats, typicalSample } from '../../public/js/matchups/insight.js';
import { averageHero, dailyResults, heroNumbers, matchCount, trendOf } from '../../public/js/stats/hero-numbers.js';
import { itemNumbers, typicalOrder } from '../../public/js/stats/item-numbers.js';
import { counterRows, createDraftModel, heroRates } from '../../public/js/lib/stats.js';

const near = (actual, expected, by = 1e-9) => assert.ok(Math.abs(actual - expected) <= by, `${actual} is not ${expected}`);
const DAY = 86400;

test('matchup edges are only called clear when chance cannot explain them', () => {
    const rows = [
        { heroId: 1, edge: 0.02, edgeMargin: 0.01 },
        { heroId: 2, edge: 0.004, edgeMargin: 0.01 },
        { heroId: 3, edge: 0.001, edgeMargin: 0.003 },
        { heroId: 4, edge: -0.03, edgeMargin: 0.01 }
    ];
    assert.deepEqual(rows.map(isClear), [true, false, false, true]);
    assert.deepEqual(rows.map(isEven), [false, false, true, false]);
    assert.deepEqual(standouts(rows, 1).map((r) => r.heroId), [1]);
    assert.deepEqual(standouts(rows, -1).map((r) => r.heroId), [4]);
});

test('few matches never look like a clear matchup, many do', () => {
    const rates = heroRates([{ hero_id: 1, wins: 50, matches: 100 }, { hero_id: 2, wins: 50, matches: 100 }]);
    const edge = (matches) => counterRows([{ hero_id: 1, enemy_hero_id: 2, wins: matches * 0.54, matches_played: matches }], rates, 1)[0];
    assert.equal(isClear(edge(200)), false);
    assert.equal(isClear(edge(40000)), true);
    assert.ok(edge(40000).edge < 0.04, 'pulled towards zero');
});

test('items count as good against an enemy only after its general effect is removed', () => {
    const usual = Array.from({ length: 30 }, (_, i) => ({ item_id: i + 1, wins: 25000, matches: 50000, avg_buy_time_s: 300 + i * 60 }));
    // This enemy costs every item 5 points; item 7 loses nothing.
    const versus = usual.map((r) => ({ ...r, matches: 20000, wins: r.item_id === 7 ? 10000 : 9000 }));
    assert.deepEqual(itemLifts(usual, versus, () => true).map((r) => r.itemId), [7]);
    assert.deepEqual(itemLifts(usual, versus.map((r) => ({ ...r, wins: 9000 })), () => true), []);
    assert.equal(itemLifts(usual, versus.slice(0, 5), () => true), null, 'too few items to judge');
    assert.equal(itemLifts(null, null, () => true), null);
});

test('draft parts add up, and reasons and threats name the right heroes', () => {
    const heroStats = [1, 2, 3].map((hero_id) => ({ hero_id, wins: hero_id === 3 ? 550000 : 500000, matches: 1000000 }));
    const counters = [{ hero_id: 1, enemy_hero_id: 2, wins: 60000, matches_played: 100000 }, { hero_id: 2, enemy_hero_id: 1, wins: 40000, matches_played: 100000 }];
    const model = createDraftModel({ heroStats, counters, synergy: [] });
    const result = model.predict([1], [2]);
    const parts = partsInPoints(result);
    near(parts.heroes + parts.counters + parts.synergy, result.chance - 0.5);
    assert.ok(result.chance > 0.5);
    assert.deepEqual(threats(model, [2], [1, 3]).map((t) => [t.heroId, t.victims]), [[1, [2]]]);
    const reasons = suggestionReasons(model, { heroId: 1, counters: 0.08, synergy: 0 }, [], [2]);
    assert.deepEqual(reasons, [{ kind: 'against', heroes: [2], size: 0.08 }]);
    assert.equal(typicalSample([{ matches_played: 5 }, { matches_played: 1 }, { matches_played: 9 }]), 5);
    assert.equal(typicalSample(undefined), 0);
});

const heroRow = (hero_id, matches, wins) => ({
    hero_id, matches, wins, total_kills: matches * 6, total_deaths: matches * 5, total_assists: matches * 9, total_net_worth: matches * 40000,
    total_last_hits: matches * 100, total_player_damage: matches * 20000, total_boss_damage: matches * 5000
});

test('hero numbers: pick rate, K/D/A and samples too small to rank', () => {
    const rows = [heroRow(1, 9000, 4500), heroRow(2, 3000, 1650), heroRow(3, 0, 0)];
    assert.equal(matchCount(rows), 1000);
    const [first, second, ...rest] = heroNumbers(rows, (id) => ({ name: `Hero ${id}`, type: '' }));
    assert.equal(rest.length, 0, 'heroes without matches are left out');
    assert.equal(first.rate, 0.5);
    assert.equal(first.pick, 9);
    assert.equal(second.kda, 3);
    assert.equal(heroNumbers([heroRow(4, 10, 9)], () => ({}))[0].few, true);
    assert.equal(averageHero(rows).kills, 6);
    assert.equal(heroNumbers([{ ...heroRow(5, 10, 5), total_deaths: 0 }], () => ({}))[0].kda, null, 'no division by zero');
});

test('hero trend: today is left out, gaps are filled, small changes are not certain', () => {
    const today = 100 * DAY;
    const rows = Array.from({ length: 15 }, (_, i) => ({ hero_id: 1, bucket: today - (14 - i) * DAY, matches: 10000, wins: i < 7 ? 5000 : 5500 })).filter((_, i) => i !== 3);
    const days = dailyResults(rows, today).get(1);
    assert.equal(days.length, 14);
    assert.equal(days[3].matches, 0);
    const trend = trendOf(days);
    near(trend.change, 0.05);
    assert.equal(trend.certain, true);
    assert.equal(trendOf(days.map((d) => ({ ...d, matches: d.matches / 100, wins: d.wins / 100 }))).certain, false);
    assert.equal(trendOf(days.slice(0, 5)).change, null);
    assert.equal(dailyResults([], today).size, 0);
});

test('item numbers compare with the tier and order common items by time', () => {
    const info = (id) => ({ 1: { name: 'A', tier: 1 }, 2: { name: 'B', tier: 1 }, 3: { name: 'C', tier: 5 } })[id];
    const row = (item_id, wins, matches, at) => ({ item_id, wins, matches, avg_buy_time_s: at, avg_buy_time_relative: 20, sold: 0, avg_sell_time_s: 0 });
    const entries = itemNumbers([row(1, 6000, 10000, 700), row(2, 4000, 10000, 200), row(3, 9, 10, 5), row(9, 1, 1, 1)], info, 20000);
    assert.deepEqual(entries.map((e) => e.name), ['A', 'B'], 'tier 5 and unknown items are left out');
    assert.deepEqual(entries.map((e) => Number(e.edge.toFixed(3))), [0.1, -0.1]);
    assert.equal(entries[0].share, 0.5);
    assert.deepEqual(typicalOrder(entries).map((p) => p.items.map((e) => e.name)), [['B'], ['A'], []]);
});

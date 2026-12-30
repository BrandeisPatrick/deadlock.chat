import assert from 'node:assert/strict';
import test from 'node:test';
import { heroAverages, styleNumbers, styleOf } from '../../public/js/lib/style.js';

const HAZE = 13, SEVEN = 2;
const rows = [HAZE, SEVEN].map((bucket) => ({ bucket, net_worth_per_min: { avg: 1200 }, kills: { avg: 7 }, deaths: { avg: 7 }, assists: { avg: 10 } }));
const usual = heroAverages(rows);
const nameOf = (id) => ({ [HAZE]: 'Haze', [SEVEN]: 'Seven' })[id];
const history = (n, more, change = () => ({})) => Array.from({ length: n }, (_, i) => ({ matchId: i, heroId: [HAZE, SEVEN][i % 2], win: i % 2 === 0, notScored: false, kills: 7, deaths: 7, assists: 10, souls: 36_000, durationS: 1800, startMs: 1e12 - i, gameMode: 1, matchMode: 4, ...more, ...change(i) }));

test('averages without a number are left out', () => {
    assert.deepEqual([...usual.keys()], [HAZE, SEVEN]);
    assert.deepEqual(usual.get(HAZE), { souls: 1200, kills: 7, deaths: 7, assists: 10 });
    for (const bad of [null, undefined, { rows: 5 }, [null, 5, {}], [{ ...rows[0], deaths: { avg: 0 } }]]) assert.equal(heroAverages(bad).size, 0);
});

test('style tags come from clear thresholds', () => {
    const tags = (...args) => styleOf(history(...args), HAZE, usual, nameOf).tags;
    assert.deepEqual(tags(20), []);
    assert.deepEqual(tags(20, { souls: 39_600 }), ['Farms heavily']);
    assert.deepEqual(tags(20, { souls: 39_500 }), []);
    assert.deepEqual(tags(20, { kills: 11 }), ['Fights a lot']);
    assert.deepEqual(tags(20, { deaths: 9 }), ['Dies often']);
    assert.deepEqual(tags(20, { deaths: 4 }), ['Hard to kill']);
    assert.deepEqual(tags(20, { heroId: SEVEN }), ['Mostly plays Seven', 'New to this hero']);
    assert.deepEqual(tags(20, { heroId: 999 }), ['New to this hero'], 'a hero without a name gets no tag');
    assert.deepEqual(tags(20, {}, (i) => (i < 3 ? { win: false } : {})), ['On a losing streak']);
    assert.deepEqual(tags(20, { souls: 45_000, kills: 14, deaths: 12, heroId: HAZE }), ['Farms heavily', 'Fights a lot', 'Dies often']);
    // Too few matches for a habit, and other modes do not count.
    assert.deepEqual(tags(9, { souls: 60_000 }), []);
    assert.equal(styleOf(history(20, { gameMode: 4 }), HAZE, usual, nameOf), null);
    // Without averages there is nothing to compare with.
    const bare = styleOf(history(20, { souls: 60_000 }), HAZE, new Map(), nameOf);
    assert.deepEqual([bare.tags, bare.all.usual], [[], null]);
});

test('the numbers on a player card, and null for what is not known', () => {
    const of = (matches, averages = usual) => styleNumbers(styleOf(matches, HAZE, averages, nameOf));
    const card = { tags: [], matches: 20, winRate: 0.5, kda: '7.0/7.0/10.0', soulsPerMin: 1200, usualSouls: 1200, fights: 17, usualFights: 17, deaths: 7, usualDeaths: 7 };
    assert.deepEqual(of(history(30)), card);
    const uneven = of(history(20, { souls: 36_010 }, (i) => ({ kills: i ? 7 : 8, deaths: i < 3 ? 8 : 7 })));
    assert.deepEqual([uneven.soulsPerMin, uneven.fights, uneven.deaths, uneven.kda], [1200, 17.1, 7.2, '7.0/7.2/10.0']);
    assert.deepEqual(of(history(20), new Map()), { ...card, usualSouls: null, usualFights: null, usualDeaths: null });
    assert.equal(of(history(20, { notScored: true })).winRate, null);
    assert.deepEqual(styleNumbers(null), { tags: [], matches: 0, winRate: null, kda: null, soulsPerMin: null, usualSouls: null, fights: null, usualFights: null, deaths: null, usualDeaths: null });
});

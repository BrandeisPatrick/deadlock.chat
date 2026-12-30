import assert from 'node:assert/strict';
import test from 'node:test';
import { heroAverages, strongest, styleNumbers, styleOf, TRAITS, traitSpan, traitsOf, traitTier, weakest } from '../../public/js/lib/style.js';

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
    const card = { tags: [], traits: [], matches: 20, winRate: 0.5, kda: '7.0/7.0/10.0', soulsPerMin: 1200, usualSouls: 1200, fights: 17, usualFights: 17, deaths: 7, usualDeaths: 7 };
    assert.deepEqual(of(history(30)), card);
    const uneven = of(history(20, { souls: 36_010 }, (i) => ({ kills: i ? 7 : 8, deaths: i < 3 ? 8 : 7 })));
    assert.deepEqual([uneven.soulsPerMin, uneven.fights, uneven.deaths, uneven.kda], [1200, 17.1, 7.2, '7.0/7.2/10.0']);
    assert.deepEqual(of(history(20), new Map()), { ...card, usualSouls: null, usualFights: null, usualDeaths: null });
    assert.equal(of(history(20, { notScored: true })).winRate, null);
    assert.deepEqual(styleNumbers(null), { tags: [], traits: [], matches: 0, winRate: null, kda: null, soulsPerMin: null, usualSouls: null, fights: null, usualFights: null, deaths: null, usualDeaths: null });
});

/** Rows of the metrics of one or more heroes. */
const metrics = (byHero) => Object.entries(byHero).map(([bucket, values]) => ({ bucket: Number(bucket), ...Object.fromEntries(Object.entries(values).map(([field, avg]) => [field, { avg }])) }));
const NORMAL = { accuracy: 0.5, player_damage_per_min: 800, net_worth_per_min: 1000, boss_damage_per_min: 200, deaths: 6, denies: 4 };

test('traits compare a player with everybody on the heroes they played', () => {
    const all = metrics({ [HAZE]: NORMAL, [SEVEN]: { ...NORMAL, boss_damage_per_min: 400 } });
    const of = (own, matches = history(60)) => Object.fromEntries(traitsOf(matches, metrics(own), all).map((t) => [t.key, t]));
    const usualGame = of({ [HAZE]: NORMAL, [SEVEN]: { ...NORMAL, boss_damage_per_min: 400 } });
    assert.deepEqual(Object.keys(usualGame), Object.keys(TRAITS));
    // The average of a hero is about the middle of all players.
    for (const { place } of Object.values(usualGame)) assert.ok(place > 40 && place < 65, String(place));
    // Weighted by the matches on each hero: half of them on each.
    assert.equal(usualGame.objectives.value, 300);

    const mixed = of({ [HAZE]: { ...NORMAL, accuracy: 0.4, deaths: 3 }, [SEVEN]: { ...NORMAL, accuracy: 0.4, boss_damage_per_min: 400, deaths: 3 } });
    assert.equal(traitTier(mixed.aim), 'D');
    assert.equal(traitTier(mixed.survival), 'S', 'fewer deaths are better');
    assert.equal(weakest(Object.values(mixed)).key, 'aim');
    assert.equal(strongest(Object.values(mixed)).key, 'survival');
    assert.equal(weakest([{ key: 'aim', place: 60 }]), null);
    assert.equal(strongest([{ key: 'aim', place: 60 }]), null);
    assert.deepEqual([0, 24, 25, 50, 75, 90, 99].map((place) => traitTier({ place })), ['D', 'D', 'C', 'B', 'A', 'S', 'S']);

    // The extremes stay inside, and nobody without deaths breaks it.
    const wild = of({ [HAZE]: { ...NORMAL, accuracy: 0, denies: 400, deaths: 0 }, [SEVEN]: { ...NORMAL, accuracy: 0, denies: 400, deaths: 0 } });
    assert.deepEqual([wild.aim.place, wild.denies.place, wild.survival.place], [0, 99, 99]);
    // Too few matches, no numbers, or a hero without an average: no letter.
    assert.deepEqual(of({ [HAZE]: NORMAL }, history(9)), {});
    for (const nothing of [null, undefined, [], [null]]) { assert.deepEqual(traitsOf(history(60), nothing, all), []); assert.deepEqual(traitsOf(history(60), all, nothing), []); }
});

test('the span of the traits, and no tag for what a letter says', () => {
    assert.equal(traitSpan(history(9)), null);
    assert.deepEqual(traitSpan(history(60)), { from: 0, to: 49 });
    const traits = [{ key: 'aim', place: 10, value: 0.4 }], loud = history(20, { souls: 45_000, kills: 14, deaths: 12, heroId: HAZE });
    const style = styleOf(loud, HAZE, usual, nameOf, traits);
    assert.deepEqual(style.tags, ['Fights a lot', 'Mostly plays Haze']);
    assert.deepEqual(styleNumbers(style).traits, traits);
});

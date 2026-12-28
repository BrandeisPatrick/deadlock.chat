import assert from 'node:assert/strict';
import test from 'node:test';
import { earlier, gradeMatch, judge, numbersOf, rankTiers } from '../../public/js/lib/tiers.js';
import { gradesOf, isGraded } from '../../public/js/match/grades.js';

const twenty = Array.from({ length: 20 }, (_, i) => i + 1);
const game = (n, extra = {}) => ({ matchId: n, heroId: 1, startMs: n * 1000, gameMode: 1, matchMode: 1, kills: n, deaths: 1, assists: 0, souls: n * 1000, durationS: 600, ...extra });

test('letters follow the share of earlier matches beaten', () => {
    const at = (value) => judge(value, twenty).tier;
    assert.deepEqual([99, 18.5, 17.5, 14.5, 13.5, 6.5, 5.5, 2.5, 1.5, 0].map(at), ['S', 'S', 'A', 'A', 'B', 'B', 'C', 'C', 'D', 'D']);
    assert.deepEqual(judge(18.5, twenty), { tier: 'S', beaten: 18, of: 20 });
});

test('a usual game is a B, also when every number is the same', () => {
    assert.equal(judge(10, twenty).tier, 'B');
    assert.equal(judge(0, [0, 0, 0, 0, 0]).tier, 'B');
});

test('no letter below five earlier matches or without a number', () => {
    assert.equal(judge(9, [1, 2, 3, 4]), null);
    assert.equal(judge(9, [1, 2, 3, 4, undefined, NaN]), null);
    assert.equal(judge(NaN, twenty), null);
    assert.equal(judge(9, [1, 2, 3, 4, 5]).tier, 'S');
});

test('only the last 20 Standard matches on the hero before this one count', () => {
    const history = [
        ...Array.from({ length: 30 }, (_, i) => game(i + 1)),
        game(24.1, { heroId: 2 }), game(24.2, { gameMode: 4 }), game(24.3, { matchMode: 2 }), game(24.4, { matchMode: 4 })
    ].sort((a, b) => b.startMs - a.startMs);
    const found = earlier(history, game(25)).map((m) => m.matchId);
    assert.equal(found.length, 20);
    assert.deepEqual(found.slice(0, 3), [24.4, 24, 23]);
    assert.ok(!found.includes(25) && !found.includes(26));
    assert.deepEqual(earlier(history, game(1)), []);
});

test('souls and damage are compared per minute', () => {
    assert.deepEqual(numbersOf({ kills: 4, deaths: 0, assists: 6, souls: 30000, damage: 15000, objective: 0, durationS: 1800 }), { kda: 10, souls: 1000, damage: 500, objective: 0 });
    assert.ok(Number.isNaN(numbersOf(game(1)).damage));
    const past = twenty.map((n) => game(n));
    assert.equal(gradeMatch(game(20, { souls: 25000, durationS: 1800 }), past).souls.beaten, 8);
    assert.equal(gradeMatch(game(20), past).damage, null);
});

test('a match page grades the focus player only, never Street Brawl or private lobbies', () => {
    const dossier = (gameMode, mode) => ({ match: { gameMode, mode, durationS: 600 } });
    const player = { accountId: 7, kills: 30, deaths: 1, assists: 0, souls: 1000, heroDamage: 5000, objectiveDamage: 10 };
    const own = { accountId: 7, past: twenty.map((n) => game(n, { damage: n * 100, objective: n })) };
    const grades = gradesOf(player, { dossier: dossier('Standard', 'Ranked'), own });
    assert.deepEqual(Object.values(grades).map((g) => g.tier), ['S', 'D', 'S', 'B']);
    assert.deepEqual(gradesOf({ ...player, accountId: 8 }, { dossier: dossier('Standard', 'Ranked'), own }), {});
    assert.deepEqual(gradesOf(player, { dossier: dossier('Standard', 'Ranked'), own: null }), {});
    for (const match of [['Street Brawl', 'Unranked'], ['Standard', 'Private'], ['Standard', 'Bots']]) {
        assert.equal(isGraded(dossier(...match)), false);
        assert.deepEqual(gradesOf(player, { dossier: dossier(...match), own }), {});
    }
});

test('a ranking gives the best tenth an S', () => {
    const letters = [...rankTiers(Array.from({ length: 40 }, (_, i) => i)).values()].map((g) => g.tier).join('');
    assert.equal(letters, 'SSSS' + 'A'.repeat(6) + 'B'.repeat(10) + 'C'.repeat(10) + 'D'.repeat(10));
    assert.equal(rankTiers([]).size, 0);
});

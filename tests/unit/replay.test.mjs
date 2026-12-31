import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReplay, placeAt, trailAt } from '../../public/js/lib/replay.js';

const unit = 39.37;
const ABILITY = 1;
const metres = (a, b) => Math.hypot(a.x - b.x * unit, a.y - b.y * unit) / unit;

/** A recorded path, from what the player did each second: [x, y] in metres, null while dead, or { from, to } for a teleport in the second before. */
function record(slot, seconds) {
    const rows = seconds.flatMap((s) => {
        if (!s) return [[0, 0, 0, 0]];
        if (!s.to) return [[...s, 100, 0]];
        return [[...s.from, 100, ABILITY], [...s.to, 100, ABILITY], [...s.to, 100, 0]];
    });
    const column = (i) => rows.map((row) => row[i]);
    return {
        player_slot: slot, x_min: 0, y_min: 0, x_max: 1000 * unit, y_max: 1000 * unit,
        x_pos: column(0), y_pos: column(1), health: column(2), move_type: column(3), combat_type: column(3).map(() => 0)
    };
}
const spot = ([x, y]) => ({ x: x * unit, y: y * unit, z: 0 });
const kill = (at, by, where, from, back = 10) => ({ game_time_s: at, killer_player_slot: by, death_pos: spot(where), killer_pos: from && spot(from), death_duration_s: back });
const match = (duration, paths, ...deaths) => ({
    duration_s: duration, match_paths: { version: 1, interval_s: 1, x_resolution: 1000, y_resolution: 1000, paths },
    players: [1, 2].map((slot) => ({ player_slot: slot, team: slot - 1, death_details: deaths[slot - 1] ?? [] }))
});
const seconds = (n, where) => Array.from({ length: n + 1 }, (_, t) => where(t));
const still = (n) => record(2, seconds(n, () => [500, 500]));

test('a path without teleports already runs on the match clock', () => {
    const replay = buildReplay(match(60, [record(1, seconds(60, (t) => [t * 5, 100])), still(60)]));
    assert.equal(replay.tracks.get(1).length, 61);
    for (const t of [0, 17, 60]) assert(metres(placeAt(replay, 1, t), { x: t * 5, y: 100 }) < 0.01);
});

test('two samples per teleport are taken out where they happened, without any kill or death to help', () => {
    const where = (t) => (t < 20 ? [t * 5, 100] : t < 45 ? [400 + t * 5, 100] : [t * 5, 700]);
    const path = seconds(80, (t) => (t === 20 ? { from: [98, 100], to: where(20) } : t === 45 ? { from: [623, 100], to: where(45) } : where(t)));
    const replay = buildReplay(match(80, [record(1, path), still(80)]));
    for (let t = 0; t <= 80; t++) {
        const [x, y] = where(t);
        assert(metres(placeAt(replay, 1, t), { x, y }) < 0.01, `second ${t}`);
    }
});

test('kills and deaths decide between places where a short teleport would fit equally well', () => {
    // Ten metres with an ability, twice: a dash that adds nothing, then a teleport that adds two samples.
    const where = (t) => [t * 5, t < 60 ? 100 : 110];
    const samples = record(1, seconds(90, (t) => (t === 60 ? { from: [298, 100], to: [298, 110] } : where(t))));
    for (const i of [29, 30]) samples.move_type[i] = ABILITY;
    samples.y_pos[30] = 112;
    const replay = buildReplay(match(90, [samples, still(90)], [], [kill(50, 1, [500, 500], where(50)), kill(80, 1, [500, 500], where(80))]));
    for (const t of [10, 50, 58, 70, 80, 90]) assert(metres(placeAt(replay, 1, t), { x: where(t)[0], y: where(t)[1] }) < 0.01, `second ${t}`);
});

test('a dead player lies where they fell until their path goes on', () => {
    const path = seconds(60, (t) => (t > 20 && t < 28 ? null : [t * 5, 100]));
    // The game planned ten seconds. This path goes on after eight, as it does when a round ends.
    const replay = buildReplay(match(60, [record(1, path), still(60)], [kill(20, 2, [100, 100], [500, 500], 10)]));
    assert.equal(placeAt(replay, 1, 19).down, false);
    for (const t of [20, 24, 27.9]) {
        const place = placeAt(replay, 1, t);
        assert.equal(place.down, true);
        assert(metres(place, { x: 100, y: 100 }) < 0.01);
    }
    assert.equal(placeAt(replay, 1, 28).down, false);
    assert.deepEqual(replay.deaths.map(({ at, slot, by, until }) => ({ at, slot, by, until })), [{ at: 20, slot: 1, by: 2, until: 28 }]);
});

test('a player who leaves is gone, not dead or frozen', () => {
    const path = seconds(40, (t) => (t > 30 ? null : [t * 5, 100]));
    const replay = buildReplay(match(100, [record(1, path), still(100)], [kill(30, 2, [150, 100], [500, 500], 12)]));
    assert.equal(placeAt(replay, 1, 41).down, true);
    for (const t of [42, 60, 100]) assert.equal(placeAt(replay, 1, t), null);
    assert(placeAt(replay, 2, 100));
});

test('between two samples a hero moves evenly, but never glides through a teleport', () => {
    const path = seconds(30, (t) => (t < 10 ? [t * 8, 100] : t === 10 ? { from: [79, 100], to: [900, 900] } : [900, 900]));
    const replay = buildReplay(match(30, [record(1, path), still(30)]));
    assert(metres(placeAt(replay, 1, 5.5), { x: 44, y: 100 }) < 0.01);
    assert(metres(placeAt(replay, 1, 9.9), { x: 72, y: 100 }) < 0.01);
    assert(metres(placeAt(replay, 1, 10), { x: 900, y: 900 }) < 0.01);
    assert.equal(trailAt(replay, 1, 9, 30).length, 10);
    assert.equal(trailAt(replay, 1, 9, 4).length, 5);
    assert.equal(trailAt(replay, 1, 12, 30).length, 3, 'the trail starts where the teleport ended');
});

test('a path that contradicts the events, a missing one and a match without paths show no position', () => {
    const wrong = [kill(10, 2, [900, 900], [500, 500]), kill(30, 2, [900, 100], [500, 500]), kill(50, 2, [900, 500], [500, 500])];
    const replay = buildReplay(match(60, [record(1, seconds(60, (t) => [t * 5, 100])), still(60)], wrong));
    assert.deepEqual([...replay.tracks.keys()], [2]);
    assert.equal(placeAt(replay, 1, 25), null);
    assert.equal(placeAt(replay, 1, 12).down, true, 'the recorded place of a death is known without a path');
    assert.deepEqual([...buildReplay(match(60, [still(60)])).tracks.keys()], [2]);
    for (const info of [null, undefined, {}, match(60, []), { ...match(60, [still(60)]), match_paths: null }, { ...match(60, [still(60)]), duration_s: 0 }]) assert.equal(buildReplay(info), null);
});

test('a death without a killer, a place or a time does not break the others', () => {
    const deaths = [kill(12, 0, [60, 100]), { game_time_s: 40, killer_player_slot: 1, death_pos: null }, { game_time_s: null }, null];
    const replay = buildReplay(match(60, [record(1, seconds(60, (t) => [t * 5, 100])), still(60)], deaths));
    assert.deepEqual(replay.deaths.map(({ at, by, x }) => [at, by, x === null]), [[12, null, false], [40, null, true]]);
});

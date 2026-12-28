import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeTrajectories, decodePath } from '../../public/js/lib/trajectory.js';

// Quantize at exactly one metre per step for simple, independently checkable paths.
const unit = 39.37;
const path = (slot, n, point = () => [0, 0]) => {
    const points = Array.from({ length: n }, (_, i) => point(i));
    return {
        player_slot: slot, x_min: 0, y_min: 0, x_max: 1000 * unit, y_max: 1000 * unit,
        x_pos: points.map((p) => p ? p[0] : 0), y_pos: points.map((p) => p ? p[1] : 0),
        health: points.map((p) => p ? p[2] ?? 100 : 0)
    };
};
const paths = (...rows) => ({ version: 1, interval_s: 1, x_resolution: 1000, y_resolution: 1000, paths: rows });
const death = (at, x = 0, y = 0, by = 0) => ({ game_time_s: at, death_pos: { x: x * unit, y: y * unit }, killer_player_slot: by });
const player = (slot, team, ...deaths) => ({ player_slot: slot, team, death_details: deaths });
const summary = (row, deaths, duration = 100, interval = 1) => analyzeTrajectories({
    players: [player(1, 0, ...deaths)], duration_s: duration, match_paths: { ...paths(row), interval_s: interval }
}).get(1);

test('decodePath uses the slot, both bounds and independent resolutions, preserving dead and bad indices', () => {
    const row = {
        player_slot: 3, x_min: -30, x_max: 10, y_min: 20, y_max: 60,
        x_pos: [0, 0, 3, -1, 5, 2, 2, 2, null, 2, 2], y_pos: [0, 0, 8, 0, 8, 9, 4, 4, 3, 4, 4],
        health: [100, 0, 1, 10, 10, 10, 101, -1, 2, NaN, 20]
    };
    const source = { ...paths(path(2, 1), row), x_resolution: 4, y_resolution: 8, interval_s: 0.5 };
    const copy = structuredClone(source);
    assert.deepEqual(decodePath(source, 3), {
        interval: 0.5,
        samples: [{ x: -30, y: 20, health: 100 }, null, { x: 0, y: 60, health: 1 },
            null, null, null, null, null, null, null, { x: -10, y: 40, health: 20 }]
    });
    assert.deepEqual(source, copy);
});

test('absent, ambiguous and unsupported path records never decode as valid motion', () => {
    const good = path(1, 5);
    for (const record of [undefined, null, {}, { paths: 1 }, paths(), paths(path(2, 1)), paths(good, good),
        { ...paths(good), version: 2 }, { ...paths(good), x_resolution: 0 }, { ...paths(good), y_resolution: NaN },
        { ...paths(good), interval_s: 0 }, { ...paths(good), interval_s: Infinity }, paths({ ...good, x_min: null }),
        paths({ ...good, x_max: -10 }), paths({ ...good, y_min: NaN }), paths({ ...good, health: undefined }),
        paths({ ...good, y_pos: [] }), paths(path(1, 0))]) assert.equal(decodePath(record, 1), null);
    assert.equal(decodePath(paths(good), '1'), null);
    assert.deepEqual(analyzeTrajectories(null), new Map());
    assert.deepEqual(analyzeTrajectories({ players: [null, {}, { player_slot: '1' }, { player_slot: 0 }] }), new Map());
});

const a = {
    time_stamp_s: 180, net_worth: 3150, kills: 2, deaths: 1, assists: 0, player_damage: 500, boss_damage: 120,
    creep_kills: 10, neutral_kills: 5, player_healing: 25, player_damage_taken: 650
};
const b = {
    time_stamp_s: 360, net_worth: 5180, kills: 2, deaths: 3, assists: 5, player_damage: 1050, boss_damage: 700,
    creep_kills: 20, neutral_kills: 8, player_healing: 55, player_damage_taken: 1250
};
const withStats = (stats, mode = 1) => analyzeTrajectories({ game_mode: mode, players: [{ player_slot: 7, stats }] }).get(7).intervals;

test('only adjacent actual checkpoints yield deltas and the final partial minute uses its true duration', () => {
    assert.deepEqual(withStats([a]), []);
    const [first, last, extra] = withStats([a, b, { ...b, time_stamp_s: 409, net_worth: 6208 }]);
    assert.deepEqual(first, {
        from: 180, to: 360, souls: 2030, perMinute: 677, kills: 0, deaths: 2, assists: 5, heroDamage: 550,
        objectiveDamage: 580, creeps: 10, neutrals: 3, healing: 30, damageTaken: 600
    });
    assert.equal(last.souls, 1028);
    assert.equal(last.perMinute, 1259);
    assert.equal(extra, undefined);
});

test('bad times, missing fields and reset counters are never zero-filled or bridged', () => {
    assert.deepEqual(withStats([a, null, b, b, a, { time_stamp_s: '540' }]), []);
    assert.equal(withStats([a, b, { ...a, time_stamp_s: 240 }, { ...b, time_stamp_s: 540 }]).length, 1);
    const [row] = withStats([{ ...a, net_worth: null, kills: '1', player_healing: undefined },
        { ...b, player_damage: 200, creep_kills: NaN, neutral_kills: Infinity }]);
    for (const field of ['souls', 'perMinute', 'kills', 'healing', 'heroDamage', 'creeps', 'neutrals']) assert.equal(row[field], null);
    assert.equal(row.deaths, 2);
    assert.equal(withStats([a, { ...b, net_worth: 3100 }])[0].souls, -50);
});

test('Street Brawl keeps combat deltas without mixing in farm or objectives', () => {
    assert.deepEqual(withStats([a, b], 4), [{
        from: 180, to: 360, souls: null, perMinute: null, kills: 0, deaths: 2, assists: 5, heroDamage: 550,
        objectiveDamage: null, creeps: null, neutrals: null, healing: 30, damageTaken: 600
    }]);
});

test('pathless matches retain recorded events but no movement, guessed killers or proximity', () => {
    const players = [player(1, 0, death(10, 4, 8, 2), death(20, 0, 0, 1), death(30), death(40, 0, 0, 99),
        { game_time_s: 50, death_pos: { x: null, y: 0 } }, null, { game_time_s: NaN }), player(2, 1)];
    const one = analyzeTrajectories({ players }).get(1);
    assert.equal(one.samples, 0);
    assert.equal(one.interval, null);
    assert.deepEqual(one.deaths[0], {
        at: 10, by: 2, x: 4 * unit, y: 8 * unit, sample: null, health: null, travel: null, allies: null, enemies: null
    });
    assert.deepEqual(one.deaths.map((d) => d.by), [2, null, null, null, null]);
    assert.equal(one.deaths.at(-1).x, null);
    assert.equal(one.deaths.at(-1).y, null);
});

test('a drifting path anchors a recorded death by time and space, never by index alone', () => {
    const row = path(1, 2176, (i) => i === 2090 ? null : [i <= 2089 && i >= 2074 ? i - 2074 : 0, 0, i === 2089 ? 2 : 90]);
    const one = summary(row, [death(2063, 16)], 2149);
    assert.equal(one.samples, 2176);
    assert.equal(one.interval, 1);
    assert.deepEqual(one.deaths[0], {
        at: 2063, by: null, x: 16 * unit, y: 0, sample: 2089, health: 2, travel: 15, allies: null, enemies: null
    });
    assert.equal('x_pos' in one, false);
    assert.equal(typeof one.samples, 'number');
    assert.equal(summary(row, [death(2063, 100)], 2149).deaths[0].sample, null);
    assert.equal(summary(row, [death(100, 16)], 2149).deaths[0].sample, null);
});

test('ambiguous revives, shared drops, missing positions and invalid samples cannot create an anchor', () => {
    const row = path(1, 101, (i) => [20, 24].includes(i) ? null : [0, 0]);
    assert.equal(summary(row, [death(21)]).deaths[0].sample, null);
    const single = path(1, 101, (i) => i === 20 ? null : [0, 0]);
    assert.deepEqual(summary(single, [death(19), death(20)]).deaths.map((d) => d.sample), [null, null]);
    assert.equal(summary(single, [{ game_time_s: 19 }]).deaths[0].sample, null);
    single.health[20] = null;
    assert.equal(summary(single, [death(19)]).deaths[0].sample, null);
    single.health[20] = 0;
    single.x_pos[20] = 12;
    assert.equal(summary(single, [death(19)]).deaths[0].sample, null);
});

test('one missing or extra drop does not shift the rest, including paths that start late or end early', () => {
    const row = path(1, 81, (i) => [11, 31, 51].includes(i) ? null : [i, 0]);
    assert.deepEqual(summary(row, [death(30, 10), death(70, 50)]).deaths.map((d) => d.sample), [10, 50]);
    assert.equal(summary(row, [death(30, 10)]).deaths[0].sample, null);
    assert.deepEqual(summary(row, [death(10, 10), death(28, 90), death(50, 50), death(92, 80)]).deaths
        .map((d) => d.sample), [10, null, 50, null]);
});

test('distance follows the sampled path in metres for up to 15 nominal seconds and respects interval_s', () => {
    const row = path(1, 51, (i) => i === 36 ? null : [i % 2 ? 3 : 0, i % 2 ? 4 : 0]);
    assert.equal(summary(row, [death(70, 3, 4)], 100, 2).deaths[0].travel, 35);
    assert.equal(summary(row, [death(35, 3, 4)], 50, 1).deaths[0].travel, 75);
    assert.equal(summary(path(1, 11, (i) => i === 6 ? null : [0, 0]), [death(5)], 10).deaths[0].travel, 0);
    const first = summary(path(1, 11, (i) => i === 1 ? null : [0, 0]), [death(0)], 10).deaths[0];
    assert.equal(first.sample, 0);
    assert.equal(first.travel, null);
});

test('distance stops at a death, invalid point, large discontinuity or previous recorded death', () => {
    for (const gap of [null, [0, 0, 200], [500, 200]]) {
        const row = path(1, 101, (i) => i === 31 ? null : i === 23 ? gap : [i, 0]);
        assert.equal(summary(row, [death(30, 30)]).deaths[0].travel, 6);
        row.x_pos[29] = 500;
        assert.equal(summary(row, [death(30, 30)]).deaths[0].travel, null);
    }
    const row = path(1, 101, (i) => i === 31 ? null : [i, 0]);
    assert.equal(summary(row, [death(20, 200), death(30, 30)]).deaths[1].travel, 9);
});

test('proximity uses independent offsets, counts partial coverage, and excludes victim, gaps and unaligned paths', () => {
    const players = [player(1, 0, death(30)), player(2, 0, death(32)), player(3, 0), player(4, 1, death(32, 45)),
        player(5, 1, death(29)), player(6, 1)];
    const match_paths = paths(
        path(1, 101, (i) => i === 31 ? null : [0, 0]),
        path(2, 106, (i) => i === 38 ? null : [i < 35 ? 60 : i === 35 ? 25 : 0, 0]),
        path(3, 101), path(4, 101, (i) => i === 33 ? null : [45, 0]),
        path(5, 101, (i) => i === 30 ? null : [0, 0])
    );
    const evidence = analyzeTrajectories({ players, match_paths, duration_s: 100 }).get(1).deaths[0];
    assert.deepEqual(evidence.allies, { near: 1, known: 1, total: 2 });
    assert.deepEqual(evidence.enemies, { near: 0, known: 1, total: 3 });
});

test('distant observations need matching anchors on both sides of the event', () => {
    const players = [player(1, 0, death(50)), player(2, 0, death(20), death(80)), player(3, 1, death(20), death(80))];
    const match_paths = paths(path(1, 101, (i) => i === 51 ? null : [0, 0]),
        path(2, 101, (i) => [21, 81].includes(i) ? null : [0, 0]),
        path(3, 108, (i) => [21, 88].includes(i) ? null : [0, 0]));
    const event = analyzeTrajectories({ players, match_paths, duration_s: 100 }).get(1).deaths[0];
    assert.deepEqual(event.allies, { near: 1, known: 1, total: 1 });
    assert.equal(event.enemies, null);
});

test('a credited killer’s recorded position wins over an approximate sample, without leaking it into the summary', () => {
    const d = { ...death(30, 0, 0, 2), killer_pos: { x: 24 * unit, y: 0, z: 300 } };
    const players = [player(1, 0, d), player(2, 1, death(32, 30))];
    const victim = path(1, 101, (i) => i === 31 ? null : [0, 0]);
    const killer = path(2, 101, (i) => i === 33 ? null : [30, 0]);
    const evidence = (...rows) => analyzeTrajectories({ players, match_paths: paths(...rows), duration_s: 100 }).get(1).deaths[0];
    const close = { near: 1, known: 1, total: 1 };
    assert.deepEqual(evidence(victim, killer).enemies, close);
    assert.deepEqual(evidence(victim).enemies, close);
    assert.equal('killer_pos' in evidence(victim), false);
    assert.equal(evidence(killer).enemies, null);
    d.killer_pos.x = null;
    assert.deepEqual(evidence(victim, killer).enemies, { near: 0, known: 1, total: 1 });
    assert.equal(evidence(victim).enemies, null);
    d.killer_pos.x = 5;
    d.killer_player_slot = 0;
    assert.equal(evidence(victim).enemies, null);
});

test('combat and movement are recorded state labels from the last live sample, including enum zero', () => {
    const row = path(1, 9, (i) => i === 7 ? null : [0, 0]);
    row.move_type = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    row.combat_type = [0, 1, 2, 3, 0, 0, 1, 3, 1];
    const { samples } = decodePath(paths(row), 1);
    assert.deepEqual(samples.map((p) => p?.movement), [
        'Normal', 'Ability', 'Ability debuff', 'Ground dash', 'Slide', 'Rope climbing', 'Ziplining', undefined, 'Air dash'
    ]);
    assert.deepEqual(samples.slice(0, 4).map((p) => p.combat), ['Out of combat', 'Player combat', 'Enemy NPC combat', 'Neutral combat']);
    const [event] = summary(row, [death(6)], 8).deaths;
    assert.equal(event.combat, 'Player combat');
    assert.equal(event.movement, 'Ziplining');
    assert.equal(samples[7], null);
    row.move_type[6] = 7;
    assert.equal(summary(row, [death(6)], 8).deaths[0].movement, 'In air');
});

test('unrecognized, misaligned or missing state data stays unknown and does not break movement', () => {
    const row = path(1, 4, (i) => i === 3 ? null : [0, 0]);
    row.move_type = [1, 2, 3];
    row.combat_type = ['1', null, 4, 3];
    const { samples } = decodePath(paths(row), 1);
    assert(samples.slice(0, 3).every((p) => p.combat === undefined && p.movement === undefined));
    const [event] = summary(row, [death(2)], 3).deaths;
    assert.equal(event.sample, 2);
    assert.equal(event.health, 100);
    assert.equal(event.movement, undefined);
    assert.equal(event.combat, undefined);
});

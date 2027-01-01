import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { adviceFor, isPlaced, timeOf } from '../../public/js/lib/moments.js';
import { nameAt, sceneAt, spread, timesOf } from '../../public/js/lib/scene.js';

const unit = 39.37;
const spot = (x, y = 0) => ({ x: x * unit, y: y * unit });
const still = (...at) => Array.from({ length: 101 }, () => spot(...at));
/** Players who stand still, by slot and in metres, for 100 seconds. */
const replay = (places, deaths = []) => ({ duration: 100, interval: 1, tracks: new Map(Object.entries(places).map(([slot, at]) => [Number(slot), still(...at)])), deaths });
const metres = (value) => Math.round(value / unit);

test('everybody is on the map, and who was close to the player is known', () => {
    const all = replay({ 1: [0], 2: [30], 3: [-60], 4: [200] }), slots = [1, 2, 3, 4];
    const scene = sceneAt(all, { at: 50, slot: 1, slots, about: [3] });
    assert.deepEqual([...scene.places.keys()], slots);
    assert.deepEqual([scene.near, scene.about, scene.killer], [[2], [3], null]);
    const lost = sceneAt(replay({ 2: [0] }), { at: 1, slot: 1, slots: [1, 2] });
    assert.deepEqual([[...lost.places.keys()], lost.near], [[2], []]);
});

test('a death names the killer and keeps the path that led to it', () => {
    const death = { at: 50, until: 70, slot: 1, by: 2, ...spot(0) };
    const scene = sceneAt(replay({ 1: [0], 2: [10] }, [death]), { at: 50, slot: 1, slots: [1, 2] });
    assert.equal(scene.killer, 2);
    assert.deepEqual(scene.about, [2]);
    assert(scene.places.get(1).down && !scene.places.get(2).down);
    assert(scene.trails.get(1).length > 5);
    assert.equal(sceneAt(replay({ 1: [0], 2: [10] }, [death]), { at: 40, slot: 1, slots: [1, 2] }).killer, null);
});

test('portraits that cover each other move apart, also in the very same place, and the others stay', () => {
    const places = new Map([[1, spot(0)], [2, spot(0)], [3, spot(2)], [4, { ...spot(100), down: true }]]);
    const moved = [...spread(places, () => 5 * unit)];
    for (const [i, [, a]] of moved.entries()) for (const [, b] of moved.slice(i + 1)) assert(Math.hypot(a.x - b.x, a.y - b.y) > 9.5 * unit);
    assert.deepEqual(moved[3], [4, { ...spot(100), down: true }]);
    assert.deepEqual(places.get(1), spot(0));
    // The player stays in the exact place, and a large portrait needs more room.
    const around = spread(places, (slot) => (slot === 2 ? 10 : 5) * unit, [2]), [me, other] = [2, 1].map((slot) => around.get(slot));
    assert.deepEqual(me, spot(0));
    assert(Math.hypot(me.x - other.x, me.y - other.y) > 14.5 * unit);
    // Nobody is moved out of the picture.
    const corner = [...spread(new Map([1, 2, 3, 4].map((slot) => [slot, spot(slot, 1)])), () => 5 * unit, [1], [0, 0, 100 * unit, 100 * unit]).values()];
    for (const [i, a] of corner.slice(1).entries()) { assert(a.x >= 5 * unit && a.y >= 5 * unit); for (const b of corner.slice(i + 2)) assert(Math.hypot(a.x - b.x, a.y - b.y) > 9.5 * unit); }
});

test('a name stands below its portrait, and elsewhere when that is taken or outside', () => {
    const at = (names = [], faces = [], y = 100) => nameAt({ x: 100, y, reach: 10 }, [40, 20], names, faces, [0, 0, 200, 200]);
    assert.deepEqual(at(), [0, 20]);
    assert.deepEqual(at([[80, 110, 120, 130]]), [0, -20]);
    assert.deepEqual(at([], [], 190), [0, -20]);
    assert.deepEqual(at([[60, 110, 140, 130]], [[60, 70, 140, 90]]), [30, 0]);
    // It covers a portrait before it covers a name.
    assert.deepEqual(at([[0, 110, 200, 200], [0, 90, 200, 110]], [[0, 0, 200, 90]]), [0, -20]);
});

test('a card about several deaths has a time for each of them', () => {
    const match = { deaths: [[90, 1], [197, 1], [300, 2], [397, 1], [600, 1]].map(([at, slot]) => ({ at, slot })) };
    const times = (kind, detail) => timesOf(match, { kind, at: 90, detail }, 1);
    assert.deepEqual(times('cost', '3 of your 4 deaths were to Haze: 1:30, 6:37, 10:00.'), [90, 397, 600]);
    assert.deepEqual(times('cost', 'All between 1:30 and 6:37.'), [90, 197, 397]);
    // The death of somebody else, a single death, and a moment that went well.
    assert.deepEqual(times('cost', 'At 1:30 and 5:00.'), [90]);
    assert.deepEqual(times('cost', 'Walker fell within 20 seconds of your death to Haze.'), [90]);
    assert.deepEqual(times('good', 'You did not die between 1:30 and 10:00.'), [90]);
});

test('every kind of bad moment that the Worker can find has advice, without a number', () => {
    const source = readFileSync(new URL('../../worker/review.mjs', import.meta.url), 'utf8');
    const titles = [...source.matchAll(/\badd\('(good|missed|cost)',[^\n]*?['`]((?:[A-Z]|\$\{hero\})[^'`]{3,})['`]/g)].map(([, kind, title]) => ({ kind, title: title.replace('${hero}', 'Haze') }));
    assert(titles.length >= 15);
    for (const m of titles) {
        const advice = adviceFor(m);
        assert.equal(Boolean(advice), m.kind !== 'good' && m.title !== 'Below your usual', m.title);
        if (advice) assert(!/\d/.test(advice) && advice.length < 80, advice);
    }
    for (const title of ['Your longest life', 'Your souls slowed down', 'An open map']) assert(titles.some((m) => m.title === title), title);
    assert.match(adviceFor({ kind: 'cost', title: 'Haze had your number' }), /Haze/);
});

test('only a moment at one time shows who was where', () => {
    const of = (m) => [isPlaced({ at: 600, ...m }, 1800), timeOf({ at: 600, ...m }, 1800)];
    assert.deepEqual(of({ title: 'A costly death' }), [true, 600]);
    assert.deepEqual(of({ title: 'A late big item', item: 5 }), [true, 600]);
    assert.deepEqual(of({ title: 'Your longest life' }), [false, null]);
    assert.deepEqual(of({ title: 'Above your usual', at: 1800 }), [false, 'Whole match']);
});

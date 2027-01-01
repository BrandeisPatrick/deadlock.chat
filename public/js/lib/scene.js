/** What the map shows of one moment: where everybody stood, and how the ones it is about got there. */
import { clock } from './format.js';
import { placeAt, trailAt } from './replay.js';
import { UNITS_PER_METRE } from './trajectory.js';

/** Half the side of the whole map in game units, a little more than its picture, so that nobody is cut off in the bases. */
export const WORLD = 11300;
/** Who stands this close was there with the player. */
const NEAR = 40 * UNITS_PER_METRE;
const TRAIL_S = 12;
const ROUNDS = 200;

const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * @param replay from buildReplay()
 * @param {{ at: number, slot: number, slots: number[], about: number[] }} moment the player, everybody in the match, and the slots the moment is about
 * @returns {{ places: Map, killer, about: number[], near: number[], trails: Map }} killer: who killed the player at this moment, or null
 */
export function sceneAt(replay, { at, slot, slots, about = [] }) {
    const places = new Map(slots.map((s) => [s, placeAt(replay, s, at)]).filter(([, place]) => place));
    const killer = replay.deaths.find((d) => d.slot === slot && d.at === at)?.by ?? null;
    const named = [...new Set([...about, killer])].filter((s) => s !== null && s !== slot && places.has(s));
    const me = places.get(slot);
    const near = me ? [...places].filter(([s, p]) => s !== slot && apart(p, me) <= NEAR).map(([s]) => s) : [];
    const trails = new Map([slot, ...named].map((s) => {
        // The path of somebody who just died ends a moment earlier.
        const trail = trailAt(replay, s, at, TRAIL_S);
        return [s, trail.length ? trail : trailAt(replay, s, at - replay.interval, TRAIL_S)];
    }));
    return { places, killer, about: named, near, trails };
}

/**
 * The times a moment is about, to look at one after the other. A card about several deaths names them in its detail,
 * all of them or the first and the last.
 */
export function timesOf({ deaths }, { kind, at, detail }, slot) {
    const named = kind === 'cost' ? detail.match(/\d+:\d\d/g) ?? [] : [];
    const all = deaths.filter((d) => d.slot === slot), listed = all.filter((d) => named.includes(clock(d.at)));
    if (listed.length < 2) return [at];
    return (/\bbetween\b/.test(detail) ? all.filter((d) => d.at >= listed[0].at && d.at <= listed.at(-1).at) : listed).map((d) => d.at);
}

/**
 * Moves places that cover each other apart, so that every portrait can be seen.
 * sizeOf: how much room one needs around it. fixed: who stays in the exact place.
 * inside: [left, bottom, right, top] of the picture, which nobody is moved out of.
 */
export function spread(places, sizeOf, fixed = [], inside = [-Infinity, -Infinity, Infinity, Infinity]) {
    const all = [...places].map(([slot, p]) => [slot, { ...p }]), stays = all.map(([slot]) => fixed.includes(slot));
    const within = (value, low, high) => Math.min(high, Math.max(low, value));
    for (let round = 0; round < ROUNDS; round++) {
        let moved = false;
        for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
            const a = all[i][1], b = all[j][1], far = apart(a, b), gap = sizeOf(all[i][0]) + sizeOf(all[j][0]);
            if (far > gap * 0.99 || (stays[i] && stays[j])) continue;
            // Two in the very same place part in a direction of their own.
            const [x, y] = far > 1 ? [(b.x - a.x) / far, (b.y - a.y) / far] : [Math.cos(i * 2.4 + j), Math.sin(i * 2.4 + j)];
            const push = gap - far, part = stays[i] ? 0 : stays[j] ? 1 : 0.5;
            a.x -= x * push * part; a.y -= y * push * part; b.x += x * push * (1 - part); b.y += y * push * (1 - part);
            for (const k of [i, j]) if (!stays[k]) { const [slot, p] = all[k], size = sizeOf(slot); p.x = within(p.x, inside[0] + size, inside[2] - size); p.y = within(p.y, inside[1] + size, inside[3] - size); }
            moved = true;
        }
        if (!moved) break;
    }
    return new Map(all);
}

/** What two boxes of [left, top, right, bottom] share. */
const shared = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/**
 * Where the name of a portrait goes, in pixels from its middle: below it when that is free, otherwise where it covers the least.
 * @param spot the portrait: its middle and how far it reaches @param size of the name @param names, faces boxes that are there already @param room the box to stay in
 */
export function nameAt({ x, y, reach }, [width, height], names, faces, room) {
    const side = reach + width / 2, up = reach + height / 2, half = width / 2;
    const cost = ([dx, dy]) => {
        const box = [x + dx - half, y + dy - height / 2, x + dx + half, y + dy + height / 2];
        const covers = (boxes) => boxes.reduce((sum, other) => sum + shared(box, other), 0);
        return 4 * (width * height - shared(box, room) + covers(names)) + covers(faces);
    };
    const ways = [[0, up], [0, -up], [half, up], [-half, up], [half, -up], [-half, -up], [side, 0], [-side, 0]].map((way) => [way, cost(way)]);
    return ways.reduce((best, way) => (way[1] < best[1] ? way : best))[0];
}

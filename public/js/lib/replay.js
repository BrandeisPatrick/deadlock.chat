/**
 * Puts all paths of a match on the match clock.
 *
 * A path has one sample per interval from the start of the match. A teleport adds two more, where it left and
 * where it arrived, so everything after it comes two samples late. Kills and deaths have a time and a place.
 * They show how late a path is at that moment, and the jumps between samples show where it fell behind.
 */
import { decodePath, UNITS_PER_METRE } from './trajectory.js';

/** An event further than this from the path tells no more than that it does not fit. */
const MISS_M = 15;
/** Room for a path that ended before the match did: how many teleports it can have more than its length shows. */
const SPARE_PAIRS = 40;
const EARLY_END_COST = 20;
/** For a teleport where the path has a gap or is over. */
const NO_PAIR = 12;
/** Faster than this between two samples is a teleport. Nothing is drawn in between. */
const MAX_SPEED_M = 40;

const list = (v) => Array.isArray(v) ? v : [];
const located = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.y);
const time = (v) => Number.isSafeInteger(v) && v >= 0;
const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / UNITS_PER_METRE;

/**
 * What it costs to read samples i + 1 and i + 2 as a teleport. Both are marked as an ability,
 * and the distance between them stands out from the steps around them.
 */
function pairCost(samples, i) {
    const [from, left, arrived, to] = [samples[i], samples[i + 1], samples[i + 2], samples[i + 3]];
    if (!left || !arrived) return NO_PAIR;
    const around = ((from ? metres(from, left) : 0) + (to ? metres(arrived, to) : 0)) / 2;
    const unmarked = [left, arrived].filter((p) => p.movement !== 'Ability').length;
    return Math.min(6, Math.max(0.2, 4 - (metres(left, arrived) - around) / 6)) + 3 * unmarked;
}

/** How far an event is from the sample that would belong to it. */
function eventCost(samples, i, event) {
    const point = samples[i];
    if (!point) return MISS_M;
    return Math.min(MISS_M, metres(point, event)) + (event.died && samples[i + 1] ? 4 : 0);
}

/** The sample for every interval of the match, found as the cheapest way to place the teleports. */
function syncPath({ interval, samples }, events, duration) {
    const steps = Math.floor(duration / interval) + 1;
    const late = samples.length - steps;
    const least = Math.max(0, Math.ceil((late - 1) / 2));
    const width = least + SPARE_PAIRS + 1;
    const at = new Map();
    for (const event of events) {
        const k = Math.round(event.at / interval);
        if (k < steps) at.set(k, [...(at.get(k) ?? []), event]);
    }
    // The same few samples are asked for with every number of teleports, so work each place out once.
    const jumpCosts = Float64Array.from(samples, (_, i) => pairCost(samples, i));
    let costs = new Float64Array(width).fill(Infinity);
    costs[0] = 0;
    const jumped = new Uint8Array(steps * width);
    for (let k = 0; k < steps; k++) {
        const next = new Float64Array(width).fill(Infinity);
        for (let pairs = 0; pairs < width; pairs++) {
            const stay = costs[pairs];
            const jump = k && pairs && costs[pairs - 1] < Infinity ? costs[pairs - 1] + (jumpCosts[k - 1 + 2 * (pairs - 1)] ?? NO_PAIR) : Infinity;
            const best = Math.min(stay, jump);
            if (best === Infinity) continue;
            if (jump < stay) jumped[k * width + pairs] = 1;
            next[pairs] = best;
            for (const event of at.get(k) ?? []) next[pairs] += eventCost(samples, k + 2 * pairs, event);
        }
        costs = next;
    }
    let pairs = -1, best = Infinity;
    for (let p = least; p < width; p++) {
        const cost = costs[p] + (2 * p > late + 1 ? EARLY_END_COST : 0);
        if (cost < best) { best = cost; pairs = p; }
    }
    if (pairs < 0) return null;
    const track = new Array(steps);
    for (let k = steps - 1; k >= 0; k--) {
        track[k] = samples[k + 2 * pairs] ?? null;
        if (jumped[k * width + pairs]) pairs--;
    }
    return track;
}

/** Dead until the path goes on, if it does. Street Brawl brings everyone back early when a round ends. */
function backAt(track, interval, at, duration) {
    const planned = at + duration;
    if (!track) return planned;
    const first = Math.round(at / interval);
    const gap = track.findIndex((p, k) => k >= first && !p);
    if (gap < 0 || gap * interval > at + 5) return planned;
    const alive = track.findIndex((p, k) => k > gap && p);
    return alive < 0 ? planned : alive * interval;
}

/**
 * Everything the map replay shows, from the match_info of the metadata.
 * tracks: slot -> one point or null per interval. Players whose path is missing or does not fit are left out.
 * deaths: { at, until, slot, by, x, y } in time order. Returns null when no player has a path.
 */
export function buildReplay(info) {
    const duration = info?.duration_s;
    if (!Number.isFinite(duration) || duration <= 0) return null;
    const players = new Map(list(info.players).map((p) => [p?.player_slot, p]));
    const events = new Map([...players.keys()].map((slot) => [slot, []]));
    const deaths = [];
    for (const [slot, player] of players) {
        for (const d of list(player?.death_details)) {
            const at = d?.game_time_s;
            if (!time(at)) continue;
            const killer = players.get(d.killer_player_slot);
            const by = killer && killer.team !== player.team ? d.killer_player_slot : null;
            const place = located(d.death_pos) ? { x: d.death_pos.x, y: d.death_pos.y } : { x: null, y: null };
            deaths.push({ at, until: d.death_duration_s, slot, by, ...place });
            if (located(d.death_pos)) events.get(slot).push({ at, ...place, died: true });
            if (by && located(d.killer_pos)) events.get(by).push({ at, x: d.killer_pos.x, y: d.killer_pos.y });
        }
    }
    const tracks = new Map();
    let interval;
    for (const slot of players.keys()) {
        const path = decodePath(info.match_paths, slot);
        if (!path) continue;
        interval = path.interval;
        const track = syncPath(path, events.get(slot), duration);
        const missed = events.get(slot).filter((e) => {
            const point = track?.[Math.round(e.at / interval)];
            return !point || metres(point, e) > MISS_M;
        });
        // A path that misses most of what is known about the player says nothing about the rest either.
        if (track && missed.length * 2 <= events.get(slot).length) tracks.set(slot, track);
    }
    if (!tracks.size) return null;
    for (const d of deaths) d.until = backAt(tracks.get(d.slot), interval, d.at, time(d.until) ? d.until : 0);
    return { duration, interval, tracks, deaths: deaths.sort((a, b) => a.at - b.at) };
}

/** Where a player is at a moment of the match: { x, y, down }, or null when it is not known. */
export function placeAt({ interval, tracks, deaths }, slot, at) {
    const death = deaths.findLast((d) => d.slot === slot && d.at <= at && at < d.until);
    if (death) return located(death) ? { x: death.x, y: death.y, down: true } : null;
    const track = tracks.get(slot);
    const k = Math.floor(at / interval);
    const from = track?.[k];
    if (!from) return null;
    const to = track[k + 1];
    const part = to && metres(from, to) <= MAX_SPEED_M * interval ? at / interval - k : 0;
    return { x: from.x + ((to?.x ?? from.x) - from.x) * part, y: from.y + ((to?.y ?? from.y) - from.y) * part, down: false };
}

/** The live points of a player's last seconds, oldest first. Ends at a death, a gap or a teleport. */
export function trailAt({ interval, tracks }, slot, at, seconds) {
    const track = tracks.get(slot);
    const last = Math.floor(at / interval);
    if (!track?.[last]) return [];
    let first = last;
    while (first > 0 && (last - first) * interval < seconds && track[first - 1]
        && metres(track[first - 1], track[first]) <= MAX_SPEED_M * interval) first--;
    return track.slice(first, last + 1);
}

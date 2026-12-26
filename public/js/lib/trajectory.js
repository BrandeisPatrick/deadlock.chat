/** Match metadata paths have sample indices, not match timestamps. Only explicit
 * health drops near recorded deaths can connect the two clocks. */
export const UNITS_PER_METRE = 39.37;
const STREET_BRAWL = 4;
const RADIUS_M = 25;
const MAX_DEATH_DISTANCE_M = 12;
const LOOKBACK_S = 15;
// CMsgMatchPlayerPathsData.ECombatType / EMoveType. These are the recorded
// states at this sample, not proof of a particular ability or target.
const COMBAT = ['Out of combat', 'Player combat', 'Enemy NPC combat', 'Neutral combat'];
const MOVEMENT = ['Normal', 'Ability', 'Ability debuff', 'Ground dash', 'Slide', 'Rope climbing', 'Ziplining', 'In air', 'Air dash'];

const unsigned = (v) => Number.isSafeInteger(v) && v >= 0;
const positive = (v) => unsigned(v) && v > 0;
const coordinate = (v) => Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER;
const located = (p) => coordinate(p?.x) && coordinate(p?.y);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / UNITS_PER_METRE;
const list = (v) => Array.isArray(v) ? v : [];

function readPath(paths, slot) {
    if (!positive(slot) || !paths || (paths.version != null && paths.version !== 1)) return null;
    const { interval_s: interval, x_resolution: rx, y_resolution: ry } = paths;
    if (!Number.isFinite(interval) || interval <= 0 || !positive(rx) || !positive(ry)) return null;
    const matches = list(paths.paths).filter((p) => p?.player_slot === slot);
    if (matches.length !== 1) return null;
    const { x_min: x0, x_max: x1, y_min: y0, y_max: y1, x_pos: xs, y_pos: ys, health } = matches[0];
    if (![x0, x1, y0, y1].every(coordinate) || x1 < x0 || y1 < y0) return null;
    if (![xs, ys, health].every(Array.isArray) || !health.length || xs.length !== health.length || ys.length !== health.length) return null;
    if (!Number.isFinite(health.length * interval)) return null;

    const aligned = (field) => Array.isArray(field) && field.length === health.length ? field : null;
    const combat = aligned(matches[0].combat_type), movement = aligned(matches[0].move_type);
    const samples = [];
    const drops = [];
    for (let i = 0; i < health.length; i++) {
        const x = xs[i], y = ys[i], hp = health[i];
        // Missing or malformed data is a gap, never evidence that someone died.
        if (hp === 0 && x === 0 && y === 0 && samples[i - 1]) drops.push(i - 1);
        if (!positive(hp) || hp > 100 || !unsigned(x) || x > rx || !unsigned(y) || y > ry) {
            samples.push(null);
            continue;
        }
        const point = { x: x0 + x / rx * (x1 - x0), y: y0 + y / ry * (y1 - y0), health: hp };
        if (unsigned(combat?.[i]) && combat[i] < COMBAT.length) point.combat = COMBAT[combat[i]];
        if (unsigned(movement?.[i]) && movement[i] < MOVEMENT.length) point.movement = MOVEMENT[movement[i]];
        samples.push(point);
    }
    return { interval, samples, drops };
}

/** Decode one path in world units for drawing. Keep gaps so indices stay stable. */
export function decodePath(matchPaths, slot) {
    const path = readPath(matchPaths, slot);
    return path && { interval: path.interval, samples: path.samples };
}

function checkpoints(stats, brawl) {
    const intervals = [];
    for (let i = 1; i < stats.length; i++) {
        const a = stats[i - 1], b = stats[i];
        const from = a?.time_stamp_s, to = b?.time_stamp_s;
        if (!unsigned(from) || !unsigned(to) || to <= from || from < intervals.at(-1)?.to) continue;
        // Net worth may fall. A falling cumulative combat counter is a reset.
        const delta = (key) => unsigned(a[key]) && unsigned(b[key]) && (key === 'net_worth' || b[key] >= a[key])
            ? b[key] - a[key] : null;
        const souls = brawl ? null : delta('net_worth');
        intervals.push({
            from, to, souls, perMinute: souls === null ? null : Math.round(souls * 60 / (to - from)),
            kills: delta('kills'), deaths: delta('deaths'), assists: delta('assists'),
            heroDamage: delta('player_damage'), objectiveDamage: brawl ? null : delta('boss_damage'),
            creeps: brawl ? null : delta('creep_kills'), neutrals: brawl ? null : delta('neutral_kills'),
            healing: delta('player_healing'), damageTaken: delta('player_damage_taken')
        });
    }
    return intervals;
}

function deathEvents(player, roster, killerPositions) {
    return list(player.death_details).filter((d) => unsigned(d?.game_time_s)).map((d) => {
        const killer = roster.get(d.killer_player_slot);
        const by = killer && killer !== player && (killer.team == null || killer.team !== player.team) ? killer.player_slot : null;
        const point = d.death_pos;
        const valid = located(point);
        const event = {
            at: d.game_time_s, by, x: valid ? point.x : null, y: valid ? point.y : null,
            sample: null, health: null, travel: null, allies: null, enemies: null
        };
        if (by && located(d.killer_pos)) killerPositions.set(event, d.killer_pos);
        return event;
    }).sort((a, b) => a.at - b.at);
}

function travelBefore(path, index, seconds) {
    const { interval, samples } = path;
    const start = Math.max(0, index - Math.floor(Math.min(seconds, LOOKBACK_S) / interval));
    let metres = 0, i = index;
    while (i > start && samples[i - 1]) {
        const step = distance(samples[i - 1], samples[i]);
        // Don't draw a straight line through a teleport or round reset.
        if (step > 40 * interval) break;
        metres += step;
        i--;
    }
    return i < index ? Math.round(metres * 10) / 10 : null;
}

function anchorDeaths(path, deaths, duration) {
    const { interval, samples, drops } = path;
    const drift = positive(duration) ? (samples.length - 1) * interval - duration : 0;
    const uses = new Map();
    const options = deaths.map((event) => {
        if (event.x === null) return [];
        // Allow modest rounding and drift, but never stretch a truncated path
        // across the match. Extra drops may be revives rather than deaths.
        const room = Math.min(Math.max(drift, 0), event.at * 0.1);
        return drops.filter((index) => {
            const shift = index * interval - event.at;
            if (shift < Math.min(drift, 0) - 3 * interval || shift > room + 5 * interval) return false;
            if (distance(samples[index], event) > MAX_DEATH_DISTANCE_M) return false;
            uses.set(index, (uses.get(index) ?? 0) + 1);
            return true;
        });
    });
    const unique = options.map((matches) => matches.length === 1 && uses.get(matches[0]) === 1 ? matches[0] : null);
    for (const [i, index] of unique.entries()) {
        if (index === null) continue;
        const event = deaths[i];
        // Paths can start late. A large negative shift must be corroborated
        // by another independent event on this same player's path.
        const shift = index * interval - event.at;
        if (shift < -3 * interval && !unique.some((other, j) => other !== null && j !== i &&
            Math.abs(other * interval - deaths[j].at - shift) <= interval)) continue;
        if (unique.some((other, j) => other !== null && (other - index) * (j - i) < 0)) continue;
        event.sample = index;
        event.health = samples[index].health;
        if (samples[index].combat) event.combat = samples[index].combat;
        if (samples[index].movement) event.movement = samples[index].movement;
        const since = i ? deaths[i - 1].at + interval : 0;
        event.travel = travelBefore(path, index, event.at - since);
    }
}

/** Use each other player's own nearby anchor or two consistent bracketing
 * anchors. Equal sample numbers across players do not imply equal times. */
function positionAt(track, at) {
    if (!track) return null;
    const { interval, samples, anchors } = track;
    let before, after;
    for (const anchor of anchors) {
        if (anchor.at === at) return anchor;
        if (anchor.at > at) { after = anchor; break; }
        before = anchor;
    }
    const nearest = !before || (after && after.at - at < at - before.at) ? after : before;
    if (!nearest) return null;
    const offset = (anchor) => anchor.sample * interval - anchor.at;
    if (Math.abs(nearest.at - at) > LOOKBACK_S &&
        (!before || !after || Math.abs(offset(after) - offset(before)) > interval)) return null;
    const index = Math.round((at + offset(nearest)) / interval);
    return samples[index] ?? null;
}

function proximity(tracks, roster, team, slot, event, killerPosition) {
    let near = 0, known = 0, total = 0;
    for (const [other, player] of roster) {
        if (other === slot || player.team !== team) continue;
        total++;
        // A recorded killer position at this event is stronger evidence than
        // the nearest path sample, which can be across the radius boundary.
        const position = other === event.by && killerPosition ? killerPosition : positionAt(tracks.get(other), event.at);
        if (!position) continue;
        known++;
        if (distance(event, position) <= RADIUS_M) near++;
    }
    return known ? { near, known, total } : null;
}

/** Only compact evidence leaves this function. Never store or send the decoded paths. */
export function analyzeTrajectories(info) {
    const roster = new Map();
    for (const player of list(info?.players)) {
        if (positive(player?.player_slot)) roster.set(player.player_slot, player);
    }
    const summaries = new Map(), tracks = new Map(), killerPositions = new Map();
    for (const [slot, player] of roster) {
        const path = readPath(info.match_paths, slot);
        const deaths = deathEvents(player, roster, killerPositions);
        if (path && deaths.length) {
            anchorDeaths(path, deaths, info.duration_s);
            tracks.set(slot, { ...path, anchors: deaths.filter((d) => d.sample !== null) });
        }
        summaries.set(slot, {
            samples: path?.samples.length ?? 0, interval: path?.interval ?? null,
            intervals: checkpoints(list(player.stats), info.game_mode === STREET_BRAWL), deaths
        });
    }
    for (const [slot, summary] of summaries) {
        const { team } = roster.get(slot);
        if (team !== 0 && team !== 1) continue;
        for (const event of summary.deaths) {
            if (event.sample === null) continue;
            event.allies = proximity(tracks, roster, team, slot, event);
            event.enemies = proximity(tracks, roster, 1 - team, slot, event, killerPositions.get(event));
        }
    }
    return summaries;
}

/**
 * The whole match as a page of plain text for Claude, seen from one player: scores, lanes, soul lead, objectives, fights,
 * deaths, kills, builds, damage, income and where it all happened.
 * The raw metadata is over 1 MB. Code works out here what it means, so that Claude reads facts and not samples.
 * Every word comes from this file or the bundled game names, every value is checked to be a number, and places are names:
 * no coordinates, Steam names, account IDs or match numbers.
 */
import { clock, num, pct } from '../public/js/lib/format.js';
import { LANES, OBJECTIVE_NAMES } from '../public/js/lib/match.js';
import { placeAt } from '../public/js/lib/replay.js';
import { UNITS_PER_METRE } from '../public/js/lib/trajectory.js';

/** Deaths closer together than this belong to one fight. The match page splits finer, which can cut a lost fight into a won half. */
const FIGHT_GAP_S = 20;
/** Close enough to help or to hurt. The movement section of the match page counts within the same distance. */
export const NEAR_M = 25;
/** Positions can be a few metres off, so somebody only counts as alone with this much room. */
const ALONE_M = 35;
/** In a fight, or on the way to it. */
const FIGHT_M = 50;
const STEP_S = 5;

const known = Number.isFinite;
const list = (v) => (Array.isArray(v) ? v : []);
const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / UNITS_PER_METRE;
const sum = (values) => values.reduce((a, b) => a + b, 0);
const mean = (values) => (values.length ? sum(values) / values.length : NaN);
/** 33,700 -> 33.7k. A missing number is never a zero. */
const short = (n) => (!known(n) ? '?' : Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : num(Math.round(n)));
const signed = (n) => (known(n) && n > 0 ? `+${short(n)}` : short(n));
const share = (part, all) => (known(part) && all > 0 ? pct(part / all, 0) : '?');

/** Every fight of at least three deaths, with the losses of each team. */
export function fightsOf(players) {
    const deaths = players.flatMap((o) => o.deathLog.map((d) => ({ at: d.at, team: o.team }))).sort((a, b) => a.at - b.at);
    const groups = [];
    for (const d of deaths) {
        if (groups.length && d.at - groups.at(-1).at(-1).at <= FIGHT_GAP_S) groups.at(-1).push(d);
        else groups.push([d]);
    }
    return groups.filter((g) => g.length > 2).map((g) => ({ from: g[0].at, to: g.at(-1).at, lost: [0, 1].map((team) => g.filter((d) => d.team === team).length) }));
}

/* ---------- Places ---------- */

/** Where the zipline of a lane runs, as [y, x] from the bottom of the map to the top. Greenwich is York turned around. From /v1/assets/map. */
const YORK = [[-6848, -2592], [-5888, -4352], [-5184, -5440], [-4352, -6528], [-3200, -6912], [-2448, -8156], [0, -7616], [1920, -7168], [3520, -6144], [4608, -5680], [5403, -4752], [6432, -3196]];
const BROADWAY = [[-7700, -1280], [-3880, -1264], [-2560, 0], [2560, 0], [3856, 1272], [7700, 1280]];
const LANE_M = 30, BASE_Y = 6300, MIDDLE_Y = 1300;

function laneX(line, y) {
    const i = line.findIndex(([at]) => at >= y);
    if (i < 1) return (i ? line.at(-1) : line[0])[1];
    const [[y0, x0], [y1, x1]] = [line[i - 1], line[i]];
    return x0 + (x1 - x0) * (y - y0) / (y1 - y0);
}

/** A point of the standard map in words, as the given team sees it: { side, spot }. Team 0 starts at the bottom. */
export function placeName({ x, y }, team) {
    const depth = team ? -y : y;
    if (Math.abs(depth) > BASE_Y) return { side: depth < 0 ? 'your base' : 'enemy base', spot: null };
    const [york, broadway, greenwich] = [laneX(YORK, y), laneX(BROADWAY, y), -laneX(YORK, -y)];
    const [name, away] = [[LANES[1], york], [LANES[4], broadway], [LANES[6], greenwich]].map(([lane, at]) => [lane, Math.abs(x - at) / UNITS_PER_METRE]).sort((a, b) => a[1] - b[1])[0];
    const spot = away <= LANE_M || x < york || x > greenwich ? name : `between ${x < broadway ? `${LANES[1]} and ${LANES[4]}` : `${LANES[4]} and ${LANES[6]}`}`;
    return { side: Math.abs(depth) <= MIDDLE_Y ? 'middle' : depth < 0 ? 'your side' : 'enemy side', spot };
}

/** "York (enemy side)", "between York and Broadway (middle)" or "your base" */
const words = ({ side, spot }) => (spot ? `${spot} (${side})` : side);

/* ---------- Who was where ---------- */

/**
 * Answers about places for one player, from the paths on the match clock (lib/replay.js). Everything is null or left out
 * when the match has no positions. named: Street Brawl has other maps, so there only distances are told.
 */
export function sceneOf(players, me, replay, named) {
    const placed = new Map(list(replay?.deaths).filter((d) => known(d.x) && known(d.y)).map((d) => [`${d.slot} ${d.at}`, d]));
    const spotOf = (slot, at) => placed.get(`${slot} ${at}`) ?? null;
    const alive = (o, at) => !o.deathLog.some((d) => d.at <= at && d.back > at);
    const place = (point) => (named && point ? words(placeName(point, me.team)) : null);

    /** The living players of a team around a point. sure: the positions of all of them are known. */
    function around(point, at, team) {
        const living = players.filter((o) => o.team === team && o !== me && alive(o, at));
        const far = living.map((o) => [o, placeAt(replay, o.slot, at)]).filter(([, p]) => p && !p.down).map(([o, p]) => [o, metres(p, point)]).sort((a, b) => a[1] - b[1]);
        return { living: living.length, sure: far.length === living.length, near: far.filter(([, m]) => m <= NEAR_M).map(([o]) => o), nearest: far[0]?.[1] ?? null };
    }

    /** One of the player's own deaths. */
    function death(d) {
        const by = players.find((o) => o.slot === d.by && o !== me);
        const point = spotOf(me.slot, d.at);
        const [mates, foes] = point ? [around(point, d.at, me.team), around(point, d.at, 1 - me.team)] : [];
        return {
            by, place: place(point), mates, foes,
            // Only when it is certain. With one teammate left, being alone is no choice.
            alone: Boolean(point) && mates.sure && mates.living > 1 && mates.nearest > ALONE_M && foes.near.length > 1,
            heroes: [...new Set([by, ...(foes?.near ?? []), ...(mates?.near ?? [])].filter(Boolean))]
        };
    }

    /** Where a fight was, and where the player was meanwhile. */
    function fight(f) {
        const fallen = players.flatMap((o) => o.deathLog.filter((d) => d.at >= f.from && d.at <= f.to).map((d) => ({ o, at: d.at, point: spotOf(o.slot, d.at) })));
        const points = fallen.map((d) => d.point).filter(Boolean);
        const middle = points.length ? { x: mean(points.map((p) => p.x)), y: mean(points.map((p) => p.y)) } : null;
        const wide = middle && points.some((p) => metres(p, middle) > 2 * FIGHT_M);
        const own = fallen.filter((d) => d.o === me);
        let you = 'your position is not known';
        if (own.length) you = 'you died in it';
        else if (!alive(me, f.from) && !alive(me, f.to)) you = 'you were already down';
        else if (points.length) {
            const away = fallen.filter((d) => d.point).map((d) => [placeAt(replay, me.slot, d.at), d.point]).filter(([p]) => p && !p.down).map(([p, q]) => metres(p, q));
            if (away.length) you = Math.min(...away) <= FIGHT_M ? (wide ? 'you were near one of them' : 'you were there') : `you were ${Math.round(Math.min(...away) / 10) * 10} m away`;
        }
        return { place: wide ? 'all over the map' : place(middle), you, heroes: [...new Set(fallen.map((d) => d.o))].filter((o) => o !== me) };
    }

    /** Shares of a player's life: how far forward, and without a teammate near. null when too little is known. */
    function time(o, from, to) {
        const track = replay?.tracks.get(o.slot);
        if (!track) return null;
        const mates = players.filter((m) => m.team === o.team && m !== o);
        const sides = {}, spots = {};
        let lived = 0, sure = 0, alone = 0;
        for (let at = from; at < to; at += STEP_S) {
            const p = placeAt(replay, o.slot, at);
            if (!p || p.down) continue;
            lived++;
            if (named) {
                const spot = placeName(p, o.team), name = words(spot);
                sides[spot.side] = (sides[spot.side] ?? 0) + 1;
                spots[name] = (spots[name] ?? 0) + 1;
            }
            const others = mates.filter((m) => alive(m, at)).map((m) => placeAt(replay, m.slot, at));
            if (others.length < 2 || others.some((q) => !q || q.down)) continue;
            sure++;
            if (others.every((q) => metres(p, q) > ALONE_M)) alone++;
        }
        if (lived * STEP_S < 30) return null;
        return { sides: Object.entries(sides).map(([side, n]) => [side, n / lived]), most: Object.entries(spots).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null, alone: sure > lived / 2 ? alone / sure : null };
    }

    return { known: Boolean(replay), place, spotOf, death, fight, time };
}

/* ---------- The record ---------- */

const heroNames = (all) => all.map((o) => o.hero).join(', ');

/** "4:08 to Abrams, York (your side), 2 enemies (Abrams, Lash) and no teammates within 25 m, nearest teammate 60 m, ..." */
function deathWords(scene, d, others) {
    const { by, place, mates, foes } = scene.death(d);
    const count = (group, one, many) => `${group.near.length || 'no'} ${group.near.length === 1 ? one : many}${group.near.length ? ` (${heroNames(group.near)})` : ''}${group.sure ? '' : ' that we know of'}`;
    return [
        `${clock(d.at)} ${by ? `to ${by.hero}` : 'without a known killer'}`, place,
        foes && `${count(foes, 'enemy', 'enemies')} and ${count(mates, 'teammate', 'teammates')} within ${NEAR_M} m`,
        mates && !mates.near.length && mates.nearest !== null && `nearest teammate ${Math.round(mates.nearest)} m`,
        mates && `${mates.living} of ${others} teammates alive`,
        d.back > d.at && `out for ${d.back - d.at} s`
    ].filter(Boolean).join(', ');
}

/**
 * The match in sections, in reading order. Each is { name, text, keep }: when the request gets too long,
 * the ones with the lowest keep go first. What the match does not have is named in the last one.
 * @param info the raw match_info, only for numbers that the dossier leaves out
 */
export function matchRecord(dossier, { info, scene }) {
    const { match, players, lanes, soulCurve, objectives, teams, before } = dossier;
    const me = players.find((o) => o.focus);
    const mates = players.filter((o) => o.team === me.team && o !== me);
    const foes = players.filter((o) => o.team !== me.team);
    const brawl = match.gameMode === 'Street Brawl';
    const bySlot = new Map(players.map((o) => [o.slot, o]));
    const sections = [], missing = [];
    const add = (name, keep, lines, absent) => {
        const text = lines.filter(Boolean).join('\n');
        if (text) sections.push({ name, keep, text });
        else if (absent) missing.push(absent);
    };
    const us = teams[me.team], them = teams[1 - me.team];
    const ranks = before?.rank?.onDay && us.averageRank && them.averageRank;

    add('MATCH', 10, [
        `${match.gameMode}, ${clock(match.durationS)}, your team ${us.won ? 'won' : 'lost'}. Your team against theirs: kills ${short(us.kills)} to ${short(them.kills)}${brawl ? `, rounds ${short(us.rounds)} to ${short(them.rounds)}` : `, souls ${short(us.souls)} to ${short(them.souls)}`}, hero damage ${short(us.heroDamage)} to ${short(them.heroDamage)}.`,
        ranks && `Average rank ${us.averageRank} against ${them.averageRank}.${me.rankOnDay?.name ? ` You were ${me.rankOnDay.name}.` : ''}`
    ]);

    const row = (o) => [
        o === me ? `${o.hero} (YOU)` : o.hero, ...(brawl ? [] : [LANES[o.lane] ?? '?']), [o.kills, o.deaths, o.assists].map(short).join('/'),
        ...(brawl ? [] : [short(o.souls), `${short(o.lastHits)}/${short(o.denies)}`]), short(o.heroDamage), ...(brawl ? [] : [short(o.objectiveDamage)]), short(o.healing), short(o.damageTaken)
    ].join(' | ');
    add('SCOREBOARD', 9, [
        ['hero', ...(brawl ? [] : ['lane']), 'kills/deaths/assists', ...(brawl ? [] : ['souls', 'last hits/denies']), 'hero damage', ...(brawl ? [] : ['objective damage']), 'healing', 'damage taken'].join(' | '),
        'Your team:', row(me), ...mates.map(row), 'Enemy team:', ...foes.map(row)
    ]);

    const lead = (value) => (me.team ? -value : value);
    add('LANES', 6, lanes.filter((l) => l.lead !== null).map((l) => {
        const side = (team) => heroNames(l.slots[team].map((slot) => bySlot.get(slot)));
        const kills = l.kills.every(known) ? `, kills there ${l.kills[me.team]} to ${l.kills[1 - me.team]}` : '';
        return `${l.name}${l.slots[me.team].includes(me.slot) ? ' (yours)' : ''} at ${clock(l.at)}: ${side(me.team)} against ${side(1 - me.team)}, ${signed(lead(l.lead))} souls for your team${kills}`;
    }), !brawl && 'lane results');
    add('SOUL LEAD OF YOUR TEAM', 7, soulCurve.length > 1 ? [soulCurve.slice(1).map((p) => `${clock(p.at)} ${signed(lead(p.lead))}`).join(', ')] : [], !brawl && 'the soul lead');

    const objective = (o) => `${OBJECTIVE_NAMES[o.kind]}${LANES[o.lane] ? ` ${LANES[o.lane]}` : ''}`;
    if (brawl) add('ROUNDS', 8, [list(match.rounds).map((r, i) => `round ${i + 1} ${r.winner === me.team ? 'won' : 'lost'} in ${clock(r.durationS)}`).join(', ')], 'the rounds');
    else add('OBJECTIVES', 8, [['Your team took', me.team], ['The enemy team took', 1 - me.team]].map(([start, team]) => {
        const taken = objectives.filter((o) => o.team === team);
        return `${start}: ${taken.map((o) => `${clock(o.at)} ${objective(o)}`).join(', ') || 'nothing'}`;
    }).concat(match.objectivesKnown ? [] : ['Some objectives are not recorded.']));

    if (match.deathLogComplete) {
        add('FIGHTS WITH THREE OR MORE DEATHS', 7, fightsOf(players).map((f) => {
            const { place, you } = scene.fight(f);
            return `${clock(f.from)} to ${clock(f.to)}${place ? `, ${place}` : ''}: your team lost ${f.lost[me.team]}, the enemy team ${f.lost[1 - me.team]}, ${you}`;
        }));
        add('YOUR DEATHS', 9, me.deathLog.length ? me.deathLog.map((d) => deathWords(scene, d, mates.length)) : ['none']);
        const kills = foes.flatMap((o) => o.deathLog.filter((d) => d.by === me.slot).map((d) => ({ at: d.at, o }))).sort((a, b) => a.at - b.at);
        add('YOUR KILLS', 6, [kills.map(({ at, o }) => { const where = scene.place(scene.spotOf(o.slot, at)); return `${clock(at)} ${o.hero}${where ? `, ${where}` : ''}`; }).join('; ') || 'none']);
    } else missing.push('a complete list of deaths');

    const life = scene.time(me, 0, match.durationS), others = mates.map((o) => scene.time(o, 0, match.durationS)?.alone).filter(known);
    add('WHERE YOU WERE WHILE ALIVE', 5, life ? [
        life.sides.length > 0 && life.sides.sort((a, b) => b[1] - a[1]).map(([side, part]) => `${side} ${pct(part, 0)}`).join(', '),
        life.alone !== null && `No teammate within ${ALONE_M} m ${pct(life.alone, 0)} of the time${others.length > 2 ? `, your teammates ${pct(mean(others), 0)} on average` : ''}.`
    ] : [], 'your positions');

    const stretch = list(me.trajectory?.intervals).filter((i) => i.to - i.from >= 60);
    add('YOUR MATCH IN STRETCHES', 6, stretch.length ? [
        ['from-to', ...(brawl ? [] : ['souls a minute']), 'hero damage', ...(brawl ? [] : ['objective damage']), 'damage taken', ...(brawl ? [] : ['lane creeps/jungle camps killed', 'mostly in'])].join(' | '),
        ...stretch.map((i) => [`${clock(i.from)}-${clock(i.to)}`, ...(brawl ? [] : [short(i.perMinute)]), short(i.heroDamage), ...(brawl ? [] : [short(i.objectiveDamage)]), short(i.damageTaken),
            ...(brawl ? [] : [`${short(i.creeps)}/${short(i.neutrals)}`, scene.time(me, i.from, i.to)?.most ?? '?'])].join(' | '))
    ] : [], 'numbers over time');

    const item = (i) => `${clock(i.at)} ${i.name}${i.tier ? ` (tier ${i.tier}${i.soldAt ? `, sold ${clock(i.soldAt)}` : ''})` : ''}`;
    add('YOUR ITEMS', 8, me.items.length ? [me.items.toSorted((a, b) => a.at - b.at).map(item).join(', ')] : [], 'your items');
    const points = [...Map.groupBy(me.abilities, (a) => a.name)].filter(([name]) => name);
    add('YOUR ABILITY POINTS', 4, [points.map(([name, all]) => `${name} ${all.map((a) => clock(a.at)).join(', ')}`).join('; ')]);
    const big = (o) => o.items.filter((i) => i.tier >= 3 && !i.soldAt).sort((a, b) => b.tier - a.tier || a.at - b.at).slice(0, 5).map((i) => `${i.name} ${clock(i.at)}`).join(', ');
    add('BIGGEST ITEMS OF THE OTHERS', 3, [['Your team', mates], ['Enemy team', foes]].flatMap(([side, group]) => {
        const rows = group.map((o) => [o.hero, big(o)]).filter(([, items]) => items);
        return rows.length ? [`${side}: ${rows.map(([hero, items]) => `${hero}: ${items}`).join('; ')}`] : [];
    }));

    const raw = list(info?.players).find((o) => o?.player_slot === me.slot), last = list(raw?.stats).at(-1) ?? {};
    const dealt = me.damageBreakdown, taken = foes.map((o) => [o, o.damageBreakdown?.byTarget.find((t) => t.slot === me.slot)?.damage]);
    const aim = players.map((o) => o.accuracy).filter(known);
    const custom = (name) => { const id = list(info?.custom_user_stats).find((s) => s?.name === name)?.id; return list(last.custom_user_stats).find((s) => s?.id === id)?.value; };
    const parries = [custom('Parry Success'), custom('Parry Miss')];
    add('YOUR DAMAGE', 6, [
        dealt && `Dealt by type: ${Object.entries(dealt.byType).sort((a, b) => b[1] - a[1]).map(([type, n]) => `${type.toLowerCase()} ${share(n, me.heroDamage)}`).join(', ')}. Dealt to: ${dealt.byTarget.map((t) => `${bySlot.get(t.slot)?.hero ?? '?'} ${short(t.damage)}`).join(', ')}.`,
        foes.every((o) => o.damageBreakdown) && `Taken from: ${taken.filter(([, n]) => n).sort((a, b) => b[1] - a[1]).map(([o, n]) => `${o.hero} ${short(n)}`).join(', ')}.`,
        known(me.accuracy) && `Bullets that hit: ${pct(me.accuracy, 0)}${aim.length === players.length ? `, all players ${pct(mean(aim), 0)} on average` : ''}.${last.hero_bullets_hit > 0 && known(last.hero_bullets_hit_crit) ? ` Headshots: ${share(last.hero_bullets_hit_crit, last.hero_bullets_hit)} of the hits on heroes.` : ''}`,
        parries.some(known) && `Melee parries: ${short(parries[0] ?? 0)} landed, ${short(parries[1] ?? 0)} missed.`,
        last.teammate_healing > 0 && `Healing on teammates: ${short(last.teammate_healing)}.`
    ], 'your damage');

    const part = (o, key) => o.income[key] / sum(Object.values(o.income));
    const paid = mates.filter((o) => o.income);
    const buffs = (o) => sum(list(list(info?.players).find((r) => r?.player_slot === o.slot)?.power_up_buffs).filter((b) => b?.is_permanent).map((b) => list(b.pickup_times_s).length));
    if (!brawl) add('YOUR SOULS', 5, [
        me.income && `From ${Object.keys(me.income).filter((key) => part(me, key) >= 0.005).sort((a, b) => part(me, b) - part(me, a)).map((key) => `${key} ${pct(part(me, key), 0)}${paid.length === mates.length ? ` (teammates ${pct(mean(paid.map((o) => part(o, key))), 0)})` : ''}`).join(', ')}.`,
        last.gold_death_loss > 0 && `Lost by dying: ${short(last.gold_death_loss)}.`,
        Array.isArray(raw?.power_up_buffs) && `Permanent buffs picked up from the map: ${buffs(me)}, your teammates ${short(mean(mates.map(buffs)))} on average.`
    ], 'where your souls came from');

    if (missing.length) sections.push({ name: 'NOT RECORDED IN THIS MATCH', keep: 10, text: missing.join(', ') });
    return sections;
}

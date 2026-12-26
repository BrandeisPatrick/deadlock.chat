/**
 * Turns raw match metadata (over 1 MB) into the compact record the app stores and shows.
 * Pure functions, shared by the browser, the serverless AI endpoint and the tests.
 */

import { analyzeTrajectories } from './trajectory.js';
import { heroDamageBreakdown } from './damage.js';

export const LANES = { 1: 'York', 3: 'Old lane', 4: 'Broadway', 6: 'Greenwich' };
export const STREET_BRAWL = 4;
/** Laning phase ends around here; lane results are read from the sample at 9:00. */
const LANE_PHASE_S = 540;

const OBJECTIVES = [
    ['patron', null], ['guardian', 1], ['guardian', 3], ['guardian', 4], ['guardian', 6],
    ['walker', 1], ['walker', 3], ['walker', 4], ['walker', 6],
    ['patron-shield', null], ['shrine', null], ['shrine', null],
    ['base-guardian', 1], ['base-guardian', 3], ['base-guardian', 4], ['base-guardian', 6]
];
export const OBJECTIVE_NAMES = {
    guardian: 'Guardian', walker: 'Walker', 'base-guardian': 'Base Guardians', shrine: 'Shrine',
    'patron-shield': 'Patron (first form)', patron: 'Patron', midboss: 'Mid Boss'
};

// Valve's EGoldSource: 1 players, 2 lane creeps, 3 neutrals, 4 bosses, 5 treasure, 6 assists, 12 breakables.
const INCOME = { 1: 'kills', 2: 'lane', 3: 'jungle', 4: 'objectives', 5: 'urn', 6: 'kills', 12: 'crates' };
const list = (rows) => Array.isArray(rows) ? rows : [];
const unsigned = (value) => Number.isSafeInteger(value) && value >= 0;
const isTeam = (value) => value === 0 || value === 1;

/** Shares of income need a complete denominator. A missing source would inflate the other shares. */
function incomeBreakdown(sources) {
    if (!Array.isArray(sources) || !sources.length) return null;
    const income = { kills: 0, lane: 0, jungle: 0, objectives: 0, urn: 0, crates: 0, other: 0 };
    for (const row of sources) {
        if (!unsigned(row?.source) || (row.gold == null && row.gold_orbs == null)) return null;
        const gold = row.gold ?? 0, orbs = row.gold_orbs ?? 0;
        if (!unsigned(gold) || !unsigned(orbs)) return null;
        income[INCOME[row.source] ?? 'other'] += gold + orbs;
    }
    return income;
}

/** Keep attributable events in the timeline, but withhold both totals if a row is unusable. */
function objectiveLog(m) {
    let objectivesKnown = Array.isArray(m.objectives) && Array.isArray(m.mid_boss);
    const objectives = [];
    for (const row of list(m.objectives)) {
        const at = row?.destroyed_time_s;
        if (at === 0) continue; // The structure was still standing.
        const id = row?.team_objective_id;
        if (!unsigned(at) || !unsigned(id) || !OBJECTIVES[id] || !isTeam(row.team)) {
            objectivesKnown = false;
            continue;
        }
        const [kind, lane] = OBJECTIVES[id];
        objectives.push({ at, team: 1 - row.team, kind, lane });
    }
    for (const row of list(m.mid_boss)) {
        const at = row?.destroyed_time_s;
        const team = row?.team_claimed ?? row?.team_killed;
        if (!unsigned(at) || at === 0 || !isTeam(team)) {
            objectivesKnown = false;
            continue;
        }
        objectives.push({ at, team, kind: 'midboss', lane: null });
    }
    return { objectivesKnown, objectives: objectives.sort((a, b) => a.at - b.at) };
}

function normalizePlayer(p, trajectory) {
    const stats = list(p.stats).filter((s) => s && typeof s === 'object');
    const last = stats.at(-1) ?? {};
    const items = list(p.items).filter((i) => unsigned(i?.item_id) && i.item_id > 0 && unsigned(i.game_time_s));
    const shots = Number.isFinite(last.shots_hit) && Number.isFinite(last.shots_missed) ? last.shots_hit + last.shots_missed : null;
    return {
        slot: p.player_slot,
        accountId: p.account_id,
        team: p.team,
        heroId: p.hero_id,
        lane: p.assigned_lane,
        kills: p.kills ?? null,
        deaths: p.deaths ?? null,
        assists: p.assists ?? null,
        souls: p.net_worth ?? null,
        lastHits: p.last_hits ?? null,
        denies: p.denies ?? null,
        level: p.level ?? null,
        mvp: p.mvp_rank ?? null,
        abandonedAt: p.abandon_match_time_s || null,
        // Badge the player entered a ranked match with. Missing in other modes and while the rank is being placed.
        rankOnDay: p.player_rank_data?.initial_display_rank || null,
        // The game counts the match neither as a win nor as a loss for this player, usually because a teammate left.
        notScored: p.player_match_outcome === 5,
        heroDamage: last.player_damage ?? null,
        damageTaken: last.player_damage_taken ?? null,
        objectiveDamage: last.boss_damage ?? null,
        healing: last.player_healing ?? null,
        accuracy: shots ? last.shots_hit / shots : null,
        income: incomeBreakdown(last.gold_sources),
        // Every shop purchase and ability point, in order. component: used up by a later item.
        purchasesKnown: Array.isArray(p.items) && items.length === p.items.length,
        purchases: items.map((i) => ({
            id: i.item_id, at: i.game_time_s, soldAt: unsigned(i.sold_time_s) && i.sold_time_s > 0 ? i.sold_time_s : null,
            component: Boolean(i.flags & 1), upgrade: Boolean(i.upgrade_id)
        })).sort((a, b) => a.at - b.at),
        // Use the same event clock and credited enemy as the death picker, even without a path.
        deathLog: (trajectory?.deaths ?? []).map(({ at, by }) => ({ at, by })),
        trajectory: trajectory ?? null,
        // Samples every 3 to 5 minutes: [seconds, souls, kills, deaths, hero damage, objective damage]
        samples: stats.map((s) => [s.time_stamp_s, s.net_worth ?? null, s.kills ?? null, s.deaths ?? null, s.player_damage ?? null, s.boss_damage ?? null])
    };
}

export function normalizeMeta(raw) {
    const m = raw?.match_info;
    if (!m || !Array.isArray(m.players) || !m.players.length) throw new Error('This match has no player data yet.');
    const tracks = analyzeTrajectories(m);
    const rounds = list(m.street_brawl_rounds);
    return {
        matchId: m.match_id,
        startMs: (m.start_time ?? 0) * 1000,
        durationS: m.duration_s ?? 0,
        winner: isTeam(m.winning_team) ? m.winning_team : null,
        matchMode: m.match_mode,
        gameMode: m.game_mode,
        notScored: Boolean(m.not_scored),
        // Street Brawl only: rounds in order, [{ winner, durationS }]
        rounds: m.game_mode === STREET_BRAWL && rounds.length && rounds.every((r) => isTeam(r?.winning_team) && unsigned(r.round_duration_s))
            ? rounds.map((r) => ({ winner: r.winning_team, durationS: r.round_duration_s })) : null,
        // Team averages; the game stopped sending them on 2026-07-30
        badges: [m.average_badge_team0 || null, m.average_badge_team1 || null],
        bans: raw.banned_hero_ids ?? [],
        players: m.players.map((p) => ({
            ...normalizePlayer(p, tracks.get(p.player_slot)), damageBreakdown: heroDamageBreakdown(m, p)
        }))
            .sort((a, b) => a.team - b.team || a.lane - b.lane || a.slot - b.slot),
        ...objectiveLog(m)
    };
}

/** Souls of one player at a moment, interpolated between samples. */
export function soulsAt(player, seconds) {
    let [t0, v0] = [0, 0];
    for (const [t, souls] of player.samples) {
        if (!Number.isFinite(t) || !Number.isFinite(souls)) continue;
        if (t >= seconds) return t === t0 ? souls : v0 + ((souls - v0) * (seconds - t0)) / (t - t0);
        [t0, v0] = [t, souls];
    }
    return v0;
}

/** Team soul totals over time: [{ at, souls: [team 1, team 2], lead }]. lead > 0 favours team 1. */
export function soulCurve(match) {
    const times = [...new Set(match.players.flatMap((p) => p.samples.map((s) => s[0])))].filter(Number.isFinite).sort((a, b) => a - b);
    return [0, ...times].map((at) => {
        const souls = [0, 1].map((team) => match.players.filter((p) => p.team === team).reduce((sum, p) => sum + soulsAt(p, at), 0));
        return { at, souls: souls.map(Math.round), lead: Math.round(souls[0] - souls[1]) };
    });
}

/** Lane results at the end of the laning phase, or at the end of a shorter match. */
export function laneResults(match, at = LANE_PHASE_S) {
    const time = Math.min(at, match.durationS || at);
    const lanes = [...new Set(match.players.map((p) => p.lane))].sort((a, b) => a - b);
    return lanes.map((lane) => {
        const sides = [0, 1].map((team) => match.players.filter((p) => p.lane === lane && p.team === team));
        const souls = sides.map((side) => Math.round(side.reduce((sum, p) => sum + soulsAt(p, time), 0)));
        // Uneven lanes are compared per player, scaled back to a two-player lane.
        const lead = sides[0].length && sides[1].length ? Math.round((souls[0] / sides[0].length - souls[1] / sides[1].length) * 2) : null;
        const slots = new Set(sides.flat().map((p) => p.slot));
        const kills = [0, 1].map((team) => sides[1 - team].reduce((sum, p) => sum + p.deathLog.filter((d) => d.at <= time && slots.has(d.by)).length, 0));
        return { lane, name: LANES[lane] ?? `Lane ${lane}`, at: time, players: sides, souls, lead, kills };
    });
}

/** kills.get(killerSlot)?.get(victimSlot) -> number of kills */
export function killMatrix(match) {
    const kills = new Map();
    for (const victim of match.players) {
        for (const { by } of victim.deathLog) {
            if (by === null) continue;
            if (!kills.has(by)) kills.set(by, new Map());
            kills.get(by).set(victim.slot, (kills.get(by).get(victim.slot) ?? 0) + 1);
        }
    }
    return kills;
}

/** Largest soul-lead changes between two samples, biggest first. team = side that gained. */
export function swings(curve, count = 3) {
    return curve.slice(1)
        .map((point, i) => ({ from: curve[i].at, to: point.at, change: point.lead - curve[i].lead, leadAfter: point.lead }))
        .filter((s) => s.change !== 0)
        .map((s) => ({ ...s, team: s.change > 0 ? 0 : 1, change: Math.abs(s.change) }))
        .sort((a, b) => b.change - a.change)
        .slice(0, count);
}

/** Fights: at least three deaths, each within 12 seconds of the previous one. */
export function teamFights(match) {
    const deaths = match.players.flatMap((p) => p.deathLog.map((d) => ({ at: d.at, team: p.team, slot: p.slot, by: d.by }))).sort((a, b) => a.at - b.at);
    const fights = [];
    let group = [];
    const flush = () => {
        if (group.length >= 3) {
            const lost = [0, 1].map((team) => group.filter((d) => d.team === team).length);
            fights.push({ from: group[0].at, to: group.at(-1).at, lost, winner: lost[0] === lost[1] ? null : lost[0] < lost[1] ? 0 : 1 });
        }
        group = [];
    };
    for (const death of deaths) {
        if (group.length && death.at - group.at(-1).at > 12) flush();
        group.push(death);
    }
    flush();
    return fights;
}

/** Shop items a player bought, without seasonal extras. */
const shopItems = (player, itemOf) => player.purchases.map((purchase) => ({ ...purchase, item: itemOf(purchase.id) })).filter((p) => p.item?.shopable);

/** The ones that were kept or sold. */
export const builtItems = (player, itemOf) => shopItems(player, itemOf).filter((p) => !p.component);
/** The ones used up by a bigger item bought later. */
export const componentItems = (player, itemOf) => shopItems(player, itemOf).filter((p) => p.component);

/** Order in which abilities were unlocked and upgraded: [{ id, at, upgrade }]. */
export function abilityOrder(player, hero, itemOf = () => null) {
    const known = new Set((hero.abilities ?? []).map((a) => a.id));
    return player.purchases.filter((p) => known.has(p.id) || itemOf(p.id)?.type === 'ability').map(({ id, at, upgrade }) => ({ id, at, upgrade }));
}

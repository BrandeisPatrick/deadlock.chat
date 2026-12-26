/**
 * Decides which matchup numbers are worth showing as advice. Pure functions.
 */
import { logit, shrink, sigmoid } from '../lib/stats.js';

/** Effects below 0.3 points are not worth naming, however sure they are. */
const NAMEABLE = 0.003;

export const isClear = (row) => Math.abs(row.edge) > row.edgeMargin;
/** Enough matches to say that the effect is under half a point either way. */
export const isEven = (row) => !isClear(row) && Math.abs(row.edge) + row.edgeMargin < 0.005;

/** Largest effects in one direction, without the ones that chance alone could explain. */
export function standouts(rows, sign, count = 5) {
    return rows.filter((row) => Math.sign(row.edge) === sign && isClear(row))
        .sort((a, b) => sign * (b.edge - a.edge))
        .slice(0, count);
}

/*
 * Item thresholds, checked on 24 matchups split into two halves of 15 days (December 2026).
 * Ranking raw differences is noise: the top 8 items per matchup averaged +3.7 points in
 * one half and 0.0 in the other. With the rules below, on 16 other matchups, items
 * picked in one half were better again in the other half 38 times out of 44, by 0.8
 * points on average where 0.6 were shown.
 */
export const ITEM_MIN_MATCHES = 1000;
const ITEM_MIN_Z = 3;
const ITEM_PRIOR = 25000;
const ITEM_MIN_ROWS = 20;

/** Weighted least-squares line through [{ x, y, weight }]. Returns x => y. */
function fitLine(points) {
    const total = points.reduce((sum, p) => sum + p.weight, 0);
    const mean = (key) => points.reduce((sum, p) => sum + p.weight * p[key], 0) / total;
    const [mx, my] = [mean('x'), mean('y')];
    const spread = points.reduce((sum, p) => sum + p.weight * (p.x - mx) ** 2, 0);
    const slope = spread ? points.reduce((sum, p) => sum + p.weight * (p.x - mx) * (p.y - my), 0) / spread : 0;
    return (x) => my + slope * (x - mx);
}

/**
 * Items that do better than expected against one enemy, best first; null when there are too few matches to judge.
 *
 * A strong enemy lowers the win rate of every item, but late items less: by the time
 * they are bought the match is half decided. Without allowing for that, every late item
 * looks like a counter to every strong hero. So each item is compared with its usual
 * win rate moved by what this enemy does to all items bought around the same time.
 */
export function itemLifts(usualRows, versusRows, isItem) {
    const usual = new Map((usualRows ?? []).map((r) => [r.item_id, r]));
    const rows = (versusRows ?? [])
        .filter((r) => r.matches >= ITEM_MIN_MATCHES && usual.get(r.item_id)?.matches >= ITEM_MIN_MATCHES && isItem(r.item_id))
        .map((r) => {
            const base = usual.get(r.item_id);
            return { itemId: r.item_id, matches: r.matches, rate: r.wins / r.matches, usual: base.wins / base.matches, usualTime: base.avg_buy_time_s, boughtAt: r.avg_buy_time_s };
        });
    if (rows.length < ITEM_MIN_ROWS) return null;
    const shiftAt = fitLine(rows.map((r) => ({ x: r.usualTime, y: logit(r.rate) - logit(r.usual), weight: r.matches })));
    return rows
        .map((r) => {
            const expected = sigmoid(logit(r.usual) + shiftAt(r.usualTime));
            const gap = r.rate - expected;
            return { ...r, expected, lift: shrink(gap, r.matches, ITEM_PRIOR), z: gap / Math.sqrt((r.rate * (1 - r.rate)) / r.matches) };
        })
        .filter((r) => r.z > ITEM_MIN_Z && r.lift >= NAMEABLE)
        .sort((a, b) => b.lift - a.lift);
}

/** Splits a draft estimate into parts that add up to its distance from 50%. */
export function partsInPoints({ chance, logOdds, parts }) {
    // Near 50% one unit of log-odds is a quarter of the win chance.
    const scale = Math.abs(logOdds) > 1e-6 ? (chance - 0.5) / logOdds : 0.25;
    return { heroes: parts.heroes * scale, counters: parts.counters * scale, synergy: parts.synergy * scale };
}

/** Up to two heroes that a value is largest for: [heroId, ...]. */
function strongest(heroIds, value) {
    return heroIds.map((id) => ({ id, value: value(id) }))
        .filter((x) => x.value >= NAMEABLE)
        .sort((a, b) => b.value - a.value)
        .slice(0, 2)
        .map((x) => x.id);
}

/**
 * Why a hero is suggested, biggest effect first:
 * [{ kind: 'strength', rate } | { kind: 'against' | 'with', heroes: [id] }], at most two.
 */
export function suggestionReasons(model, suggestion, allies, enemies) {
    const { heroId, counters, synergy } = suggestion;
    const rate = model.rates.get(heroId);
    const against = strongest(enemies, (enemy) => model.edge(heroId, enemy));
    const mates = strongest(allies, (ally) => model.bond(heroId, ally));
    return [
        { kind: 'strength', rate, size: logit(rate) / 4 },
        ...(against.length ? [{ kind: 'against', heroes: against, size: counters }] : []),
        ...(mates.length ? [{ kind: 'with', heroes: mates, size: synergy }] : [])
    ].filter((reason) => reason.size > 0).sort((a, b) => b.size - a.size).slice(0, 2);
}

/**
 * Heroes whose matchups cost your team the most win chance, worst first.
 * Only matchup effects count here, not how strong the hero is in general.
 */
export function threats(model, team, candidates) {
    return candidates
        .map((heroId) => ({
            heroId,
            cost: team.reduce((sum, mine) => sum + model.edge(heroId, mine), 0),
            victims: strongest(team, (mine) => model.edge(heroId, mine))
        }))
        .filter((t) => t.cost >= NAMEABLE)
        .sort((a, b) => b.cost - a.cost);
}

/** Median matches behind one matchup, to warn when filters leave too few. */
export function typicalSample(counters) {
    const counts = (counters ?? []).map((r) => r.matches_played).sort((a, b) => a - b);
    return counts.length ? counts[counts.length >> 1] : 0;
}

/** Below this the prior outweighs the data, so matchups and teamwork hardly count in the estimate. */
export const THIN_SAMPLE = 10000;

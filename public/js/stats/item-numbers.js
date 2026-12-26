/** Item statistics worked out from /analytics/item-stats rows. Pure functions. */
import { LOW_SAMPLE, margin } from '../lib/stats.js';

/** Tier 5 items have no shop price; they show up in a handful of matches and are left out. */
export const TIERS = [1, 2, 3, 4];
/** On one hero, items bought less often than this are somebody's experiment and hidden at first. */
export const RARE_SHARE = 0.05;
/** An item is part of the typical order when at least this share of the hero's players buys it. */
export const COMMON_SHARE = 0.2;

export const PHASES = [
    { key: 'early', label: 'Early', note: 'before 10:00', until: 600 },
    { key: 'middle', label: 'Middle', note: '10:00 to 25:00', until: 1500 },
    { key: 'late', label: 'Late', note: 'after 25:00', until: Infinity }
];

/** Win rate of all purchases of a tier: Map of tier -> ratio. */
export function tierAverages(rows, info) {
    return new Map(TIERS.map((tier) => {
        const same = rows.filter((r) => info(r.item_id)?.tier === tier);
        const matches = same.reduce((total, r) => total + r.matches, 0);
        return [tier, matches ? same.reduce((total, r) => total + r.wins, 0) / matches : null];
    }));
}

/**
 * One entry per shop item. info(id) gives the item record, or undefined when it is not sold in the shop.
 * players: matches played by the people counted (one hero's matches, or everybody's), null when unknown.
 */
export function itemNumbers(rows, info, players) {
    const averages = tierAverages(rows, info);
    return rows.filter((r) => r.matches > 0 && TIERS.includes(info(r.item_id)?.tier)).map((r) => {
        const { name, tier, slot, cost, active } = info(r.item_id);
        const rate = r.wins / r.matches;
        const share = players ? Math.min(1, r.matches / players) : null;
        return {
            id: r.item_id, name, tier, slot, cost, active,
            matches: r.matches,
            rate,
            margin: margin(rate, r.matches),
            few: r.matches < LOW_SAMPLE,
            tierRate: averages.get(tier),
            edge: rate - averages.get(tier),
            share,
            buyTime: r.avg_buy_time_s,
            buyPoint: r.avg_buy_time_relative / 100,
            // The API counts an item as sold when it is built into a better one too.
            gone: (r.sold ?? 0) / r.matches,
            goneTime: r.sold ? r.avg_sell_time_s : null
        };
    });
}

/** Commonly bought items in the order they are bought, split into three parts of the match. */
export function typicalOrder(entries) {
    const common = entries.filter((e) => e.share >= COMMON_SHARE).sort((a, b) => a.buyTime - b.buyTime);
    return PHASES.map((phase, i) => ({
        ...phase,
        items: common.filter((e) => e.buyTime < phase.until && e.buyTime >= (PHASES[i - 1]?.until ?? 0))
    }));
}

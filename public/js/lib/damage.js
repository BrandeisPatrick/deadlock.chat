/**
 * The damage matrix includes both category totals and individual sources.
 * Adding both counts the same damage twice. Some series also start late, so
 * use only final cumulative counts, never movement indices or event times.
 */
const CATEGORIES = new Set(['Bullet', 'Melee', 'Ability', 'Misc']);
const list = (rows) => Array.isArray(rows) ? rows : [];

export function heroDamageBreakdown(info, player) {
    const expected = list(player.stats).at(-1)?.player_damage;
    if (!Number.isSafeInteger(expected) || expected <= 0 || ![0, 1].includes(player.team)) return null;
    const matrix = info.damage_matrix;
    const details = matrix?.source_details;
    const times = list(matrix?.sample_time_s);
    if (!details || !times.length || times.at(-1) !== info.duration_s) return null;
    const dealers = list(matrix.damage_dealers).filter((d) => d?.dealer_player_slot === player.player_slot);
    if (dealers.length !== 1) return null;
    const opponents = new Set(info.players.filter((p) => p.team === 1 - player.team).map((p) => p.player_slot));
    const byType = {}, targets = new Map();
    let total = 0;
    for (const source of list(dealers[0].damage_sources)) {
        const i = source?.source_details_index;
        const category = details.source_name?.[i];
        // Stat type 0 is damage. Other rows include healing and mitigation.
        if (!Number.isSafeInteger(i) || details.stat_type?.[i] !== 0 || !CATEGORIES.has(category)) continue;
        for (const row of list(source.damage_to_players)) {
            const slot = row?.target_player_slot;
            if (!slot || !opponents.has(slot)) continue;
            const series = list(row.damage);
            if (!series.length) continue;
            const amount = series.at(-1);
            if (!Number.isSafeInteger(amount) || amount < 0 || series.length > times.length) return null;
            if (!amount) continue;
            total += amount;
            byType[category] = (byType[category] ?? 0) + amount;
            targets.set(slot, (targets.get(slot) ?? 0) + amount);
        }
    }
    if (total !== expected) return null;
    const byTarget = [...targets].map(([slot, damage]) => ({ slot, damage })).sort((a, b) => b.damage - a.damage);
    return { byType, byTarget };
}

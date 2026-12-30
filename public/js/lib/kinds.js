/** What kind of hero somebody is, from what all players make on them. Pure functions, shared by the page and the coach Worker. */

/** The kinds that a card can name, in this order. */
export const KIND_NAMES = { carry: 'Carry', tank: 'Tank', support: 'Support', easy: 'Easy', hard: 'Hard to learn' };

/** Healing and shields for teammates in a match. Below it nobody has more than 800, above it nobody less than 2,000 (December 30, 2026). */
const SUPPORTS = 1000;
/** Of the heroes that are no supports, the share with the most souls; and of all heroes, the share that takes the most damage. */
const CARRIES = 1 / 3, TANKS = 1 / 5;

/** What it reads of the averages of all players. */
export const KIND_METRICS = ['teammate_healing', 'teammate_barriering', 'net_worth_per_min', 'player_damage_taken_per_min'];

const most = (rows, share, value) => new Set(rows.filter((row) => Number.isFinite(value(row))).sort((a, b) => value(b) - value(a)).slice(0, Math.round(rows.length * share)).map((row) => row.bucket));

/**
 * The kinds of every hero that can be played, as a Map of hero id -> keys of KIND_NAMES.
 * heroes: from public/data. rows: /analytics/player-stats/metrics?bucket=hero; without them the kinds saved with the heroes stand in.
 */
export function heroKinds(heroes, rows) {
    const playable = new Map(heroes.filter((hero) => hero.playable).map((hero) => [hero.id, hero]));
    const known = (Array.isArray(rows) ? rows : []).filter((row) => playable.has(row?.bucket));
    const helps = (row) => (row.teammate_healing?.avg ?? 0) + (row.teammate_barriering?.avg ?? 0) >= SUPPORTS;
    const supports = new Set(known.filter(helps).map((row) => row.bucket));
    const carries = most(known.filter((row) => !helps(row)), CARRIES, (row) => row.net_worth_per_min?.avg);
    const tanks = most(known, TANKS, (row) => row.player_damage_taken_per_min?.avg);
    const is = (kind, found, { id, kinds }) => (known.length ? found.has(id) : kinds?.includes(kind)) && kind;
    return new Map([...playable.values()].map((hero) => [hero.id, [
        is('carry', carries, hero), is('tank', tanks, hero), is('support', supports, hero), hero.complexity === 1 && 'easy', hero.complexity >= 3 && 'hard'
    ].filter(Boolean)]));
}

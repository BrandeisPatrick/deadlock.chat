/** How somebody plays, from their match history. Pure functions, shared by the page and the coach Worker, so that both show the same card. */
import { byHero, summarize } from './history.js';
import { isStandard, letter, LOOKBACK } from './tiers.js';

/** Averages of all players per hero, from /analytics/player-stats/metrics?bucket=hero: a Map of hero id -> { souls (a minute), kills, deaths, assists }. */
export function heroAverages(rows) {
    return new Map((Array.isArray(rows) ? rows : []).map((row) => [row?.bucket, { souls: row?.net_worth_per_min?.avg, kills: row?.kills?.avg, deaths: row?.deaths?.avg, assists: row?.assists?.avg }])
        .filter(([, average]) => Object.values(average).every((n) => n > 0)));
}

/** Some matches of a player beside what all players make on the same heroes. usual is null when that is not known. */
export function compare(matches, averages) {
    const usualOf = matches.filter((m) => averages.has(m.heroId));
    const mean = (key, weight) => usualOf.reduce((sum, m) => sum + averages.get(m.heroId)[key] * weight(m), 0) / usualOf.reduce((sum, m) => sum + weight(m), 0);
    return { ...summarize(matches), usual: usualOf.length ? { souls: mean('souls', (m) => m.durationS), kills: mean('kills', () => 1), deaths: mean('deaths', () => 1), assists: mean('assists', () => 1) } : null };
}

/**
 * How somebody plays, from their last 20 Standard matches. Thresholds from 199 players of real matches on December 29, 2026,
 * of all ranks, each against the average of the heroes they played. In brackets the share of players above (or below) it:
 * souls a minute 1.10 times the average (16%; median 1.03, top tenth 1.11), kills and assists 1.20 (15%; median 1.00, 1.26),
 * deaths 1.20 (18%; median 0.93, 1.28) and 0.70 (15%; lowest tenth 0.67), 14 of 20 matches on one hero (15%; median 8),
 * at most 3 matches on the hero in the picture (13%; median 18), three losses in a row (9%).
 */
export const STYLE = { souls: 1.1, fights: 1.2, deaths: 1.2, careful: 0.7, main: 0.7, fresh: 3, losses: -3, least: 10 };

/**
 * What somebody is good and bad at. For each trait the field of /analytics/player-stats/metrics and what the lowest tenth, the
 * lowest quarter, the middle, the top quarter and the top tenth of players make, as a multiple of the average on the heroes they
 * played. From the last 50 matches of 209 players of real matches of all ranks, on December 30, 2026.
 *
 * Only what stays with a player is here. In brackets how close two stretches of 50 matches of the same player are (155 players;
 * 1 is the same, 0 is chance). Left out because it is chance or nearly: a worst enemy hero (0.00), playing on after a loss (0.09),
 * a main hero (0.23), long against short matches (0.24).
 */
export const TRAITS = {
    aim: { field: 'accuracy', cuts: [0.852, 0.926, 1.003, 1.074, 1.124] }, // 0.92
    damage: { field: 'player_damage_per_min', cuts: [0.73, 0.86, 0.98, 1.12, 1.23] }, // 0.72
    farm: { field: 'net_worth_per_min', cuts: [0.869, 0.945, 1.004, 1.051, 1.095] }, // 0.70
    objectives: { field: 'boss_damage_per_min', cuts: [0.54, 0.7, 0.97, 1.25, 1.48] }, // 0.84
    survival: { field: 'deaths', cuts: [0.76, 0.87, 1, 1.17, 1.41], fewer: true }, // 0.82
    denies: { field: 'denies', cuts: [0.22, 0.51, 0.82, 1.3, 1.79] } // 0.84
};
export const TRAIT_NAMES = { aim: 'Aim', damage: 'Damage', farm: 'Farming', objectives: 'Objectives', survival: 'Survival', denies: 'Denies' };
const TRAIT_MATCHES = 50, PLACES = [10, 25, 50, 75, 90];

/** The fields of a row of /analytics/player-stats/metrics that are used here. */
export const METRICS = [...new Set(['net_worth_per_min', 'kills', 'deaths', 'assists', ...Object.values(TRAITS).map(({ field }) => field)])];

/** The matches the traits are about, as { from, to } match ids for min_match_id and max_match_id, or null when there are too few. */
export function traitSpan(history) {
    const ids = history.filter(isStandard).slice(0, TRAIT_MATCHES).map((m) => m.matchId);
    return ids.length < STYLE.least ? null : { from: Math.min(...ids), to: Math.max(...ids) };
}

/** Where a value stands among all players, from 0 to 100, in a straight line between the known cuts. */
function placeOf(value, cuts) {
    const above = cuts.findIndex((cut) => value < cut);
    if (above === 0) return (value / cuts[0]) * PLACES[0];
    if (above < 0) return Math.min(99, PLACES.at(-1) + (value / cuts.at(-1) - 1) * 20);
    return PLACES[above - 1] + ((value - cuts[above - 1]) / (cuts[above] - cuts[above - 1])) * (PLACES[above] - PLACES[above - 1]);
}

/** The letter of a trait: S is the top tenth, A the top quarter, B the top half, C the next quarter, D the bottom quarter. */
export const traitTier = ({ place }) => letter(place, [90, 75, 50, 25]);

/** The lowest trait, or null when nothing is below the middle. */
export const weakest = (traits) => traits.filter(({ place }) => place < 50).sort((a, b) => a.place - b.place)[0] ?? null;

/** The highest trait, or null when nothing is in the top quarter. */
export const strongest = (traits) => traits.filter(({ place }) => place >= 75).sort((a, b) => b.place - a.place)[0] ?? null;

/**
 * The traits of a player as [{ key, place, value }], empty when too little is known.
 * own: rows of /analytics/player-stats/metrics?bucket=hero of the player in traitSpan(history); all: the same of everybody.
 */
export function traitsOf(history, own, all) {
    const played = byHero(history.filter(isStandard).slice(0, TRAIT_MATCHES)), byId = (rows) => new Map((Array.isArray(rows) ? rows : []).map((row) => [row?.bucket, row]));
    const mine = byId(own), usual = byId(all);
    return Object.entries(TRAITS).flatMap(([key, { field, cuts, fewer }]) => {
        let sum = 0, expected = 0, count = 0;
        for (const { heroId, matches } of played) {
            const a = mine.get(heroId)?.[field]?.avg, b = usual.get(heroId)?.[field]?.avg;
            if (!Number.isFinite(a) || a < 0 || !(b > 0)) continue;
            sum += a * matches; expected += b * matches; count += matches;
        }
        if (count < STYLE.least) return [];
        return [{ key, place: Math.round(placeOf(fewer ? expected / sum : sum / expected, cuts)), value: Number((sum / count).toFixed(3)) }];
    });
}

/**
 * Facts and at most three tags about one player, or null without Standard matches.
 * history: normalised matches, newest first. heroId: the hero they play now, or null. nameOf(id): the name of a hero, or undefined.
 * traits: from traitsOf. With them, the tags leave out what a letter already says.
 */
export function styleOf(history, heroId, averages, nameOf, traits = []) {
    const standard = history.filter(isStandard);
    if (!standard.length) return null;
    const last = standard.slice(0, LOOKBACK), all = compare(last, averages), mains = byHero(last);
    const onHero = standard.filter((m) => m.heroId === heroId);
    const { usual } = all, enough = last.length >= STYLE.least, plain = enough && usual && !traits.length, main = nameOf(mains[0].heroId);
    const tags = [
        plain && all.soulsPerMin >= STYLE.souls * usual.souls && 'Farms heavily',
        enough && usual && all.kills + all.assists >= STYLE.fights * (usual.kills + usual.assists) && 'Fights a lot',
        plain && all.deaths >= STYLE.deaths * usual.deaths && 'Dies often',
        plain && all.deaths <= STYLE.careful * usual.deaths && 'Hard to kill',
        enough && main && mains[0].matches >= STYLE.main * last.length && `Mostly plays ${main}`,
        enough && heroId && onHero.length <= STYLE.fresh && 'New to this hero',
        all.streak <= STYLE.losses && 'On a losing streak'
    ].filter(Boolean).slice(0, 3);
    return { tags, traits, all, mains: mains.slice(0, 3), onHero: onHero.length > 2 ? compare(onHero.slice(0, LOOKBACK), averages) : null };
}

/** Kills, deaths and assists a match, as "7.0/4.0/9.0". */
export const score = ({ kills, deaths, assists }) => [kills, deaths, assists].map((n) => n.toFixed(1)).join('/');

const rounded = (n, digits = 0) => (Number.isFinite(n) ? Number(n.toFixed(digits)) : null);

/** A style as the numbers on a player card. null is what is not known; without a style there are 0 matches. */
export function styleNumbers(style) {
    const all = style?.all, usual = all?.usual;
    return {
        tags: style?.tags ?? [], traits: style?.traits ?? [], matches: all?.matches ?? 0, winRate: Number.isFinite(all?.winRate) ? all.winRate : null, kda: all ? score(all) : null,
        soulsPerMin: rounded(all?.soulsPerMin), usualSouls: rounded(usual?.souls),
        fights: rounded(all?.kills + all?.assists, 1), usualFights: rounded(usual?.kills + usual?.assists, 1),
        deaths: rounded(all?.deaths, 1), usualDeaths: rounded(usual?.deaths, 1)
    };
}

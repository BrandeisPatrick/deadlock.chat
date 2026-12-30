/** Letters S to D. A match is measured against the player's own earlier matches; heroes and items against each other. Pure functions. */
import { kda } from './history.js';

/** A match is compared with this many of the player's matches on the same hero before it. */
export const LOOKBACK = 20;
/** With fewer earlier matches than this there is no letter. */
export const ENOUGH = 5;

export const OWN_RULE = `S beats at least 9 in 10 of those matches, A at least 7 in 10. B is a usual game, C beats fewer than 3 in 10 and D fewer than 1 in 10. A letter needs at least ${ENOUGH} earlier matches.`;
export const LIST_RULE = 'S is the top 10%, A the top 25%, B the top half, C the next quarter and D the bottom quarter.';

/** A place from 0 to 100 as a letter. The four numbers are where S, A, B and C begin. */
export const letter = (place, [s, a, b, c]) => (place >= s ? 'S' : place >= a ? 'A' : place >= b ? 'B' : place >= c ? 'C' : 'D');

/** Only Standard matches found by the game, ranked or not, are compared. */
export const isStandard = (m) => m.gameMode === 1 && [1, 4].includes(m.matchMode);

const perMinute = (value, seconds) => (Number.isFinite(value) && seconds > 0 ? value / (seconds / 60) : NaN);

/** The numbers that get letters, per minute where the length of a match matters. */
export function numbersOf({ kills, deaths, assists, souls, damage, objective, durationS }) {
    return {
        kda: [kills, deaths, assists].every(Number.isFinite) ? kda(kills, deaths, assists) : NaN,
        souls: perMinute(souls, durationS),
        damage: perMinute(damage, durationS),
        objective: perMinute(objective, durationS)
    };
}

/** The player's last matches on a hero before a moment, newest first. history: normalised matches, newest first. */
export function earlier(history, { heroId, matchId, startMs }) {
    const found = [];
    for (const m of history) {
        if (m.heroId !== heroId || m.matchId === matchId || m.startMs >= startMs || !isStandard(m)) continue;
        found.push(m);
        if (found.length === LOOKBACK) break;
    }
    return found;
}

/** @returns {{ tier, beaten, of } | null} one number against the same number of earlier matches; a tie counts half */
export function judge(value, past) {
    const known = past.filter(Number.isFinite);
    if (!Number.isFinite(value) || known.length < ENOUGH) return null;
    const beaten = known.filter((v) => v < value).length;
    const ties = known.filter((v) => v === value).length;
    return { tier: letter(((beaten + ties / 2) / known.length) * 100, [90, 70, 30, 10]), beaten, of: known.length };
}

/** Letters of one match: { kda, souls, damage, objective }, each as judge() answers. */
export function gradeMatch(match, past) {
    const now = numbersOf(match);
    const then = past.map(numbersOf);
    return Object.fromEntries(Object.keys(now).map((key) => [key, judge(now[key], then.map((n) => n[key]))]));
}

/** Places in a ranking as letters: the best 10% of the list get S, and so on. Rows come best first; answers Map of row -> { tier }. */
export function rankTiers(rows) {
    return new Map(rows.map((row, i) => [row, { tier: letter(((rows.length - i - 0.5) / rows.length) * 100, [90, 75, 50, 25]) }]));
}

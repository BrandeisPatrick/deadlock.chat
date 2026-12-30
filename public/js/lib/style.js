/** How somebody plays, from their match history. Pure functions, shared by the page and the coach Worker, so that both show the same card. */
import { byHero, summarize } from './history.js';
import { isStandard, LOOKBACK } from './tiers.js';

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
 * Facts and at most three tags about one player, or null without Standard matches.
 * history: normalised matches, newest first. heroId: the hero they play now, or null. nameOf(id): the name of a hero, or undefined.
 */
export function styleOf(history, heroId, averages, nameOf) {
    const standard = history.filter(isStandard);
    if (!standard.length) return null;
    const last = standard.slice(0, LOOKBACK), all = compare(last, averages), mains = byHero(last);
    const onHero = standard.filter((m) => m.heroId === heroId);
    const { usual } = all, enough = last.length >= STYLE.least, main = nameOf(mains[0].heroId);
    const tags = [
        enough && usual && all.soulsPerMin >= STYLE.souls * usual.souls && 'Farms heavily',
        enough && usual && all.kills + all.assists >= STYLE.fights * (usual.kills + usual.assists) && 'Fights a lot',
        enough && usual && all.deaths >= STYLE.deaths * usual.deaths && 'Dies often',
        enough && usual && all.deaths <= STYLE.careful * usual.deaths && 'Hard to kill',
        enough && main && mains[0].matches >= STYLE.main * last.length && `Mostly plays ${main}`,
        enough && heroId && onHero.length <= STYLE.fresh && 'New to this hero',
        all.streak <= STYLE.losses && 'On a losing streak'
    ].filter(Boolean).slice(0, 3);
    return { tags, all, mains: mains.slice(0, 3), onHero: onHero.length > 2 ? compare(onHero.slice(0, LOOKBACK), averages) : null };
}

/** Kills, deaths and assists a match, as "7.0/4.0/9.0". */
export const score = ({ kills, deaths, assists }) => [kills, deaths, assists].map((n) => n.toFixed(1)).join('/');

const rounded = (n, digits = 0) => (Number.isFinite(n) ? Number(n.toFixed(digits)) : null);

/** A style as the numbers on a player card. null is what is not known; without a style there are 0 matches. */
export function styleNumbers(style) {
    const all = style?.all, usual = all?.usual;
    return {
        tags: style?.tags ?? [], matches: all?.matches ?? 0, winRate: Number.isFinite(all?.winRate) ? all.winRate : null, kda: all ? score(all) : null,
        soulsPerMin: rounded(all?.soulsPerMin), usualSouls: rounded(usual?.souls),
        fights: rounded(all?.kills + all?.assists, 1), usualFights: rounded(usual?.kills + usual?.assists, 1),
        deaths: rounded(all?.deaths, 1), usualDeaths: rounded(usual?.deaths, 1)
    };
}

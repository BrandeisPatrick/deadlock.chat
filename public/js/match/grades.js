/** The tiers of a match: each player against others on the same hero in matches of a similar rank. Pure functions. */
import { badgeAt } from '../lib/dossier.js';
import { judge, bandOf } from '../lib/tiers.js';
import { isBrawl } from './words.js';

/** Average rank of the match: as recorded, else from the players' ranks of today. Null when too few are known. */
export function matchBadge({ before }) {
    if (!before.rank) return null;
    const [a, b] = before.rank.steps;
    return badgeAt((a + b) / 2);
}

/** { kda, souls, damage, objective }, each { tier, standing, band } or null. Street Brawl has no fair comparison. */
export function gradesOf(p, { dossier, tiers }) {
    if (!tiers || isBrawl(dossier)) return {};
    const minutes = dossier.match.durationS / 60;
    const badge = matchBadge(dossier);
    const grade = (metric, value) => judge(tiers, p.heroId, metric, value, badge);
    const perMinute = (value) => (Number.isFinite(value) && minutes > 0 ? value / minutes : NaN);
    const known = [p.kills, p.deaths, p.assists].every(Number.isFinite);
    return {
        kda: known ? grade('kda', (p.kills + p.assists) / Math.max(1, p.deaths)) : null,
        souls: grade('souls', perMinute(p.souls)),
        damage: grade('damage', perMinute(p.heroDamage)),
        objective: grade('objective', perMinute(p.objectiveDamage))
    };
}

export const matchBand = (dossier) => bandOf(matchBadge(dossier));

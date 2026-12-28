/** The letters of the focus player: this match against their own earlier matches on the same hero. */
import { getHistory, getMatchDamage } from '../core/deadlock.js';
import { earlier, gradeMatch } from '../lib/tiers.js';

/** Street Brawl, bots and private lobbies are not compared. */
export const isGraded = ({ match }) => match.gameMode === 'Standard' && ['Ranked', 'Unranked'].includes(match.mode);

/** The earlier matches, with damage where it is on record. onPartial gets them before the damage is here. */
export async function loadPast({ id, startedAt }, { accountId, heroId }, { signal, onPartial }) {
    const { data } = await getHistory(accountId, { signal });
    const past = earlier(data, { heroId, matchId: Number(id), startMs: Date.parse(startedAt) });
    onPartial(past);
    if (!past.length) return past;
    try {
        const rows = new Map((await getMatchDamage(accountId, past.map((m) => m.matchId), { signal })).data.map((row) => [row.matchId, row]));
        return past.map((m) => ({ ...m, damage: rows.get(m.matchId)?.damage, objective: rows.get(m.matchId)?.objective }));
    } catch { return past; }
}

export function gradesOf(p, { dossier, own }) {
    if (!own?.past || own.accountId !== p.accountId || !isGraded(dossier)) return {};
    return gradeMatch({ ...p, damage: p.heroDamage, objective: p.objectiveDamage, durationS: dossier.match.durationS }, own.past);
}

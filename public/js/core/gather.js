/**
 * Collects everything about one match from the API and builds its dossier.
 * Runs in the browser and in the serverless AI endpoint.
 */
import { getCounters, getHeroStats, getMatch, getPlayersHeroStats, getProfiles, getRanks, getSynergy } from './deadlock.js';
import { buildDossier, EXPERIENCE_DAYS } from '../lib/dossier.js';
import { STREET_BRAWL } from '../lib/match.js';
import { createDraftModel } from '../lib/stats.js';

/** The steps shown while gathering, in order. */
export const GATHER_STEPS = [
    ['match', 'Match record'],
    ['profiles', 'Player names'],
    ['ranks', 'Player ranks'],
    ['experience', 'Hero experience'],
    ['meta', 'Hero matchups']
];

/**
 * @param {number} matchId
 * @param {object} options
 *   lookup    { hero, item, rank }
 *   match     normalized record already loaded for this view
 *   focusId   account id to centre on
 *   onStep    (step, state) => void; state is 'done' | 'failed'
 *   onPartial (dossier) => void; called with what is known so far, as soon as the match is loaded and after each part
 *   signal    AbortSignal
 * @returns {Promise<{ dossier, missing: string[] }>} rejects only when the match itself cannot be loaded
 */
export async function gatherMatch(matchId, { match: loaded, lookup, focusId = null, onStep, onPartial, signal } = {}) {
    const match = loaded?.matchId === matchId ? loaded : (await getMatch(matchId, { signal })).data;
    onStep?.('match', 'done');

    const parts = { match, lookup, focusId };
    const missing = [];
    const build = () => buildDossier(parts);
    const publish = () => { if (!signal?.aborted) onPartial?.(build()); };
    publish();

    const ids = match.players.map((p) => p.accountId).filter(Boolean);
    const startDay = Math.floor(match.startMs / 86_400_000) * 86_400;
    const step = async (name, work) => {
        let state = 'done';
        try { await work(); } catch { missing.push(name); state = 'failed'; }
        onStep?.(name, state);
        // Outside the try: a drawing error is a bug to surface, not a failed download.
        publish();
    };
    await Promise.all([
        step('profiles', async () => { parts.profiles = (await getProfiles(ids)).data; }),
        step('ranks', async () => { parts.ranks = (await getRanks(ids)).data; }),
        step('experience', async () => {
            parts.experience = (await getPlayersHeroStats(ids, match.players.map((p) => p.heroId), { days: EXPERIENCE_DAYS, until: startDay, brawl: match.gameMode === STREET_BRAWL })).data;
        }),
        step('meta', async () => {
            // The averages are useful without the model, so they are kept when only the matchups fail.
            const averages = getHeroStats().then(({ data }) => { parts.heroStats = data; return data; });
            const [heroStats, counters, synergy] = await Promise.all([averages, getCounters(), getSynergy()]);
            parts.model = createDraftModel({ heroStats, counters: counters.data, synergy: synergy.data });
        })
    ]);
    return { dossier: build(), missing };
}

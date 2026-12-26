/**
 * Collects everything about one match from the API and builds its dossier.
 * Runs in the browser and in the serverless AI endpoint.
 */
import { getCounters, getHeroStats, getMatch, getPlayersHeroStats, getProfiles, getRanks, getSynergy } from './deadlock.js';
import { buildDossier, EXPERIENCE_DAYS } from '../lib/dossier.js';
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
 *   focusId   account id to centre on
 *   onStep    (step, state) => void; state is 'done' | 'failed'
 *   onPartial (dossier) => void; called with what is known so far, as soon as the match is loaded and after each part
 *   signal    AbortSignal
 * @returns {Promise<{ dossier, missing: string[] }>} rejects only when the match itself cannot be loaded
 */
export async function gatherMatch(matchId, { lookup, focusId = null, onStep, onPartial, signal } = {}) {
    const match = (await getMatch(matchId, { signal })).data;
    onStep?.('match', 'done');

    const parts = { match, lookup, focusId };
    const missing = [];
    const build = () => buildDossier(parts);
    const publish = () => { if (!signal?.aborted) onPartial?.(build()); };
    publish();

    const ids = match.players.map((p) => p.accountId).filter(Boolean);
    const startDay = Math.floor(match.startMs / 86_400_000) * 86_400;
    const step = async (name, work) => {
        try { await work(); onStep?.(name, 'done'); publish(); } catch { missing.push(name); onStep?.(name, 'failed'); }
    };
    await Promise.all([
        step('profiles', async () => { parts.profiles = (await getProfiles(ids)).data; }),
        step('ranks', async () => { parts.ranks = (await getRanks(ids)).data; }),
        step('experience', async () => {
            parts.experience = (await getPlayersHeroStats(ids, match.players.map((p) => p.heroId), { days: EXPERIENCE_DAYS, until: startDay })).data;
        }),
        step('meta', async () => {
            const [heroStats, counters, synergy] = await Promise.all([getHeroStats(), getCounters(), getSynergy()]);
            parts.heroStats = heroStats.data;
            parts.model = createDraftModel({ heroStats: heroStats.data, counters: counters.data, synergy: synergy.data });
        })
    ]);
    return { dossier: build(), missing };
}

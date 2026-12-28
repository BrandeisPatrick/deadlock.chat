/** Puts a match dossier into words. Pure functions. */
import { favourite } from '../lib/dossier.js';
import { compact, num } from '../lib/format.js';
import { LANES } from '../lib/match.js';

/** Lane leads below this are within what one creep wave is worth. */
export const EVEN_LANE = 300;
/** Objectives a team takes this close together are told as one event. */
const SAME_PUSH_S = 45;
/** Smaller changes between two samples are normal back and forth. */
const MIN_SWING = 2000;

export const teamName = (team) => `Team ${team + 1}`;

/** Street Brawl has four players a side, equal souls for everyone and no laning phase. */
export const isBrawl = (dossier) => dossier.match.gameMode === 'Street Brawl';

export function joinWords(words) {
    return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** Private accounts all share the id 0. */
export const isPrivate = (player) => !player.accountId;

export function modeText({ gameMode, mode }) {
    const kind = { Ranked: 'ranked', Unranked: 'unranked', Private: 'private match', Bots: 'against bots' }[mode];
    if (gameMode === 'Street Brawl' && mode === 'Unranked') return gameMode;
    return kind ? `${gameMode}, ${kind}` : gameMode;
}

export function headline(dossier, focus) {
    if (dossier.match.winner == null) return focus ? `${focus.hero} · Result unknown` : 'Result unknown';
    return focus ? `${focus.name} ${focus.won ? 'won' : 'lost'} as ${focus.hero}` : `${teamName(dossier.match.winner)} won`;
}

/** The same dossier centred on another player; gathering again would give an identical record. */
export function withFocus(dossier, accountId) {
    const players = dossier.players.map((p) => ({ ...p, focus: Boolean(accountId) && p.accountId === accountId }));
    return { ...dossier, players, focusId: players.some((p) => p.focus) ? accountId : null };
}

export function laneVerdict({ lead }) {
    if (lead === null) return { team: null, text: 'One side was empty' };
    if (Math.abs(lead) < EVEN_LANE) return { team: null, text: lead === 0 ? 'Even' : `Even, ${num(Math.abs(lead))} souls apart` };
    const team = lead > 0 ? 0 : 1;
    return { team, text: `${teamName(team)} won the lane by ${num(Math.abs(lead))} souls` };
}

const laneName = (lane) => LANES[lane] ?? `lane ${lane}`;

/** What a team took in one push, e.g. "3 Base Guardians, both Shrines and the Patron". */
function pushWords(items) {
    const kinds = [...new Set(items.map((o) => o.kind))].filter((kind, i, all) => kind !== 'patron-shield' || !all.includes('patron'));
    return joinWords(kinds.map((kind) => {
        const lanes = items.filter((o) => o.kind === kind).map((o) => laneName(o.lane));
        const several = lanes.length > 1;
        switch (kind) {
            case 'guardian': return several ? `${lanes.length} Guardians` : `the ${lanes[0]} Guardian`;
            case 'walker': return several ? `${lanes.length} Walkers` : `the ${lanes[0]} Walker`;
            case 'base-guardian': return several ? `${lanes.length} pairs of Base Guardians` : `the ${lanes[0]} Base Guardians`;
            case 'shrine': return several ? 'both Shrines' : 'a Shrine';
            case 'patron-shield': return 'the first form of the Patron';
            case 'midboss': return 'the Mid Boss';
            default: return 'the Patron';
        }
    }));
}

/** Objectives in order, with quick successions by one team merged: [{ at, team, kind, text }] */
export function objectiveEvents(dossier) {
    const groups = [];
    for (const objective of dossier.objectives) {
        const group = groups.at(-1);
        if (group?.team === objective.team && objective.at - group.items.at(-1).at <= SAME_PUSH_S) group.items.push(objective);
        else groups.push({ team: objective.team, items: [objective] });
    }
    return groups.map(({ team, items }) => ({ at: items[0].at, team, kind: 'objective', text: `${teamName(team)} took ${pushWords(items)}` }));
}

function spanWords(seconds) {
    const minutes = Math.round(seconds / 60);
    return minutes < 1 ? `${Math.round(seconds)} seconds` : minutes === 1 ? 'minute' : `${minutes} minutes`;
}

/**
 * The match as short sentences in time order: [{ at, team, kind, text }].
 * Fights that ended 2 to 1 are too common to be worth a line.
 * Street Brawl resets its objectives every round and the record does not say
 * which of them were really taken, so only its fights are told.
 */
export function timeline(dossier) {
    const fights = dossier.fights.filter(({ lost: [a, b] }) => a + b > 3 || !a || !b).map(({ from, lost, winner }) => ({
        at: from, team: winner, kind: 'fight',
        text: winner === null ? `Even fight, ${lost[1]} to ${lost[0]}` : `${teamName(winner)} won a fight ${lost[1 - winner]} to ${lost[winner]}`
    }));
    if (isBrawl(dossier)) return fights;
    const swings = dossier.swings.filter((s) => s.change >= MIN_SWING).map((s) => ({
        at: s.from, team: s.team, kind: 'swing',
        text: `${teamName(s.team)} gained ${compact(s.change)} souls on ${teamName(1 - s.team)} over the next ${spanWords(s.to - s.from)}`
    }));
    // A swing covers the minutes after its start, so it is told before what happened in them.
    return [...swings, ...objectiveEvents(dossier), ...fights].sort((a, b) => a.at - b.at);
}

export function paperVerdict(before, winner) {
    const { team, level } = favourite(before);
    if (level === 'unknown') return 'Not enough is known to say which team looked better.';
    if (level === 'even') return 'The teams looked even on paper.';
    if (winner == null) return `${teamName(team)} looked ${level === 'slight' ? 'slightly' : 'clearly'} better on paper. The result is unknown.`;
    return `${teamName(team)} looked ${level === 'slight' ? 'slightly' : 'clearly'} better on paper, ${team === winner ? 'and won' : 'but lost'}.`;
}

/** Who did what to whom, from one player's side: [{ enemy, kills, deaths }], most deaths first. */
export function duels(dossier, player) {
    const count = (from, to) => from.killed.find((k) => k.slot === to.slot)?.count ?? 0;
    return dossier.players
        .filter((p) => p.team !== player.team)
        .map((enemy) => ({ enemy, kills: count(player, enemy), deaths: count(enemy, player) }))
        .sort((a, b) => b.deaths - a.deaths || b.kills - a.kills);
}

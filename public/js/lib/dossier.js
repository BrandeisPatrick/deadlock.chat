/**
 * The match dossier: everything worth knowing about one match, in one plain object.
 * The match page renders it, "Export JSON" saves it, and the AI analysis reads it.
 */
import { abilityOrder, builtItems, componentItems, killMatrix, laneResults, soulCurve, STREET_BRAWL, swings, teamFights } from './match.js';
import { GAME_MODES, MATCH_MODES } from './history.js';

/** Games of experience that count as much as "an average player" when judging a small record. */
const PRIOR_GAMES = 20;
/** Days of history before the match that count as experience. */
export const EXPERIENCE_DAYS = 90;
/** The hero statistics cover this many days up to today, so they do not describe older matches. */
const STATS_DAYS = 30;

/** A hero record pulled towards 50% while there are few games. */
export function steadyRate(wins, games) {
    return (wins + PRIOR_GAMES / 2) / (games + PRIOR_GAMES);
}

const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const sumKnown = (players, key) => players.length && players.every((p) => Number.isFinite(p[key]))
    ? players.reduce((sum, p) => sum + p[key], 0) : null;

/** Keep the checkpoint counters intact and flag conflicts with a complete event log. */
function movement(p, players) {
    const trajectory = p.trajectory;
    if (!trajectory?.intervals?.length) return trajectory ?? null;
    const credited = players.flatMap((victim) => victim.deathLog.filter((event) => event.by === p.slot));
    const intervals = trajectory.intervals.map((interval) => {
        const row = { ...interval };
        const inside = ({ at }) => row.from < at && at <= row.to;
        if (Number.isFinite(row.deaths) && p.deaths === p.deathLog.length) {
            const logged = p.deathLog.filter(inside).length;
            if (row.deaths !== logged) row.loggedDeaths = logged;
        }
        if (Number.isFinite(row.kills) && p.kills === credited.length) {
            const logged = credited.filter(inside).length;
            if (row.kills !== logged) row.loggedKills = logged;
        }
        return row;
    });
    return { ...trajectory, intervals };
}

/** Ranks as evenly spaced steps: badge 71 and 66 are neighbours. */
export function rankSteps(badge) {
    return badge ? Math.floor(badge / 10) * 6 + (badge % 10) : null;
}

/** The other way round, for an average of steps: 43.4 -> 71 */
export function badgeAt(steps) {
    const step = Math.max(1, Math.round(steps));
    const tier = Math.floor((step - 1) / 6);
    return tier * 10 + (step - tier * 6);
}

/**
 * @param {object} input
 *   match        normalised match (lib/match.js)
 *   profiles     [{ accountId, name, avatar }]             optional
 *   ranks        [{ accountId, badge }]                    optional, current ranks
 *   experience   rows of /players/hero-stats               optional
 *   model        draft model (lib/stats.js)                optional
 *   heroStats    rows of /analytics/hero-stats             optional
 *   lookup       { hero(id), item(id), rank(badge) }
 *   focusId      account id the user cares about, or null
 *   now          ms, to tell old matches from recent ones
 */
export function buildDossier({ match, profiles, ranks, experience, model, heroStats, lookup, focusId = null, now = Date.now() }) {
    const minutes = Math.max(1, match.durationS / 60);
    const winner = [0, 1].includes(match.winner) ? match.winner : null;
    const won = (team) => winner === null ? null : team === winner;
    const kills = killMatrix(match);
    // Street Brawl has no lanes, gives everyone the same souls and resets its objectives every round.
    // Hero averages and the draft model are built from 6v6 matches, so they do not apply either.
    const brawl = match.gameMode === STREET_BRAWL;
    // A missing player's entire history would otherwise count as zero at every point.
    const economy = !brawl && match.players.every((p) => p.samples.some(([at, souls]) => Number.isFinite(at) && Number.isFinite(souls)));
    const curve = economy ? soulCurve(match) : [];
    const completeLog = match.players.every((p) => p.deaths === p.deathLog.length);
    const averages = new Map((brawl ? [] : heroStats ?? []).map((r) => [r.hero_id, r]));

    const players = match.players.map((p) => {
        const hero = lookup.hero(p.heroId);
        const profile = profiles?.find((row) => row.accountId === p.accountId);
        const ranked = ranks?.find((row) => row.accountId === p.accountId);
        const badge = ranked?.badge || null;
        const record = experience?.find((row) => row.account_id === p.accountId && row.hero_id === p.heroId);
        const teamKills = sumKnown(match.players.filter((o) => o.team === p.team), 'kills');
        const norm = averages.get(p.heroId);
        return {
            slot: p.slot,
            accountId: p.accountId,
            name: profile?.name ?? (p.accountId ? `Player ${p.accountId}` : 'Private player'),
            avatar: profile?.avatar ?? '',
            focus: Boolean(focusId) && p.accountId === focusId,
            team: p.team,
            won: won(p.team),
            hero: hero.name,
            heroId: p.heroId,
            lane: p.lane,
            // The current rank. null with rankKnown = unranked; without it the API has no answer, as for protected accounts.
            rank: badge ? { badge, name: lookup.rank(badge)?.name ?? null } : null,
            rankKnown: Boolean(ranked),
            // The rank the player entered this match with; recorded for ranked matches only
            rankOnDay: p.rankOnDay ? { badge: p.rankOnDay, name: lookup.rank(p.rankOnDay)?.name ?? null } : null,
            // null = not loaded or a private account; matches: 0 = first games on this hero
            experience: experience && p.accountId ? { matches: record?.matches_played ?? 0, wins: record?.wins ?? 0, winRate: record?.matches_played ? record.wins / record.matches_played : null, days: EXPERIENCE_DAYS } : null,
            kills: p.kills,
            deaths: p.deaths,
            assists: p.assists,
            killParticipation: Number.isFinite(p.assists) && teamKills > 0 ? (p.kills + p.assists) / teamKills : null,
            souls: p.souls,
            soulsPerMin: Number.isFinite(p.souls) && match.durationS > 0 ? Math.round(p.souls / minutes) : null,
            // Average of all players on this hero per match, last 30 days (matches of any length)
            typical: norm?.matches ? {
                kills: norm.total_kills / norm.matches, deaths: norm.total_deaths / norm.matches, assists: norm.total_assists / norm.matches,
                souls: Math.round(norm.total_net_worth / norm.matches), heroDamage: Math.round(norm.total_player_damage / norm.matches),
                objectiveDamage: Math.round(norm.total_boss_damage / norm.matches), lastHits: Math.round(norm.total_last_hits / norm.matches)
            } : null,
            lastHits: p.lastHits,
            denies: p.denies,
            level: p.level,
            mvp: p.mvp,
            abandonedAt: p.abandonedAt,
            notScored: p.notScored,
            heroDamage: p.heroDamage,
            damageBreakdown: p.damageBreakdown ?? null,
            damageTaken: p.damageTaken,
            objectiveDamage: p.objectiveDamage,
            healing: p.healing,
            accuracy: p.accuracy === null ? null : Number(p.accuracy.toFixed(3)),
            income: p.income,
            purchasesKnown: p.purchasesKnown ?? Boolean(p.purchases.length),
            items: builtItems(p, lookup.item).map((b) => ({ id: b.id, name: b.item.name, tier: b.item.tier, slot: b.item.slot, cost: b.item.cost, at: b.at, soldAt: b.soldAt })),
            // Bought earlier and used up by one of the items above
            components: componentItems(p, lookup.item).map((b) => ({ id: b.id, name: b.item.name, at: b.at })),
            abilities: abilityOrder(p, hero, lookup.item).map((a) => ({ ...a, name: hero.abilities?.find((x) => x.id === a.id)?.name ?? lookup.item(a.id).name })),
            deathLog: p.deathLog,
            killed: [...(kills.get(p.slot) ?? new Map())].map(([slot, count]) => ({ slot, count })).sort((a, b) => b.count - a.count),
            samples: p.samples,
            trajectory: movement(p, match.players)
        };
    });

    const before = beforeMatch(players, brawl ? null : model, match, now);
    const averageBadges = before.rank?.onDay ? before.rank.steps.map(badgeAt) : [null, null];

    const teams = [0, 1].map((team) => {
        const side = players.filter((p) => p.team === team);
        const total = (key) => sumKnown(side, key);
        return {
            team,
            name: `Team ${team + 1}`,
            won: won(team),
            kills: total('kills'),
            souls: total('souls'),
            heroDamage: total('heroDamage'),
            objectiveDamage: total('objectiveDamage'),
            healing: total('healing'),
            // On match day; null when the game recorded too few ranks
            averageBadge: averageBadges[team],
            averageRank: averageBadges[team] ? lookup.rank(averageBadges[team])?.name ?? null : null,
            objectives: brawl || !match.objectivesKnown ? null : match.objectives.filter((o) => o.team === team).length,
            rounds: match.rounds?.filter((r) => r.winner === team).length ?? null
        };
    });

    return {
        version: 1,
        gatheredAt: new Date(now).toISOString(),
        match: {
            id: match.matchId,
            startedAt: new Date(match.startMs).toISOString(),
            durationS: match.durationS,
            mode: MATCH_MODES[match.matchMode] ?? 'Other',
            gameMode: GAME_MODES[match.gameMode] ?? 'Other',
            winner,
            deathLogComplete: completeLog,
            objectivesKnown: !brawl && Boolean(match.objectivesKnown),
            notScored: match.notScored,
            rounds: match.rounds ?? null,
            bans: match.bans.map((id) => ({ heroId: id, hero: lookup.hero(id).name }))
        },
        focusId: players.some((p) => p.focus) ? focusId : null,
        teams,
        players,
        before,
        lanes: !economy ? [] : laneResults(match).map((l) => ({
            lane: l.lane, name: l.name, at: l.at, souls: l.souls, lead: l.lead, kills: completeLog ? l.kills : [null, null], slots: l.players.map((side) => side.map((p) => p.slot))
        })),
        soulCurve: curve,
        swings: swings(curve),
        fights: completeLog ? teamFights(match) : [],
        objectives: brawl ? [] : match.objectives
    };
}

/**
 * How even the match looked before it started. Each part is null when its data is missing.
 *   old         the match is older than the period the hero statistics cover
 *   rank        average rank step per team (6 steps = one tier), with the number of ranked players in known.
 *               onDay: the ranks at the time of the match; otherwise today's ranks
 *   experience  average win rate on the picked hero (steadied) and median games on it;
 *               needs three public accounts per team, and leaves the private ones out
 *   draft       chance the hero draft gave team 1, by the hero statistics of today
 */
function beforeMatch(players, model, match, now) {
    const side = (team) => players.filter((p) => p.team === team);
    const averages = (key, onDay) => {
        const steps = [0, 1].map((team) => side(team).map((p) => rankSteps(p[key]?.badge)).filter((v) => v !== null));
        return steps.every((r) => r.length >= 3) ? { steps: steps.map(mean), known: steps.map((r) => r.length), onDay } : null;
    };
    const rank = match.badges.every(Boolean) ? { steps: match.badges.map(rankSteps), onDay: true }
        : averages('rankOnDay', true) ?? averages('rank', false);

    const known = [0, 1].map((team) => side(team).filter((p) => p.experience));
    const experience = known.every((group) => group.length >= 3) ? {
        known: known.map((group) => group.length),
        rate: known.map((group) => mean(group.map((p) => steadyRate(p.experience.wins, p.experience.matches)))),
        games: known.map((group) => {
            const sorted = group.map((p) => p.experience.matches).sort((a, b) => a - b);
            const middle = sorted.length / 2;
            return sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
        })
    } : null;

    const draft = model ? model.predict(side(0).map((p) => p.heroId), side(1).map((p) => p.heroId)).chance : null;
    return { old: now - match.startMs > STATS_DAYS * 86_400_000, rank, experience, draft };
}

/** Short verdict on the pre-match picture: which side was favoured, if any. Numbers of today say little about an old match. */
export function favourite(before) {
    let score = 0;
    let parts = 0;
    if (before.rank && (before.rank.onDay || !before.old)) { score += Math.max(-1, Math.min(1, (before.rank.steps[0] - before.rank.steps[1]) / 4)); parts += 1; }
    if (before.experience) { score += Math.max(-1, Math.min(1, (before.experience.rate[0] - before.experience.rate[1]) / 0.08)); parts += 1; }
    if (before.draft !== null && !before.old) { score += Math.max(-1, Math.min(1, (before.draft - 0.5) / 0.12)); parts += 1; }
    if (parts < 2) return { team: null, level: 'unknown' };
    const average = score / parts;
    if (Math.abs(average) < 0.25) return { team: null, level: 'even' };
    return { team: average > 0 ? 0 : 1, level: Math.abs(average) < 0.6 ? 'slight' : 'clear' };
}


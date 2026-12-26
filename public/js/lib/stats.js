/**
 * Matchup and draft statistics. Pure functions, shared by the browser, the
 * serverless AI endpoint and the unit tests.
 *
 * A raw "Abrams beats Seven 53%" mostly says that Abrams is strong. What a
 * player needs is the part the matchup itself adds, so every matchup is
 * compared with what the two heroes' overall win rates already predict.
 */

const clampRate = (p) => Math.min(0.99, Math.max(0.01, p));
export const logit = (p) => Math.log(clampRate(p) / (1 - clampRate(p)));
export const sigmoid = (x) => 1 / (1 + Math.exp(-x));

/**
 * Matches of prior weight pulling a matchup towards "no special effect".
 * Measured in December 2026: two halves of 30 days agree on a true spread of 0.47 points,
 * which is a prior of about 11,000. With filters that leave 2,000 to 24,000 matches per pair,
 * a weak prior (2,000) made the draft model worse than hero win rates alone; 15,000 keeps up.
 */
export const PRIOR_MATCHES = 15000;
/** Share of winners that the draft model and hero win rates alone called in the backtest below. */
export const DRAFT_ACCURACY = 0.597;
export const HERO_ONLY_ACCURACY = 0.591;
/** Below this many matches a matchup is shown but flagged as uncertain. */
export const LOW_SAMPLE = 500;

/** Win rate expected for A against B from their overall win rates alone. */
export function expectedAgainst(rateA, rateB) {
    return sigmoid(logit(rateA) - logit(rateB));
}

/** Win rate expected for A and B on the same team from their overall win rates alone. */
function expectedTogether(rateA, rateB) {
    return sigmoid(logit(rateA) + logit(rateB));
}

export function shrink(value, matches, prior = PRIOR_MATCHES) {
    return value * (matches / (matches + prior));
}

/** 95% half-width of a win rate. */
export function margin(rate, matches) {
    return matches > 0 ? 1.96 * Math.sqrt((rate * (1 - rate)) / matches) : 1;
}

/** Map of hero id -> overall win rate, from /analytics/hero-stats rows. */
export function heroRates(rows, minMatches = 100) {
    const rates = new Map();
    for (const row of rows ?? []) {
        if (row.matches >= minMatches) rates.set(row.hero_id, row.wins / row.matches);
    }
    return rates;
}

/**
 * One row per enemy of heroId, strongest matchup first.
 * edge is the shrunk difference from the expected win rate, as a ratio (0.01 = 1 point),
 * and edgeMargin its 95% half-width on the same shrunk scale.
 */
export function counterRows(rows, rates, heroId) {
    return (rows ?? [])
        .filter((r) => r.hero_id === heroId && r.enemy_hero_id !== heroId && r.matches_played > 0
            && rates.has(heroId) && rates.has(r.enemy_hero_id))
        .map((r) => {
            const n = r.matches_played;
            const rate = r.wins / n;
            const expected = expectedAgainst(rates.get(heroId), rates.get(r.enemy_hero_id));
            return {
                heroId: r.enemy_hero_id,
                matches: n,
                rate,
                expected,
                edge: shrink(rate - expected, n),
                edgeMargin: margin(rate, n + PRIOR_MATCHES),
                lowSample: n < LOW_SAMPLE,
                soulDiff: (r.networth - r.enemy_networth) / n,
                kills: r.kills / n,
                deaths: r.deaths / n,
                enemyKills: r.enemy_kills / n,
                enemyDeaths: r.enemy_deaths / n,
                lastHitDiff: (r.last_hits - r.enemy_last_hits) / n,
                denyDiff: (r.denies - r.enemy_denies) / n
            };
        })
        .sort((a, b) => b.edge - a.edge);
}

/** One row per teammate of heroId, best partner first. */
export function synergyRows(rows, rates, heroId) {
    return (rows ?? [])
        .filter((r) => (r.hero_id1 === heroId || r.hero_id2 === heroId) && r.hero_id1 !== r.hero_id2 && r.matches_played > 0)
        .map((r) => ({ r, partner: r.hero_id1 === heroId ? r.hero_id2 : r.hero_id1 }))
        .filter(({ partner }) => rates.has(heroId) && rates.has(partner))
        .map(({ r, partner }) => {
            const n = r.matches_played;
            const rate = r.wins / n;
            const expected = expectedTogether(rates.get(heroId), rates.get(partner));
            return { heroId: partner, matches: n, rate, expected, edge: shrink(rate - expected, n), edgeMargin: margin(rate, n + PRIOR_MATCHES), lowSample: n < LOW_SAMPLE };
        })
        .sort((a, b) => b.edge - a.edge);
}

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Draft model: hero strength + counters + synergy, added up in log-odds.
 *
 * Backtest (December 2026, trained on the 30 days before, 6,000 later matches):
 * 59.7% of winners called, log loss 0.664 against 0.693 for a coin flip, and
 * calibrated: drafts given 70% won 70.5%. A draft decides little; the players decide the rest.
 */
export function createDraftModel({ heroStats, counters, synergy }) {
    const rates = heroRates(heroStats);
    const against = new Map();
    for (const r of counters ?? []) {
        if (!rates.has(r.hero_id) || !rates.has(r.enemy_hero_id) || !r.matches_played || r.hero_id === r.enemy_hero_id) continue;
        const gap = logit(r.wins / r.matches_played) - (logit(rates.get(r.hero_id)) - logit(rates.get(r.enemy_hero_id)));
        against.set(`${r.hero_id}>${r.enemy_hero_id}`, shrink(gap, r.matches_played));
    }
    const together = new Map();
    for (const r of synergy ?? []) {
        if (!rates.has(r.hero_id1) || !rates.has(r.hero_id2) || !r.matches_played) continue;
        const gap = logit(r.wins / r.matches_played) - (logit(rates.get(r.hero_id1)) + logit(rates.get(r.hero_id2)));
        together.set(pairKey(r.hero_id1, r.hero_id2), shrink(gap, r.matches_played));
    }

    const strength = (hero) => (rates.has(hero) ? logit(rates.get(hero)) : 0);
    const counter = (hero, enemy) => against.get(`${hero}>${enemy}`) ?? 0;
    const pair = (a, b) => together.get(pairKey(a, b)) ?? 0;
    const sum = (list) => list.reduce((total, value) => total + value, 0);
    const teamSynergy = (team) => sum(team.flatMap((a, i) => team.slice(i + 1).map((b) => pair(a, b))));

    function predict(teamA, teamB) {
        const parts = {
            heroes: sum(teamA.map(strength)) - sum(teamB.map(strength)),
            counters: sum(teamA.flatMap((a) => teamB.map((b) => counter(a, b)))),
            synergy: teamSynergy(teamA) - teamSynergy(teamB)
        };
        const total = parts.heroes + parts.counters + parts.synergy;
        return { chance: sigmoid(total), logOdds: total, parts };
    }

    /** Ranks every hero not already picked by how much it raises teamA's chance. */
    function suggest(teamA, teamB, pool = [...rates.keys()]) {
        const taken = new Set([...teamA, ...teamB]);
        const base = predict(teamA, teamB).chance;
        return pool
            .filter((hero) => rates.has(hero) && !taken.has(hero))
            .map((hero) => {
                const next = predict([...teamA, hero], teamB).chance;
                return {
                    heroId: hero,
                    chance: next,
                    gain: next - base,
                    counters: sum(teamB.map((enemy) => counter(hero, enemy))) / 4,
                    synergy: sum(teamA.map((ally) => pair(hero, ally))) / 4
                };
            })
            .sort((a, b) => b.chance - a.chance);
    }

    /** Matchup effect of hero against enemy in win-rate terms (near 50%, log-odds / 4). */
    const edge = (hero, enemy) => counter(hero, enemy) / 4;
    const bond = (a, b) => pair(a, b) / 4;

    return { rates, predict, suggest, edge, bond };
}

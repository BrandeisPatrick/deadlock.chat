// Match analysis.
// Route: #match-search            -> enter a match id
//        #match-search/<matchId>  -> analysis (shareable)

import { apiGet, waitText } from '../api.js';
import { getProfiles, getRanks } from '../players.js';
import { loadHeroes, loadRanks, hero, rankInfo } from '../assets.js';
import { esc, fmtInt, fmtDec, fmtCompact, fmtDuration, fmtPct, timeAgo, kda, wrClass } from '../util.js';
import { loadingHTML, showError, heroIcon, rankPill, navigate, href, shareLink } from '../ui.js';

const TEAM_NAMES = ['Amber', 'Sapphire'];
const MODE_LABELS = { 1: 'Unranked', 2: 'Private lobby', 3: 'Bot match', 4: 'Ranked', 7: 'Hero Labs', 8: 'Placement' };

let root;
let resultEl;
let input;
let token = 0;
let current = null; // { matchId, info, players, profiles, ranks, balance }
let mobileTeam = 0;

/** Pull a match id out of "12345678", a pasted URL, "#12345678", etc. */
function extractMatchId(text) {
    const m = String(text || '').match(/(\d{5,12})/);
    return m ? Number(m[1]) : null;
}

function finalStats(p) {
    return Array.isArray(p.stats) && p.stats.length ? p.stats[p.stats.length - 1] : {};
}

function normalisePlayers(info) {
    return (info.players || []).map((p) => {
        const s = finalStats(p);
        return {
            accountId: Number(p.account_id),
            team: Number(p.team ?? (p.player_slot <= 6 ? 0 : 1)),
            heroId: p.hero_id,
            kills: p.kills ?? s.kills ?? 0,
            deaths: p.deaths ?? s.deaths ?? 0,
            assists: p.assists ?? s.assists ?? 0,
            netWorth: p.net_worth ?? s.net_worth ?? 0,
            lastHits: p.last_hits ?? s.creep_kills ?? 0,
            denies: p.denies ?? s.denies ?? 0,
            level: p.level ?? 0,
            damage: s.player_damage ?? 0,
            healing: s.player_healing ?? 0,
            left: Number(p.abandon_match_time_s) > 0,
        };
    });
}

// ---------------------------------------------------------------- markup

function headerHTML() {
    const { matchId, info } = current;
    const winner = Number(info.winning_team);
    const mode = Number(info.game_mode) === 4 ? 'Street Brawl' : MODE_LABELS[Number(info.match_mode)] || 'Match';
    const badges = [info.average_badge_team0, info.average_badge_team1].map(Number);
    const teams = [0, 1].map((t) => {
        const players = current.players.filter((p) => p.team === t);
        return {
            kills: players.reduce((s, p) => s + p.kills, 0),
            souls: players.reduce((s, p) => s + p.netWorth, 0),
        };
    });
    const soulDiff = teams[0].souls - teams[1].souls;

    return `
        <div class="card match-head">
            <div class="match-head-top">
                <div>
                    <h2 class="match-title">Match <span class="mono">${esc(matchId)}</span></h2>
                    <p class="muted small">${esc(mode)} · ${fmtDuration(info.duration_s)} · ${esc(timeAgo(info.start_time))}</p>
                </div>
                <button type="button" class="btn btn-small btn-ghost" data-action="share">Share</button>
            </div>
            <div class="scoreboard">
                ${[0, 1]
                    .map(
                        (t) => `
                    <div class="score team-${t} ${winner === t ? 'is-winner' : ''}">
                        <span class="score-team">${TEAM_NAMES[t]}${winner === t ? ' <span class="tag tag-win">Victory</span>' : ''}</span>
                        <span class="score-kills">${teams[t].kills}</span>
                        <span class="score-sub">${fmtCompact(teams[t].souls)} souls${badges[t] > 0 ? ` · avg ${esc(rankInfo(badges[t])?.name || '')}` : ''}</span>
                    </div>`
                    )
                    .join('<span class="score-vs">vs</span>')}
            </div>
            <p class="muted small center">${soulDiff === 0 ? 'Even souls' : `${TEAM_NAMES[soulDiff > 0 ? 0 : 1]} ahead by ${fmtCompact(Math.abs(soulDiff))} souls`}</p>
        </div>`;
}

function playerRowHTML(p, maxDamage) {
    const profile = current.profiles?.get(p.accountId);
    const name = profile?.name || (current.profiles ? `Player ${p.accountId}` : '…');
    const badge = current.ranks?.get(p.accountId);
    const h = hero(p.heroId);
    const ratio = kda(p.kills, p.deaths, p.assists);
    const dmgPct = maxDamage > 0 ? Math.round((p.damage / maxDamage) * 100) : 0;
    return `
        <div class="player-row">
            ${heroIcon(p.heroId, { size: 44 })}
            <div class="pr-main">
                <a class="pr-name" href="${href('player-search', p.accountId)}">${esc(name)}</a>
                <span class="pr-sub">${esc(h.name)} · Lv ${p.level}${p.left ? ' · <span class="tag tag-warn">Left</span>' : ''}</span>
                <span class="pr-rank">${current.ranks ? rankPill(badge) : ''}</span>
            </div>
            <div class="pr-kda"><b>${p.kills}/${p.deaths}/${p.assists}</b><small>${fmtDec(ratio)} KDA</small></div>
            <div class="pr-extra">
                <span><b>${fmtCompact(p.netWorth)}</b><small>Souls</small></span>
                <span><b>${fmtCompact(p.damage)}</b><small>Damage</small></span>
                <span><b>${fmtInt(p.lastHits)}</b><small>Last hits</small></span>
                <span class="dmg-bar" style="--pct:${dmgPct}%" aria-hidden="true"></span>
            </div>
        </div>`;
}

function teamsHTML() {
    const winner = Number(current.info.winning_team);
    const maxDamage = Math.max(...current.players.map((p) => p.damage), 0);
    const team = (t) => {
        const players = current.players.filter((p) => p.team === t).sort((a, b) => b.netWorth - a.netWorth);
        return `
            <section class="team team-${t} ${mobileTeam === t ? 'is-active' : ''}" aria-label="${TEAM_NAMES[t]} team">
                <h3 class="team-title">${TEAM_NAMES[t]} <span class="muted">${winner === t ? 'Victory' : 'Defeat'}</span></h3>
                ${players.map((p) => playerRowHTML(p, maxDamage)).join('')}
            </section>`;
    };
    return `
        <div class="team-switch segmented" role="tablist" aria-label="Team">
            ${[0, 1]
                .map((t) => `<button type="button" role="tab" data-team="${t}" aria-selected="${mobileTeam === t}">${TEAM_NAMES[t]}${winner === t ? ' 🏆' : ''}</button>`)
                .join('')}
        </div>
        <div class="teams">${team(0)}${team(1)}</div>`;
}

function balanceHTML() {
    const b = current.balance;
    if (!b) {
        return `
            <div class="card balance">
                <h3 class="subhead">Team balance</h3>
                <p class="muted small">Compare both teams' ranks, overall win rates, KDA and experience on the heroes they picked.</p>
                <button type="button" class="btn" data-action="balance">Analyze team balance</button>
            </div>`;
    }
    if (b.loading) return `<div class="card balance">${loadingHTML('Comparing both teams…')}</div>`;
    if (b.error) {
        return `<div class="card balance"><p class="state-body">${esc(b.error)}</p><button type="button" class="btn btn-ghost" data-action="balance">Try again</button></div>`;
    }

    const row = (label, values, fmt, higherIsBetter = true) => {
        const [a, c] = values;
        const better = Number.isFinite(a) && Number.isFinite(c) && a !== c ? ((a > c) === higherIsBetter ? 0 : 1) : -1;
        return `<tr><th scope="row">${label}</th>${values
            .map((v, i) => `<td class="${better === i ? 'is-better' : ''}">${fmt(v)}</td>`)
            .join('')}</tr>`;
    };
    const verdictTeam = b.favoured === -1 ? '' : TEAM_NAMES[b.favoured];
    return `
        <div class="card balance">
            <div class="balance-top">
                <h3 class="subhead">Team balance</h3>
                <span class="balance-score ${b.score >= 7 ? 'good' : b.score >= 4 ? 'mid' : 'bad'}">${fmtDec(b.score, 1)}<small>/10</small></span>
            </div>
            <p class="balance-verdict">${esc(b.verdict)}${verdictTeam ? ` Favoured: <b>${esc(verdictTeam)}</b>.` : ''}</p>
            <div class="table-wrap">
                <table class="compare">
                    <thead><tr><th></th><th>${TEAM_NAMES[0]}</th><th>${TEAM_NAMES[1]}</th></tr></thead>
                    <tbody>
                        ${row('Avg rank', b.rank, (v) => (Number.isFinite(v) && v > 0 ? esc(rankInfo(Math.round(v))?.name || '–') : '–'))}
                        ${row('Career win rate', b.winRate, (v) => `<span class="${wrClass(v)}">${fmtPct(v)}</span>`)}
                        ${row('Career KDA', b.kda, (v) => fmtDec(v))}
                        ${row('Games on picked hero', b.heroGames, (v) => fmtInt(v))}
                    </tbody>
                </table>
            </div>
            <p class="muted small">Score is 10 when both teams look evenly matched. Based on each player's lifetime stats in the Deadlock API.</p>
        </div>`;
}

function render() {
    resultEl.innerHTML = `${headerHTML()}${teamsHTML()}<div data-balance>${balanceHTML()}</div>`;
}

function rerenderTeams() {
    const teams = resultEl.querySelector('.teams');
    if (!teams) return;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = teamsHTML();
    resultEl.querySelector('.team-switch').replaceWith(wrapper.firstElementChild);
    teams.replaceWith(wrapper.lastElementChild);
}

// ---------------------------------------------------------------- balance

async function analyzeBalance() {
    const match = current;
    match.balance = { loading: true };
    resultEl.querySelector('[data-balance]').innerHTML = balanceHTML();

    try {
        const ids = match.players.map((p) => p.accountId).filter((id) => id > 0);
        const [rows, ranks] = await Promise.all([
            apiGet('/players/hero-stats', { params: { account_ids: ids }, ttl: 30 * 60_000, timeout: 25_000, notFound: [] }),
            match.ranks ? Promise.resolve(match.ranks) : getRanks(ids),
        ]);
        if (current !== match) return;

        const perPlayer = new Map();
        for (const r of rows) {
            const id = Number(r.account_id);
            const agg = perPlayer.get(id) || { games: 0, wins: 0, k: 0, d: 0, a: 0, byHero: new Map() };
            agg.games += r.matches_played || 0;
            agg.wins += r.wins || 0;
            agg.k += r.kills || 0;
            agg.d += r.deaths || 0;
            agg.a += r.assists || 0;
            agg.byHero.set(Number(r.hero_id), r.matches_played || 0);
            perPlayer.set(id, agg);
        }

        const avg = (values) => {
            const v = values.filter(Number.isFinite);
            return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
        };
        const teamStats = [0, 1].map((t) => {
            const players = match.players.filter((p) => p.team === t);
            const stats = players.map((p) => perPlayer.get(p.accountId)).filter((s) => s && s.games > 0);
            const rankSteps = players.map((p) => rankInfo(ranks.get(p.accountId))?.steps).filter(Number.isFinite);
            const badges = players.map((p) => ranks.get(p.accountId)).filter((b) => b > 0);
            return {
                rankSteps: rankSteps.length >= Math.ceil(players.length / 2) ? avg(rankSteps) : NaN,
                rank: badges.length >= Math.ceil(players.length / 2) ? avg(badges) : NaN,
                winRate: avg(stats.map((s) => (s.wins / s.games) * 100)),
                kda: avg(stats.map((s) => kda(s.k, s.d, s.a))),
                heroGames: avg(players.map((p) => perPlayer.get(p.accountId)?.byHero.get(Number(p.heroId)) ?? NaN)),
            };
        });

        // Each gap costs points; 10 = even.
        const [A, B] = teamStats;
        const diff = (x, y) => (Number.isFinite(x) && Number.isFinite(y) ? x - y : 0);
        const rankGap = diff(A.rankSteps, B.rankSteps); // subrank steps
        const wrGap = diff(A.winRate, B.winRate); // percentage points
        const kdaGap = diff(A.kda, B.kda);
        const expGap = Number.isFinite(A.heroGames) && Number.isFinite(B.heroGames)
            ? Math.log2((A.heroGames + 10) / (B.heroGames + 10))
            : 0;

        const penalty =
            Math.min(4, Math.abs(rankGap) * 0.6) +
            Math.min(2.5, Math.abs(wrGap) * 0.35) +
            Math.min(2, Math.abs(kdaGap) * 1.5) +
            Math.min(1.5, Math.abs(expGap) * 0.75);
        const score = Math.max(0, 10 - penalty);

        // Which side the numbers favour (positive = Amber).
        const lean = rankGap * 0.6 + wrGap * 0.35 + kdaGap * 1.5 + expGap * 0.75;
        const favoured = score >= 8.5 || Math.abs(lean) < 0.5 ? -1 : lean > 0 ? 0 : 1;
        const verdict = score >= 8.5 ? 'Evenly matched.' : score >= 6 ? 'Slightly uneven.' : score >= 3.5 ? 'Noticeably uneven.' : 'Very lopsided.';

        match.ranks = ranks;
        match.balance = {
            score,
            verdict,
            favoured,
            rank: [A.rank, B.rank],
            winRate: [A.winRate, B.winRate],
            kda: [A.kda, B.kda],
            heroGames: [A.heroGames, B.heroGames],
        };
    } catch (error) {
        if (current !== match) return;
        match.balance = { error: error.message || 'Could not analyze team balance.' };
    }
    resultEl.querySelector('[data-balance]').innerHTML = balanceHTML();
    rerenderTeams();
}

// ---------------------------------------------------------------- loading

async function analyze(matchId) {
    const mine = ++token;
    mobileTeam = 0;
    current = null;
    resultEl.innerHTML = loadingHTML('Loading match…');

    let data;
    try {
        [data] = await Promise.all([
            apiGet(`/matches/${matchId}/metadata`, { ttl: 30 * 60_000, timeout: 25_000 }),
            loadHeroes(),
            loadRanks(),
        ]);
    } catch (error) {
        if (mine !== token) return;
        const notFound = error?.status === 404 || error?.status === 400;
        // The API fetches matches it hasn't stored from Steam on demand; a 503 means Steam is throttling that.
        const steamBusy = error?.status === 503 && /steam/i.test(error?.detail || '');
        let message = error;
        let title = "Couldn't load this match";
        if (notFound) {
            title = 'Match not found';
            message = new Error(`Match ${matchId} wasn't found. It may be too new, too old, or not processed by the Deadlock API yet.`);
        } else if (steamBusy) {
            title = 'Match not available yet';
            message = new Error(
                `Match ${matchId} isn't in the Deadlock API's database, and Steam is too busy to fetch it right now. ` +
                    `Double-check the ID, or try again ${waitText(error.retryAfter)}.`
            );
        }
        showError(resultEl, message, notFound ? null : () => analyze(matchId), title);
        return;
    }
    if (mine !== token) return;

    const info = data?.match_info;
    if (!info || !Array.isArray(info.players) || !info.players.length) {
        showError(resultEl, new Error('The API returned this match without player data.'), () => analyze(matchId), 'Incomplete match data');
        return;
    }

    current = { matchId, info, players: normalisePlayers(info), profiles: null, ranks: null, balance: null };
    document.title = `Match ${matchId} · Deadlock Stats`;
    render();

    // Names and ranks for all 12 players in two batched requests (previously 12 sequential calls).
    const ids = current.players.map((p) => p.accountId);
    const match = current;
    const [profiles, ranks] = await Promise.allSettled([getProfiles(ids), getRanks(ids)]);
    if (current !== match) return;
    match.profiles = profiles.status === 'fulfilled' ? profiles.value : new Map();
    match.ranks = ranks.status === 'fulfilled' ? ranks.value : null;
    rerenderTeams();
}

// ---------------------------------------------------------------- view lifecycle

function mount(el) {
    root = el;
    root.innerHTML = `
        <div class="page-head">
            <h1 class="page-title">Match analysis</h1>
            <p class="page-sub">Enter a match ID, or open one from a player's match list.</p>
        </div>
        <form class="inline-form" data-match-form novalidate>
            <label class="sr-only" for="match-id">Match ID</label>
            <input id="match-id" class="input" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="go" placeholder="Match ID, e.g. 140051713">
            <button type="submit" class="btn">Analyze</button>
        </form>
        <p class="search-status" data-match-status aria-live="polite"></p>
        <div data-result></div>`;

    resultEl = root.querySelector('[data-result]');
    input = root.querySelector('#match-id');
    const status = root.querySelector('[data-match-status]');

    root.querySelector('[data-match-form]').addEventListener('submit', (event) => {
        event.preventDefault();
        const id = extractMatchId(input.value);
        if (!id) {
            status.textContent = 'Enter a match ID (the number shown in-game or on a stats site).';
            status.dataset.tone = 'error';
            return;
        }
        status.textContent = '';
        input.blur();
        navigate('match-search', id);
    });

    resultEl.addEventListener('click', (event) => {
        const teamBtn = event.target.closest('[data-team]');
        if (teamBtn) {
            mobileTeam = Number(teamBtn.dataset.team);
            resultEl.querySelectorAll('.team-switch [data-team]').forEach((b) => b.setAttribute('aria-selected', String(b === teamBtn)));
            resultEl.querySelectorAll('.team').forEach((t) => t.classList.toggle('is-active', t.classList.contains(`team-${mobileTeam}`)));
            return;
        }
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action === 'balance' && current) analyzeBalance();
        if (action === 'share' && current) {
            shareLink(`Deadlock match ${current.matchId}`, `${location.origin}${location.pathname}${href('match-search', current.matchId)}`);
        }
    });
}

function show(arg) {
    const id = extractMatchId(arg);
    if (!id) {
        token++;
        current = null;
        resultEl.innerHTML = '';
        input.value = '';
        return;
    }
    input.value = String(id);
    if (current?.matchId === id) return;
    analyze(id);
}

export default { mount, show };

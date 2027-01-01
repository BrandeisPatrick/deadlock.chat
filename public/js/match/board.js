/** One match inside the talk with the coach: the score, and both teams to choose the hero the coach goes through it as. The replay is on the page of the match. */
import { $, $$, heroIcon, html, icon, on, render, skeleton } from '../core/ui.js';
import { ensureHeroes, hero } from '../core/assets.js';
import { getMatch } from '../core/deadlock.js';
import { clock, compact } from '../lib/format.js';
import { teamName } from './words.js';

const TEAMS = [0, 1];
const show = (value) => value ?? '?';
const score = (p) => `${show(p.kills)}/${show(p.deaths)}/${show(p.assists)}`;

/** The kills of a team, null when one of them is not recorded. */
function killsOf(players, team) {
    const all = players.filter((p) => p.team === team).map((p) => p.kills);
    return all.every(Number.isFinite) ? all.reduce((sum, n) => sum + n, 0) : null;
}

function teamList(players, team, winner) {
    return html`<section class="team-${team}"><h4 class="team-key">${teamName(team)}${winner === team ? html`<span class="muted">won</span>` : ''}</h4>
        <ul>${players.filter((p) => p.team === team).map((p) => html`<li><button type="button" class="board-hero" data-board-hero="${p.slot}" aria-pressed="false" ${p.accountId ? '' : 'disabled'}>
            ${heroIcon(p.heroId, 'sm')}<span><b class="truncate">${p.hero}</b><span class="muted"><span class="sr-only">Kills, deaths, assists: </span>${score(p)} · ${p.souls === null ? '?' : compact(p.souls)}<span class="sr-only"> souls</span></span></span></button></li>`)}</ul></section>`;
}

function frame(match, players, href) {
    const [a, b] = TEAMS.map((team) => killsOf(players, team));
    return html`<div class="board-head"><p class="board-score"><b class="team-0">${teamName(0)}</b><strong>${show(a)}<span class="muted"> : </span>${show(b)}</strong><b class="team-1">${teamName(1)}</b></p>
            <p class="muted small">${match.winner === null ? 'Result unknown' : `${teamName(match.winner)} won`} after ${clock(match.durationS)}. The score is in kills.</p></div>
        <div class="board-teams">${TEAMS.map((team) => teamList(players, team, match.winner))}</div>
        <div class="board-foot"><button class="btn btn-primary" type="button" data-board-review hidden></button><a class="btn" href="${href}">Match details</a></div>`;
}

/** accountId: the player whose match it is, or null. onReview: (match row) => void, has the coach go through it as the hero that is chosen. */
export async function mountBoard(root, { matchId, accountId = null, signal, onReview }) {
    let match = null, players = [], chosen = null;

    function choose(slot) {
        chosen = players.find((p) => p.slot === slot) ?? null;
        for (const button of $$('[data-board-hero]', root)) button.setAttribute('aria-pressed', String(Number(button.dataset.boardHero) === slot));
        const button = $('[data-board-review]', root);
        button.hidden = !chosen;
        if (chosen) render(button, html`${icon('spark', 18)}Go through it as ${chosen.hero}`);
    }

    async function load() {
        render(root, html`<div class="board-wait">${skeleton(1, 'card')}</div>`);
        try {
            match = (await getMatch(matchId, { signal })).data;
            await ensureHeroes(match.players.map((p) => p.heroId));
            if (signal.aborted) return;
            players = match.players.map((p) => ({ ...p, hero: hero(p.heroId).name }));
            const own = players.find((p) => accountId && p.accountId === accountId) ?? null;
            render(root, frame(match, players, `#/match/${matchId}${own ? `?focus=${accountId}` : ''}`));
            choose(own?.slot ?? null);
        } catch (error) {
            if (signal.aborted) return;
            console.error(error);
            render(root, html`<p>${error?.name === 'ApiError' ? error.message : 'This match did not load.'}</p><div><button class="btn" type="button" data-board-again>Try again</button></div>`);
        }
    }

    on(root, 'click', '[data-board-again]', load, { signal });
    on(root, 'click', '[data-board-hero]', (event, button) => choose(Number(button.dataset.boardHero)), { signal });
    on(root, 'click', '[data-board-review]', () => {
        if (!chosen) return;
        const { accountId: who, heroId, team, notScored, kills, deaths, assists } = chosen;
        onReview({ matchId, accountId: who, heroId, win: team === match.winner, notScored, kills, deaths, assists, ready: false });
    }, { signal });
    await load();
}

/** One match inside the talk with the coach: the score, everybody on the map with playback, and both teams to follow a hero with a tap. */
import { $, $$, heroIcon, html, icon, loadStyles, on, render, skeleton } from '../core/ui.js';
import { ensureHeroes, hero } from '../core/assets.js';
import { getMatch } from '../core/deadlock.js';
import { readMetadata } from '../core/match-record.js';
import { clock, compact } from '../lib/format.js';
import { mountReplay } from './replay.js';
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
        <ul>${players.filter((p) => p.team === team).map((p) => html`<li><button type="button" class="board-hero" data-board-hero="${p.slot}" aria-pressed="false">
            ${heroIcon(p.heroId, 'sm')}<span><b class="truncate">${p.hero}</b><span class="muted"><span class="sr-only">Kills, deaths, assists: </span>${score(p)}<span class="board-souls"> · ${p.souls === null ? '?' : compact(p.souls)}<span class="sr-only"> souls</span></span></span></span></button></li>`)}</ul></section>`;
}

function frame(match, players, href) {
    const [a, b] = TEAMS.map((team) => killsOf(players, team));
    return html`<div class="board-head"><p class="board-score"><b class="team-0">${teamName(0)}</b><strong>${show(a)}<span class="muted"> : </span>${show(b)}</strong><b class="team-1">${teamName(1)}</b></p>
            <p class="muted small">${match.winner === null ? 'Result unknown' : `${teamName(match.winner)} won`} after ${clock(match.durationS)}. The score is in kills.</p></div>
        <div data-board-map></div>
        <p class="board-hint muted small">Tap a hero to follow them on the map.</p>
        <div class="board-teams">${TEAMS.map((team) => teamList(players, team, match.winner))}</div>
        <div class="board-foot"><button class="btn btn-primary" type="button" data-board-review hidden></button><a class="btn" href="${href}">Match details</a></div>`;
}

/**
 * @param {object} options
 *   matchId, accountId  the match, and the player whose match it is or null
 *   reviewed            the account whose review stands beside this, who needs no other
 *   onReview            (match row) => void; offers a review of the hero that is followed. Without it there is no such button.
 * @returns {{ seek(at), watch(at) }} both also work before the match is there
 */
export function mountBoard(root, { matchId, accountId = null, reviewed = null, signal, onReview = null }) {
    let replay = null, match = null, players = [], followed = null, waiting = null;

    function follow(slot) {
        followed = slot;
        replay?.follow(slot);
        for (const button of $$('[data-board-hero]', root)) button.setAttribute('aria-pressed', String(Number(button.dataset.boardHero) === slot));
        const player = players.find((p) => p.slot === slot), button = $('[data-board-review]', root);
        button.hidden = !onReview || !player?.accountId || player.accountId === reviewed;
        if (!button.hidden) render(button, html`${icon('spark', 18)}Go through it as ${player.hero}`);
    }

    async function load() {
        render(root, html`<div class="board-wait">${skeleton(1, 'card')}</div>`);
        try {
            match = (await getMatch(matchId, { signal })).data;
            const [metadata] = await Promise.all([readMetadata(match.archive), ensureHeroes(match.players.map((p) => p.heroId)), loadStyles('movement')]);
            if (signal.aborted) return;
            players = match.players.map((p) => ({ ...p, hero: hero(p.heroId).name }));
            const own = players.find((p) => accountId && p.accountId === accountId) ?? null;
            render(root, frame(match, players, `#/match/${matchId}${own ? `?focus=${accountId}` : ''}`));
            replay = mountReplay($('[data-board-map]', root), { players, focusId: accountId }, { signal, picker: false, readInfo: () => metadata && JSON.parse(metadata.text).match_info });
            follow(own?.slot ?? null);
            waiting?.();
        } catch (error) {
            if (signal.aborted) return;
            console.error(error);
            render(root, html`<p>${error?.name === 'ApiError' ? error.message : 'This match did not load.'}</p><div><button class="btn" type="button" data-board-again>Try again</button></div>`);
        }
    }

    on(root, 'click', '[data-board-again]', load, { signal });
    on(root, 'click', '[data-board-hero]', (event, button) => { const slot = Number(button.dataset.boardHero); follow(slot === followed ? null : slot); }, { signal });
    on(root, 'click', '[data-board-review]', () => {
        const p = players.find((row) => row.slot === followed);
        if (p) onReview({ matchId, accountId: p.accountId, heroId: p.heroId, win: p.team === match.winner, notScored: p.notScored, kills: p.kills, deaths: p.deaths, assists: p.assists, ready: false });
    }, { signal });
    load();

    const later = (act) => { if (replay) act(); else waiting = act; };
    return { seek: (at) => later(() => replay.seek(at)), watch: (at) => later(() => replay.watch(at)) };
}

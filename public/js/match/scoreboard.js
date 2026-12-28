/** Both teams: a team switch and tappable rows on phones, one sortable table on wide screens. */
import { heroIcon, html, icon, rankTag, segmented } from '../core/ui.js';
import { clock, compact, num } from '../lib/format.js';
import { detailsView } from './details.js';
import { isGraded } from './grades.js';
import { isBrawl, isPrivate } from './words.js';

/** Awards shown after the match. Phones have room for the first one only. */
const award = (p, wide) => (p.mvp === 1 ? 'MVP' : p.mvp && wide ? 'Key player' : '');

/** The rank on match day where the game recorded it, else today's. */
const rankOf = (p) => p.rankOnDay ?? p.rank;

const kdaOf = (p) => (p.kills + p.assists) / Math.max(1, p.deaths);

/** Columns of the wide table: [key, label, value to sort by, text]. */
const COLUMNS = [
    ['rank', 'Rank', (p) => rankOf(p)?.badge ?? 0],
    ['kda', 'K/D/A', kdaOf, (p) => [p.kills, p.deaths, p.assists].map(num).join('/')],
    ['souls', 'Souls a minute', (p) => p.soulsPerMin, (p) => num(p.soulsPerMin)],
    ['damage', 'Damage', (p) => p.heroDamage, (p) => num(p.heroDamage)],
    ['objective', 'Objective damage', (p) => p.objectiveDamage, (p) => num(p.objectiveDamage)]
];
export const isSortKey = (key) => key === 'player' || COLUMNS.some(([name]) => name === key);

const teamTitle = (team) => team.won == null ? team.name : `${team.name}, ${team.won ? 'won' : 'lost'}`;

/** Focus and awards are words, so they do not depend on colour. */
function tags(p, wide) {
    const prize = award(p, wide);
    return html`${p.focus ? html`<span class="tag tag-focus">Focus</span>` : ''}${prize ? html`<span class="tag">${prize}</span>` : ''}${p.abandonedAt ? html`<span class="tag tag-loss">Left ${clock(p.abandonedAt)}</span>` : ''}`;
}

function rankCell(p, steps) {
    if (rankOf(p)) return rankTag(rankOf(p).badge);
    if (isPrivate(p)) return html`<span class="rank">Private</span>`;
    return p.rankKnown ? rankTag(null) : html`<span class="rank">${steps.ranks === 'pending' ? 'Loading' : 'Unknown'}</span>`;
}

function phoneRow(p, view) {
    const open = view.open.has(p.slot);
    const brawl = isBrawl(view.dossier);
    return html`<li data-key="${p.slot}" class="${p.focus ? 'is-focus' : ''}">
        <button type="button" class="list-row player-row" data-open="${p.slot}" aria-expanded="${String(open)}" aria-controls="player-${p.slot}">
            ${heroIcon(p.heroId, 'md')}
            <span class="stack-tight grow">
                <strong class="truncate">${p.name}</strong>
                <span class="player-meta">${p.hero}${tags(p, false)}</span>
            </span>
            <span class="player-numbers">
                <b>${[p.kills, p.deaths, p.assists].map(num).join('/')}</b>${brawl ? '' : html`<span><span class="sr-only">Souls </span>${compact(p.souls)}</span>`}<span><span class="sr-only">Damage </span>${compact(p.heroDamage)}</span>
            </span>
        </button>
        <div id="player-${p.slot}" ${open ? '' : html`hidden`}>${open ? detailsView(p, view) : ''}</div>
    </li>`;
}

function phone(view, order) {
    const { dossier, team } = view;
    return html`<div class="match-seg">${segmented('team', order.map((t) => [t, teamTitle(dossier.teams[t])]), team, 'Team')}</div>
        <div>
            <div class="player-columns" aria-hidden="true"><span>Player</span><span class="player-numbers"><span>K/D/A</span>${isBrawl(dossier) ? '' : html`<span>Souls</span>`}<span>Damage</span></span></div>
            <ul class="list">${dossier.players.filter((p) => p.team === team).sort((a, b) => b.souls - a.souls || b.heroDamage - a.heroDamage).map((p) => phoneRow(p, view))}</ul>
        </div>`;
}

function wideRow(p, view, columns) {
    const open = view.open.has(p.slot);
    return html`<tr data-key="${p.slot}" data-open="${p.slot}" class="${p.focus ? 'is-focus' : ''}">
            <td><button type="button" class="player-cell" aria-expanded="${String(open)}" aria-controls="player-${p.slot}">
                ${icon('chevron', 16)}${heroIcon(p.heroId, 'sm')}
                <span class="stack-tight"><strong class="truncate">${p.name}</strong><span class="player-meta">${p.hero}${tags(p, true)}</span></span>
            </button></td>
            ${columns.map(([key, , , format]) => html`<td class="${key === 'rank' ? 'words' : ''}">${key === 'rank' ? rankCell(p, view.steps) : format(p)}</td>`)}
        </tr>
        <tr data-key="open-${p.slot}" id="player-${p.slot}" class="open-row" ${open ? '' : html`hidden`}><td colspan="${columns.length + 1}">${open ? detailsView(p, view) : ''}</td></tr>`;
}

function wide(view, order) {
    const { dossier, sort } = view;
    // Street Brawl hands everyone the same souls.
    const columns = isBrawl(dossier) ? COLUMNS.filter(([key]) => key !== 'souls') : COLUMNS;
    const value = COLUMNS.find(([key]) => key === sort.key)?.[2];
    const compare = value ? (a, b) => value(a) - value(b) : (a, b) => a.name.localeCompare(b.name);
    const players = [...dossier.players].sort((a, b) => (sort.dir === 'ascending' ? compare(a, b) : compare(b, a)));
    const header = (key, label) => html`<th scope="col" class="${key === 'rank' ? 'words' : ''}" ${key === sort.key ? html`aria-sort="${sort.dir}"` : ''}><button type="button" data-sort="${key}">${label}</button></th>`;
    return html`<div class="table-wrap"><table class="table score-table">
        <thead><tr>${header('player', 'Player')}${columns.map(([key, label]) => header(key, label))}</tr></thead>
        ${order.map((team) => html`<tbody data-key="team-${team}">
            <tr class="team-row"><th scope="rowgroup" colspan="${columns.length + 1}"><span class="team-key team-${team}">${teamTitle(dossier.teams[team])}</span></th></tr>
            ${players.filter((p) => p.team === team).map((p) => wideRow(p, view, columns))}
        </tbody>`)}
    </table></div>`;
}

/** The side people look for first: the focus player's team, otherwise the winner. */
export function teamOrder({ dossier, focus }) {
    const first = focus?.team ?? (dossier.match.winner === 1 ? 1 : 0);
    return [first, 1 - first];
}

/** Says which day the ranks are from. A ranked match has none for players whose rank was still being placed. */
function rankNote({ players }) {
    const onDay = players.some((p) => p.rankOnDay);
    const today = players.some((p) => !p.rankOnDay && p.rankKnown);
    if (!onDay) return today ? 'Ranks are today\'s ranks.' : '';
    return today ? 'Ranks are from match day where the game recorded them. The others are today\'s ranks.' : 'Ranks are from match day.';
}

export function scoreboardView(view) {
    const note = rankNote(view.dossier);
    return html`<div class="section-head"><h2>Scoreboard</h2><p>${view.wide ? 'Select' : 'Tap'} a player for more</p></div>
        ${view.wide ? wide(view, teamOrder(view)) : phone(view, teamOrder(view))}
        ${!view.focus && isGraded(view.dossier) ? html`<p class="small muted">Open a player and choose "Focus on this player" to grade their match.</p>` : ''}
        ${note && view.wide ? html`<p class="small muted">${note}</p>` : ''}`;
}


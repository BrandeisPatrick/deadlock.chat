/** What the coach shows instead of saying it: players, matchups like the feed in the game, items like cards in the shop, and orders with a sign. */
import { avatar, heroIcon, html, icon, itemIcon } from '../core/ui.js';
import { hero, item } from '../core/assets.js';
import { num, pct, plural, points } from '../lib/format.js';

const SIDES = { enemy: 'Enemy', ally: 'Your team', you: 'You', unknown: '' };

/** A bar whose middle is the usual. */
function meter(label, value, usual, digits = 0) {
    if (value === null || !usual) return '';
    return html`<div><dt>${label}</dt><dd><b>${digits ? value.toFixed(digits) : num(value)}</b><span class="usual-bar" aria-hidden="true"><i style="width:${Math.min(100, (value / usual) * 50).toFixed(0)}%"></i></span><small class="sr-only">usual ${digits ? usual.toFixed(digits) : num(usual)}</small></dd></div>`;
}

function playerCard(p) {
    const name = p.accountId ? html`<a href="#/player/${p.accountId}">${p.name}</a>` : p.name;
    const about = [p.heroId ? hero(p.heroId).name : '', SIDES[p.side], p.matches ? `last ${plural(p.matches, 'match', 'matches')}` : '', p.winRate !== null ? `${pct(p.winRate, 0)} won` : ''].filter(Boolean).join(' · ');
    const meters = [meter('Souls a minute', p.soulsPerMin, p.usualSouls), meter('Kills, assists', p.fights, p.usualFights, 1), meter('Deaths', p.deaths, p.usualDeaths, 1)].filter(Boolean);
    return html`<li class="pic-player">
        ${p.heroId ? heroIcon(p.heroId) : avatar(p.picture ?? '', p.name)}
        <div class="pic-who"><h3>${name}</h3><p class="muted small">${about}</p></div>
        ${p.mains?.length ? html`<div class="pic-mains">${p.mains.map((id) => heroIcon(id, 'sm', { label: true }))}</div>` : ''}
        ${p.tags.length ? html`<p class="pic-tags">${p.tags.map((tag) => html`<span class="ticket">${tag}</span>`)}</p>` : ''}
        ${meters.length ? html`<dl class="pic-meters">${meters}</dl>` : ''}
        ${p.counter ? html`<p class="pic-counter">${icon('aim', 18)}${p.counter}</p>` : ''}
        ${!p.accountId ? html`<p class="muted small">Not found in the public data.</p>` : p.unsure ? html`<p class="muted small">Maybe somebody else with this name.</p>` : ''}
    </li>`;
}

/** One hero against another, as the game shows who got whom. */
const feedRow = ({ heroId, enemyId, rate }) => html`<li><a class="feed" href="#/matchups/${heroId}/${enemyId}">
    <span class="feed-for">${heroIcon(heroId)}<b>${hero(heroId).name}</b></span><span class="feed-against"><b>${hero(enemyId).name}</b>${heroIcon(enemyId)}</span>
    <span class="chip${rate < 0.495 ? ' chip-bad' : ''}">wins ${pct(rate)}</span></a></li>`;

const itemCard = (heroId) => ({ id, edge }) => html`<li><a class="shop-card slot-${item(id)?.slot ?? 'none'}" href="#/items?${heroId ? `hero=${heroId}&` : ''}item=${id}">
    ${itemIcon(id)}<b>${item(id)?.name ?? 'Item'}</b>${edge === null ? '' : html`<span class="chip${edge < 0 ? ' chip-bad' : ''}">${points(edge)}</span>`}</a></li>`;

/** What to do, each with its sign. */
const order = ({ sign, text }) => html`<li><i>${icon(sign === 'fight' ? 'swords' : sign, 20)}</i><span>${text}</span></li>`;

const shelf = (title, content) => html`<section class="pic"><h3 class="pic-title">${title}</h3>${content}</section>`;

/** The pictures of an answer; '' when it has none. */
export function pictures({ steps, matchups, items, players, phases = [], heroId = null }) {
    return html`${steps.length ? html`<ul class="pic-steps">${steps.map(order)}</ul>` : ''}
        ${matchups.length ? html`<ul class="pic-feed">${matchups.map(feedRow)}</ul>` : ''}
        ${items.length ? shelf('Buy', html`<ul class="pic-shop">${items.map(itemCard(heroId))}</ul>`) : ''}
        ${phases.map((phase) => shelf(phase.label, html`<ul class="pic-shop">${phase.items.map(itemCard(heroId))}</ul>`))}
        ${players.length ? html`<ul class="pic-players">${players.map(playerCard)}</ul>` : ''}`;
}

/** What the small numbers on the pictures mean, only for those that are there. */
export function legend({ items, players, phases = [] }) {
    return [items.length || phases.length ? 'The points are extra wins in a hundred matches.' : '', players.some((p) => p.usualSouls) ? 'The mark on a bar is what others do on the same heroes.' : ''].filter(Boolean).join(' ');
}

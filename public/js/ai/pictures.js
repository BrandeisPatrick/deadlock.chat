/** What the coach shows instead of saying it: players, matchups like the feed in the game, items like cards in the shop, and orders with a sign. */
import { avatar, heroIcon, html, icon, itemIcon, resultWord, tierMark } from '../core/ui.js';
import { hero, item } from '../core/assets.js';
import { num, pct, plural, points, safeUrl, timeAgo } from '../lib/format.js';
import { KIND_NAMES } from '../lib/kinds.js';
import { TRAIT_NAMES, traitTier, weakest } from '../lib/style.js';

/** The most dangerous players come first. The others wait behind a button. */
const OPEN = 2;
const SIDES = { enemy: 'Enemy', ally: 'Your team', you: 'You', unknown: '' };

/** A bar whose middle is the usual. */
function meter(label, value, usual, digits = 0) {
    if (value === null || !usual) return '';
    return html`<div><dt>${label}</dt><dd><b>${digits ? value.toFixed(digits) : num(value)}</b><span class="usual-bar" aria-hidden="true"><i style="width:${Math.min(100, (value / usual) * 50).toFixed(0)}%"></i></span><small class="sr-only">usual ${digits ? usual.toFixed(digits) : num(usual)}</small></dd></div>`;
}

/** How the number of a trait is read. */
const AMOUNTS = {
    aim: (n) => pct(n, 0), damage: (n) => `${num(n)} a min`, farm: (n) => `${num(n)} a min`, objectives: (n) => `${num(n)} a min`,
    survival: (n) => `${n.toFixed(1)} deaths`, denies: (n) => `${n.toFixed(1)} a match`
};

/** What a player is good and bad at, a letter each. The weakest is marked. */
function traitList(traits) {
    const weak = weakest(traits);
    return html`<ul class="pic-traits">${traits.map((t) => html`<li class="${t === weak ? 'is-weak' : ''}">${tierMark({ tier: traitTier(t) }, 'sm')}<div><b>${TRAIT_NAMES[t.key]}</b><small>${AMOUNTS[t.key](t.value)}</small>${t === weak ? html`<span class="sr-only">, the weakest</span>` : ''}</div></li>`)}</ul>`;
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
        ${p.traits?.length ? traitList(p.traits) : meters.length ? html`<dl class="pic-meters">${meters}</dl>` : ''}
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

/** A hero to play, as a wanted poster, with the kinds that say why. */
const wanted = ({ heroId, rate, kinds = [] }) => html`<li><a class="wanted" href="#/matchups/${heroId}">${heroIcon(heroId, 'lg')}<b>${hero(heroId).name}</b>${kinds.length ? html`<small>${kinds.map((kind) => KIND_NAMES[kind]).join(' · ')}</small>` : ''}<span class="chip">wins ${pct(rate)}</span></a></li>`;

/** One hero alone: large, with their picture and what they are in a few words. */
function spotlight({ heroId, rate, kinds = [] }) {
    const { name, role, card } = hero(heroId);
    return html`<a class="spotlight" href="#/matchups/${heroId}">${card ? html`<img src="${safeUrl(card)}" alt="" width="280" height="380" decoding="async">` : heroIcon(heroId, 'lg')}
        <b>${name}</b>${kinds.length ? html`<span class="spotlight-kinds">${kinds.map((kind) => html`<span class="ticket">${KIND_NAMES[kind]}</span>`)}</span>` : ''}${role ? html`<small>${role}</small>` : ''}<span class="chip">wins ${pct(rate)}</span></a>`;
}

/** The signs that are called something else in the set of icons. */
const DRAWN = { fight: 'swords', carry: 'farm', tank: 'defend', support: 'group', easy: 'star', hard: 'alert' };
const drawn = (name, size) => icon(DRAWN[name] ?? name, size);

/** What the coach can ask for that does not fit on a few buttons. */
const PICKS = { hero: ['heroes', 'Choose a hero'], player: ['search', 'Find a player'] };

/** A question of the coach with a button for each answer. kind: the common question that a button goes on with; without it the answer goes to the coach. said: the reply above it, which is not said twice. With pick there is one more button, which opens a list to choose from. */
export const choices = ({ text, options, kind = '', pick = null }, said) => html`<div class="choice" role="group" aria-label="${text}">${text === said ? '' : html`<p>${text}</p>`}<ul>${options.map((option, i) => html`<li>
    <button class="btn" type="button" data-choice="${i}" data-kind="${kind}">${option.player ? avatar(option.player.picture, option.player.name, 'sm') : typeof option.picture === 'number' ? heroIcon(option.picture, 'sm') : drawn(option.picture, 22)}<span>${option.text}</span></button></li>`)}${pick ? html`<li><button class="btn" type="button" data-pick="${pick}" data-kind="${kind}">${icon(PICKS[pick][0], 22)}<span>${PICKS[pick][1]}</span></button></li>` : ''}</ul></div>`;

/** A match for the coach to go through. */
const matchCard = (m) => html`<li><button class="pick-match" type="button" data-match="${m.matchId}">${heroIcon(m.heroId)}
    <span class="grow stack-tight"><b class="truncate">${hero(m.heroId).name}</b><span class="muted small">${resultWord(m)} · ${timeAgo(m.at)}</span></span>
    <span class="stack-tight pick-numbers"><b><span class="sr-only">Kills, deaths, assists: </span>${m.kills}/${m.deaths}/${m.assists}</b>${m.ready ? html`<span class="muted small">${icon('check', 14)}Ready</span>` : ''}</span>${icon('chevron', 16)}</button></li>`;

/** What to do, each with its sign. */
const order = ({ sign, text }) => html`<li><i>${drawn(sign, 20)}</i><span>${text}</span></li>`;

const shelf = (title, content) => html`<section class="pic"><h3 class="pic-title">${title}</h3>${content}</section>`;

/** The pictures of an answer; '' when it has none. */
export function pictures({ steps, heroes, matchups, items, players, phases = [], matches = [], heroId = null }) {
    const [first, rest] = players.length > OPEN + 1 ? [players.slice(0, OPEN), players.slice(OPEN)] : [players, []];
    const orders = steps.length ? html`<ul class="pic-steps">${steps.map(order)}</ul>` : '', alone = players.length === 1;
    return html`${alone ? '' : orders}
        ${heroes.length === 1 ? spotlight(heroes[0]) : heroes.length ? html`<ul class="pic-wanted">${heroes.map(wanted)}</ul>` : ''}
        ${matches.length ? html`<ul class="pick-matches">${matches.map(matchCard)}</ul>` : ''}
        ${matchups.length ? html`<ul class="pic-feed">${matchups.map(feedRow)}</ul>` : ''}
        ${items.length ? shelf('Buy', html`<ul class="pic-shop">${items.map(itemCard(heroId))}</ul>`) : ''}
        ${phases.map((phase) => shelf(phase.label, html`<ul class="pic-shop">${phase.items.map(itemCard(heroId))}</ul>`))}
        ${first.length ? html`<ul class="pic-players">${first.map(playerCard)}</ul>` : ''}${alone ? orders : ''}
        ${rest.length ? html`<details class="pic-more"><summary>${plural(rest.length, 'more player')}${icon('chevron', 16)}</summary><ul class="pic-players">${rest.map(playerCard)}</ul></details>` : ''}`;
}

/** What the small print under the pictures says, only for those that are there. */
export function legend({ items, players, phases = [], matches = [], against = null }) {
    const rated = phases.length || items.some(({ edge }) => edge !== null);
    return [matches.some((m) => !m.ready && !m.look) ? 'You get three new reviews a day. Ready ones do not count.' : '', !rated ? '' : against ? `The points say how much better an item does against ${hero(against).name} than usual, not how often it wins.` : 'The points say how much more an item wins than others of its price.', players.some((p) => p.traits?.length) ? 'The letters compare the last 50 matches with other players on the same heroes. S is the top tenth, D the bottom quarter. The weakest is orange.' : '',
        players.some((p) => p.usualSouls && !p.traits?.length) ? 'The mark on a bar is what others do on the same heroes.' : ''].filter(Boolean).join(' ');
}

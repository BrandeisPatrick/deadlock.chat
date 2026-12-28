/** Pieces of the draft screen. Each function returns a fragment. */
import { edgeText, heroIcon, html, icon, segmented, skeleton } from '../core/ui.js';
import { hero } from '../core/assets.js';
import { pct, plural, points } from '../lib/format.js';
import { partsInPoints, suggestionReasons, threats } from './insight.js';
import { DRAFT_ACCURACY, HERO_ONLY_ACCURACY } from '../lib/stats.js';

export const TEAM_SIZE = 6;
const SUGGESTIONS = 8;
const THREATS = 5;

const names = (ids) => ids.map((id) => hero(id).name).join(' and ');

export function teamSlots(side, title, team) {
    return html`<section class="draft-team"><h2>${title}</h2><div class="draft-slots">${Array.from({ length: TEAM_SIZE }, (_, i) => {
        const id = team[i];
        return id
            ? html`<button type="button" class="draft-slot" data-slot="${side}" data-hero="${id}" data-key="${side}${i}" aria-label="${hero(id).name}, change or remove">${heroIcon(id, 'lg')}<span>${hero(id).name}</span></button>`
            : html`<button type="button" class="draft-slot draft-slot-empty" data-slot="${side}" data-key="${side}${i}" aria-label="Add a hero to ${title.toLowerCase()}"><b>${icon('plus')}</b><span>Add</span></button>`;
    })}</div></section>`;
}

/** model is null while loading; missing names the parts that did not load. */
export function estimate({ model, yours, enemies, missing, pending, unrated }) {
    const picked = yours.length + enemies.length;
    const result = model && picked ? model.predict(yours, enemies) : { chance: 0.5, logOdds: 0, parts: { heroes: 0, counters: 0, synergy: 0 } };
    const parts = partsInPoints(result);
    const part = (label, value, key) => html`<div><dt>${label}</dt><dd>${missing.includes(key) ? 'Not loaded' : pending.includes(key) ? '…' : edgeText(value)}</dd></div>`;
    const share = pct(result.chance);
    return html`<h2>Your chance to win</h2>
        <div class="draft-chance"><strong class="mono">${share}</strong><span class="muted">${picked ? `${picked} of ${TEAM_SIZE * 2} heroes picked` : 'Even, before any picks'}</span></div>
        <div class="draft-bar" role="img" aria-label="Your side ${share}, enemy ${pct(1 - result.chance)}"><i style="width:${(result.chance * 100).toFixed(1)}%"></i></div>
        ${picked ? html`<dl class="draft-points">${part('Hero strength', parts.heroes, 'heroStats')}${part('Matchups', parts.counters, 'counters')}${part('Teamwork', parts.synergy, 'synergy')}</dl>
            <p class="muted small">Points above or below 50%. ${picked < TEAM_SIZE * 2 ? 'Empty slots count as an average hero. ' : ''}${unrated.length ? `Too few matches for ${names(unrated)}, counted as average. ` : ''}</p>`
        : html`<p>Tap a slot to add the heroes you see, or take a suggestion below.</p>`}
        <p class="muted small">A draft decides little. In a test on 6,000 later matches this estimate called ${pct(DRAFT_ACCURACY)} of winners; hero win rates alone called ${pct(HERO_ONLY_ACCURACY)}.</p>`;
}

function reasonText(reason) {
    if (reason.kind === 'strength') return `wins ${pct(reason.rate)} overall`;
    return `${reason.kind === 'against' ? 'strong against' : 'works with'} ${names(reason.heroes)}`;
}
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

export function suggestions({ model, side, yours, enemies, playable }) {
    const [team, others] = side === 'a' ? [yours, enemies] : [enemies, yours];
    const head = html`<div class="section-head"><h2>Next pick</h2></div>${segmented('side', [['a', 'Your team'], ['b', 'Enemy team']], side, 'Suggest a pick for')}`;
    if (!model) return html`${head}${skeleton(SUGGESTIONS)}`;
    if (team.length >= TEAM_SIZE) return html`${head}<p class="muted">This team is full. Tap a hero above to change it.</p>`;
    const best = model.suggest(team, others, playable).slice(0, SUGGESTIONS);
    return html`${head}
        <p class="muted small">${side === 'a' ? 'How much each hero raises your chance, in points.' : 'What the enemy would gain, in points. Good candidates to ban or take first.'}</p>
        <ol class="list">${best.map((s, i) => html`<li><button type="button" class="list-row" data-add="${s.heroId}" data-key="add-${i}">${heroIcon(s.heroId)}
            <span class="grow stack-tight"><strong><span class="sr-only">Add </span>${hero(s.heroId).name}</strong><span class="meta">${sentence(suggestionReasons(model, s, team, others).map(reasonText).join(', ') || `wins ${pct(model.rates.get(s.heroId))} overall`)}</span></span>
            ${edgeText(s.gain)}${icon('plus')}</button></li>`)}</ol>`;
}

export function threatList({ model, yours, enemies, playable }) {
    if (!model || !yours.length) return '';
    const open = enemies.length < TEAM_SIZE;
    const candidates = open ? playable.filter((id) => !yours.includes(id)) : enemies;
    const worst = threats(model, yours, candidates).slice(0, THREATS);
    return html`<h2>Worst matchups for your picks</h2>
        <p class="muted small">Points your side loses to this hero's matchups with your picks, whatever the hero's overall strength.${open ? ' A weak hero in this list can still be good news for you: "Next pick" for the enemy team shows what would hurt you most.' : ''}</p>
        ${worst.length ? html`<ul class="list">${worst.map((t) => html`<li class="list-row">${heroIcon(t.heroId)}
            <span class="grow stack-tight"><strong>${hero(t.heroId).name}</strong><span class="meta">${enemies.includes(t.heroId) ? 'Picked by the enemy' : 'Not picked yet'}${t.victims.length ? `, worst for ${names(t.victims)}` : ''}</span></span>
            ${edgeText(-t.cost)}</li>`)}</ul>`
        : html`<p>${open ? 'No hero has a matchup edge on your picks worth naming.' : 'None of the enemy picks has a matchup edge on your team worth naming.'}</p>`}`;
}

/** Effect that gets the strongest tint. */
const GRID_MAX = 0.015;

export function matchupGrid({ model, yours, enemies, linkTo }) {
    if (!model || yours.length < TEAM_SIZE || enemies.length < TEAM_SIZE) return '';
    return html`<h2>Every matchup</h2>
        <p class="muted small">Your heroes are the rows, theirs the columns. A plus is good for your hero, in points of win chance. Tap a number for the head to head.</p>
        <div class="table-wrap"><table class="draft-grid">
            <caption class="sr-only">Matchup effect of each of your heroes against each enemy, in points</caption>
            <thead><tr><td></td>${enemies.map((id) => html`<th scope="col">${heroIcon(id, 'md', { label: true })}<span class="only-wide">${hero(id).name}</span></th>`)}</tr></thead>
            <tbody>${yours.map((mine) => html`<tr><th scope="row">${heroIcon(mine, 'md')}<span>${hero(mine).name}</span></th>${enemies.map((enemy) => {
                const value = model.edge(mine, enemy);
                const text = points(value);
                const tone = Number(text.replace('−', '-')) === 0 ? '' : value > 0 ? 'pos' : 'neg';
                return html`<td class="${tone}" style="--tint:${Math.round(Math.min(1, Math.abs(value) / GRID_MAX) * 75)}%"><a href="${linkTo(`/matchups/${mine}/${enemy}`)}">${text}</a></td>`;
            })}</tr>`)}</tbody>
        </table></div>`;
}

/** label: 'Matchup' or 'Teamwork'. */
export function partFailed(label) {
    return html`<div class="notice notice-error" role="alert"><strong>${label} numbers did not load</strong><p>The estimate and the suggestions leave them out for now.</p><button class="btn" type="button" data-retry>Try again</button></div>`;
}

export function thinNotice(sample) {
    return html`<div class="notice"><strong>Few matches with these filters</strong><p>There are about ${plural(sample, 'match', 'matches')} per matchup, too few to know most effects. Matchups and teamwork are kept close to zero here. More days or all ranks tell you more.</p></div>`;
}

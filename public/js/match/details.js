/** What opens under a player in the scoreboard. */
import { heroIcon, html, itemIcon } from '../core/ui.js';
import { clock, compact, num, pct } from '../lib/format.js';
import { isBrawl, isPrivate } from './words.js';

const INCOME_LABELS = {
    kills: 'Kills and assists', lane: 'Lane troopers', jungle: 'Jungle', objectives: 'Objectives', urn: 'Soul Urn', crates: 'Crates and statues', other: 'Other'
};

function experienceText(p, { dossier, steps }) {
    if (isPrivate(p)) return 'This account is private, so its rank, history and experience are unknown.';
    if (!p.experience) return steps.experience === 'pending' ? `Loading earlier games on ${p.hero}.` : `Earlier games on ${p.hero} are unknown, because they did not load.`;
    const { matches, winRate, days } = p.experience;
    const scope = ` in the ${days} days up to the day before this match`;
    const kind = isBrawl(dossier) ? 'Street Brawl' : 'Standard';
    if (!matches) return `No ${kind} games on ${p.hero}${scope}.`;
    return `${num(matches)} ${kind} ${matches === 1 ? 'game' : 'games'} on ${p.hero}${scope}, ${pct(winRate, 0)} won.`;
}

function numbers(p, { wide, dossier }) {
    const rows = [
        ...(isBrawl(dossier) ? [] : [['Souls per minute', num(p.soulsPerMin)]]),
        // The wide table already has these as columns.
        ...(wide ? [] : [
            ['Kill participation', pct(p.killParticipation, 0)], ['Hero damage', num(p.heroDamage)], ['Objective damage', num(p.objectiveDamage)],
            ['Healing', num(p.healing)], ['Last hits', num(p.lastHits)], ['Denies', num(p.denies)]
        ]),
        ['Damage taken', num(p.damageTaken)],
        ['Accuracy', pct(p.accuracy ?? NaN, 0)],
        ['Level', num(p.level)]
    ];
    return html`<dl class="pairs">${rows.map(([label, value]) => html`<div><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>`;
}

function items(p) {
    if (!p.items.length) return html`<p class="muted">No items bought.</p>`;
    return html`<ol class="build">${p.items.map((i) => html`<li>${itemIcon(i.id, 'sm')}<span class="stack-tight"><strong>${i.name}</strong><span class="small muted"><span class="mono">${clock(i.at)}</span>, tier ${i.tier}<span class="sr-only"> ${i.slot}</span>${i.soldAt ? html`, sold <span class="mono">${clock(i.soldAt)}</span>` : ''}</span></span></li>`)}</ol>
        ${p.components.length ? html`<p class="small muted">Items later built into bigger ones are not listed.</p>` : ''}`;
}

/** One row per ability in the order they were unlocked, with the time of each upgrade. */
function abilities(p) {
    const ids = [...new Set(p.abilities.map((a) => a.id))];
    const rows = ids.map((id) => p.abilities.filter((a) => a.id === id));
    if (!rows.length) return html`<p class="muted">Not in the record.</p>`;
    return html`<table class="skills">
        <thead><tr><th scope="col">Ability</th><th scope="col">Unlock</th><th scope="col">Tier 1</th><th scope="col">Tier 2</th><th scope="col">Tier 3</th></tr></thead>
        <tbody>${rows.map((points) => html`<tr><th scope="row">${points[0].name}</th>${[0, 1, 2, 3].map((i) => html`<td>${points[i] ? clock(points[i].at) : '–'}</td>`)}</tr>`)}</tbody>
    </table>`;
}

function income(p) {
    const rows = Object.entries(p.income).filter(([, souls]) => souls > 0).sort((a, b) => b[1] - a[1]);
    if (!rows.length) return html`<p class="muted">Not in the record.</p>`;
    const total = rows.reduce((sum, [, souls]) => sum + souls, 0);
    return html`<ul class="income">${rows.map(([source, souls]) => html`<li><span>${INCOME_LABELS[source]}</span><i style="--share:${(souls / rows[0][1]).toFixed(3)}" aria-hidden="true"></i><b class="mono">${compact(souls)}</b><span class="mono muted">${pct(souls / total, 0)}</span></li>`)}</ul>`;
}

function deaths(p, dossier) {
    if (!p.deathLog.length) return html`<p class="muted">Did not die.</p>`;
    const bySlot = new Map(dossier.players.map((o) => [o.slot, o]));
    return html`<ol class="deaths">${p.deathLog.map(({ at, by }) => {
        const killer = by === p.slot ? null : bySlot.get(by);
        return html`<li><span class="mono">${clock(at)}</span>${killer ? html`${heroIcon(killer.heroId, 'xs')}${killer.hero}` : html`<span class="muted">No killer recorded</span>`}</li>`;
    })}</ol>`;
}

export function detailsView(p, view) {
    const { dossier } = view;
    const block = (title, body, name) => html`<section class="detail detail-${name}"><h3>${title}</h3>${body}</section>`;
    return html`<div class="details">
        <div class="detail detail-lead">
            <p>${experienceText(p, view)}</p>
            ${isPrivate(p) ? '' : html`<div class="row row-wrap">
                <button class="btn" type="button" data-focus="${p.focus ? '' : p.accountId}">${p.focus ? 'Remove the focus' : 'Focus on this player'}</button>
                <a class="btn" href="#/player/${p.accountId}">Open profile</a>
            </div>`}
        </div>
        ${block('Numbers', numbers(p, view), 'numbers')}
        ${block('Items in buying order', items(p), 'items')}
        ${block('Ability points', abilities(p), 'skills')}
        ${isBrawl(dossier) ? '' : block('Souls by source', income(p), 'income')}
        ${block(`Deaths (${p.deathLog.length})`, deaths(p, dossier), 'deaths')}
    </div>`;
}

/** What opens under a player in the scoreboard. */
import { heroIcon, html, icon, itemIcon } from '../core/ui.js';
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

function damage(p, dossier) {
    if (!p.damageBreakdown) return html`<p class="small muted">Hero damage breakdown unavailable.</p>`;
    const { byType, byTarget } = p.damageBreakdown;
    const pairs = (rows) => html`<dl class="pairs">${rows.map(([label, value]) => html`<div><dt>${label}</dt><dd>${num(value)}</dd></div>`)}</dl>`;
    return html`<details class="detail-damage">
        <summary>Hero damage breakdown</summary>
        <p class="small muted">Each list breaks down the same ${num(p.heroDamage)} damage.</p>
        <h4>By type</h4>${pairs(Object.entries(byType))}
        <h4>By opponent</h4>${pairs(byTarget.map(({ slot, damage }) => [dossier.players.find((o) => o.slot === slot)?.hero ?? 'Unknown', damage]))}
    </details>`;
}

function numbers(p, { wide, dossier }) {
    const rows = [
        ...(isBrawl(dossier) ? [] : [['Net worth', num(p.souls)], ['Souls per minute', num(p.soulsPerMin)]]),
        // The wide table already has these as columns.
        ...(wide ? [] : [
            ['Kill participation', pct(p.killParticipation, 0)], ['Hero damage', num(p.heroDamage)], ['Objective damage', num(p.objectiveDamage)],
            ['Healing', num(p.healing)], ['Last hits', num(p.lastHits)], ['Denies', num(p.denies)]
        ]),
        ['Damage taken', num(p.damageTaken)],
        ['Accuracy', pct(p.accuracy ?? NaN, 0)],
        ['Level', num(p.level)]
    ];
    return html`<dl class="pairs">${rows.map(([label, value]) => html`<div><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>${damage(p, dossier)}`;
}

function items(p) {
    if (!p.items.length) return html`<p class="muted">${p.purchasesKnown ? 'No completed shop items listed.' : 'Purchase details unavailable.'}</p>`;
    return html`<ol class="build">${p.items.map((i) => html`<li>${itemIcon(i.id, 'sm')}<span class="stack-tight"><strong>${i.name}</strong><span class="small muted"><span class="mono">${clock(i.at)}</span>, tier ${i.tier}<span class="sr-only"> ${i.slot}</span>${i.soldAt ? html`, sold <span class="mono">${clock(i.soldAt)}</span>` : ''}</span></span></li>`)}</ol>
        ${p.components.length ? html`<p class="small muted">Items later built into bigger ones are not listed.</p>` : ''}`;
}

/** One row per ability in the order they were unlocked, with the time of each upgrade. */
function abilities(p) {
    const ids = [...new Set(p.abilities.map((a) => a.id))];
    const rows = ids.map((id) => p.abilities.filter((a) => a.id === id));
    if (!rows.length) return html`<p class="muted">Not in the record.</p>`;
    return html`<table class="skills">
        <thead><tr><th scope="col">Ability</th><th scope="col">Unlock</th><th scope="col">Upgrades in order</th></tr></thead>
        <tbody>${rows.map((points) => {
            const unlock = points.find((point) => !point.upgrade);
            const upgrades = points.filter((point) => point.upgrade).map((point) => clock(point.at));
            return html`<tr><th scope="row">${points[0].name}</th><td>${unlock ? clock(unlock.at) : '–'}</td><td>${upgrades.join(' · ') || '–'}</td></tr>`;
        })}</tbody>
    </table>`;
}

function income(p) {
    const rows = Object.entries(p.income ?? {}).filter(([, souls]) => souls > 0).sort((a, b) => b[1] - a[1]);
    if (!rows.length) return html`<p class="muted">Not in the record.</p>`;
    const total = rows.reduce((sum, [, souls]) => sum + souls, 0);
    return html`<ul class="income">${rows.map(([source, souls]) => html`<li><span>${INCOME_LABELS[source]}</span><i style="--share:${(souls / rows[0][1]).toFixed(3)}" aria-hidden="true"></i><b class="mono">${compact(souls)}</b><span class="mono muted">${pct(souls / total, 0)}</span></li>`)}</ul>`;
}

function deaths(p, dossier) {
    if (!p.deathLog.length) return html`<p class="muted">${p.deaths === 0 ? 'Did not die.' : 'Death details unavailable.'}</p>`;
    const bySlot = new Map(dossier.players.map((o) => [o.slot, o]));
    return html`<ol class="deaths">${p.deathLog.map(({ at, by }) => {
        const killer = by === p.slot ? null : bySlot.get(by);
        return html`<li><span class="mono">${clock(at)}</span>${killer ? html`${heroIcon(killer.heroId, 'xs')}${killer.hero}` : html`<span class="muted">No killer recorded</span>`}</li>`;
    })}</ol>`;
}

export function detailsView(p, view) {
    const { dossier } = view;
    const block = (title, body, name) => view.wide || name === 'numbers'
        ? html`<section class="detail detail-${name}"><h3>${title}</h3>${body}</section>`
        : html`<details class="detail-fold detail-${name}" data-key="${name}-${p.slot}"><summary>${title}${icon('chevron', 16)}</summary><div class="detail">${body}</div></details>`;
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
        ${block(Number.isFinite(p.deaths) ? `Deaths (${p.deaths})` : 'Death log', deaths(p, dossier), 'deaths')}
    </div>`;
}

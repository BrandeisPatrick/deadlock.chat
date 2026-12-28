/** The answer first: who won, the score, and how the focus player did. */
import { gradeTile, heroIcon, html, icon, tierRule } from '../core/ui.js';
import { hero } from '../core/assets.js';
import { clock, compact, num, pct, plural, safeUrl } from '../lib/format.js';
import { gradesOf, isGraded } from './grades.js';
import { ENOUGH } from '../lib/tiers.js';
import { headline, isBrawl, modeText, teamName } from './words.js';

/** Two teams facing each other. rows: [{ label, values: [team 1, team 2], note }]; words: heading per team. */
export function versus(rows, { words = [teamName(0), teamName(1)], caption }) {
    const head = (team) => html`<th scope="col"><span class="team-key team-${team}">${words[team]}</span></th>`;
    return html`<table class="versus">
        <caption class="sr-only">${caption}</caption>
        <thead><tr>${head(0)}<td></td>${head(1)}</tr></thead>
        <tbody>${rows.map(({ label, values, note }) => html`<tr>
            <td>${values[0]}</td>
            <th scope="row">${label}${note ? html`<small>${note}</small>` : ''}</th>
            <td>${values[1]}</td>
        </tr>`)}</tbody>
    </table>`;
}

/** What the letters compare with, in one line. */
function comparison(p, { dossier, own }) {
    if (isBrawl(dossier)) return html`<p class="small muted">No letters: they compare Standard matches, and this was a Street Brawl.</p>`;
    if (!isGraded(dossier)) return html`<p class="small muted">No letters: they compare ranked and unranked matches only.</p>`;
    if (own?.failed) return html`<p class="small muted">No letters: the earlier matches of this player did not load.</p>`;
    if (!own?.past) return html`<p class="small muted">Comparing with earlier ${p.hero} matches.</p>`;
    const count = own.past.length;
    if (count < ENOUGH) return html`<p class="small muted">No letters yet: ${count ? `only ${plural(count, 'earlier match', 'earlier matches')}` : 'no earlier matches'} on ${p.hero}. They start after ${ENOUGH}.</p>`;
    return html`<p class="grade-basis">Compared with this player's own last ${count} matches on ${p.hero}</p>
        ${tierRule(`Each number is measured against the same player's Standard matches on ${p.hero} before this one, up to 20 of them, not against other players. Souls and damage are compared per minute, so long and short matches count the same.`)}`;
}

/** The four numbers people ask about. Everything else about a player opens from the scoreboard. */
function reportCard(p, view) {
    const { dossier } = view;
    const brawl = isBrawl(dossier);
    const grades = gradesOf(p, view);
    const minutes = dossier.match.durationS / 60;
    const perMinute = (value) => (Number.isFinite(value) && minutes > 0 ? `${num(value / minutes)} a minute` : '');
    const tile = (label, value, note, grade) => gradeTile(label, value, grade ? `beats ${grade.beaten} of ${grade.of}` : note, grade);
    return html`<div class="match-focus">
        <dl class="grades">
            ${tile('K/D/A', [p.kills, p.deaths, p.assists].map(num).join('/'), Number.isFinite(p.killParticipation) ? `${pct(p.killParticipation, 0)} of kills` : '', grades.kda)}
            ${brawl ? tile('Healing', num(p.healing), perMinute(p.healing)) : tile('Souls a minute', num(p.soulsPerMin), `${num(p.souls)} total`, grades.souls)}
            ${tile('Damage', num(p.heroDamage), perMinute(p.heroDamage), grades.damage)}
            ${tile('Objectives', num(p.objectiveDamage), 'damage dealt', grades.objective)}
        </dl>
        ${comparison(p, view)}
    </div>`;
}

function warnings(dossier, focus) {
    const left = dossier.players.filter((p) => p.abandonedAt).map((p) => `${p.name} (${p.hero}) left at ${clock(p.abandonedAt)}.`);
    const unscored = dossier.players.filter((p) => p.notScored);
    if (dossier.match.notScored) left.unshift('This match was not scored.');
    else if (focus?.notScored) left.push(`The game does not count this match for ${focus.name}, neither as a win nor as a loss.`);
    else if (unscored.length) left.push(`The game does not count this match for ${plural(unscored.length, 'player')} of ${teamName(unscored[0].team)}, neither as a win nor as a loss.`);
    return left.length ? html`<p class="match-warning">${icon('alert')}<span>${left.join(' ')}</span></p>` : '';
}

export function resultView(view) {
    const { dossier, focus, saved, steps } = view;
    const { match, teams, players } = dossier;
    const brawl = isBrawl(dossier);
    const date = new Date(match.startedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    const nameless = steps.profiles === 'pending';
    const suggestions = focus ? [] : players.filter((p) => saved.has(p.accountId));
    const score = [
        { label: 'Kills', values: teams.map((t) => num(t.kills)) },
        ...(brawl
            ? [...(match.rounds ? [{ label: 'Rounds', values: teams.map((t) => num(t.rounds)) }] : []), { label: 'Hero damage', values: teams.map((t) => compact(t.heroDamage)) }]
            : [{ label: 'Souls', values: teams.map((t) => compact(t.souls)) }])
    ];
    const card = focus && safeUrl(hero(focus.heroId).card);
    const outcome = focus?.won == null ? '' : focus.won ? 'Won' : 'Lost';
    return html`<header class="match-head${card ? ' has-card' : ''}">
            <div class="match-title">
                <h1 tabindex="-1">${outcome ? html`<span class="match-outcome is-${outcome.toLowerCase()}">${outcome}</span><span class="sr-only"> as </span><span class="match-hero">${focus.hero}</span>` : headline(dossier, focus)}</h1>
                <p>${focus ? html`${teamName(focus.team)}${nameless ? '' : html` · <bdi>${focus.name}</bdi>`}<br>` : ''}${clock(match.durationS)} · ${modeText(match)}<br><span class="match-date">${date}</span></p>
            </div>
            ${card ? html`<img class="match-card" src="${card}" alt="" width="280" height="380" decoding="async">` : ''}
            <button class="icon-btn match-share" type="button" data-share aria-label="Share match">${icon('share')}</button>
        </header>
        ${warnings(dossier, focus)}
        <div class="match-score ${focus ? 'has-focus' : ''}">
            ${versus(score, { words: teams.map((t) => t.won == null ? t.name : `${t.name} ${t.won ? 'won' : 'lost'}`), caption: 'Final score' })}
            ${focus ? reportCard(focus, view) : ''}
        </div>
        ${suggestions.length ? html`<div class="row row-wrap"><span class="muted">See it from one side:</span>${suggestions.map((p) => html`<button class="btn" type="button" data-focus="${p.accountId}">${heroIcon(p.heroId, 'xs')}${p.name}</button>`)}</div>` : ''}`;
}

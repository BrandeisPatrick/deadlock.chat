/** The answer first: who won, the score, and how the focus player did. */
import { heroIcon, html, icon, stat } from '../core/ui.js';
import { clock, compact, fixed, num, pct, plural } from '../lib/format.js';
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

/** Averages come from Standard matches, so Street Brawl shows the player's numbers alone. */
function focusStats(p, { dossier, steps }) {
    const brawl = isBrawl(dossier);
    const loading = !p.typical && steps.meta === 'pending';
    const average = (value) => {
        if (brawl) return '';
        if (p.typical) return `Average ${value(p.typical)}`;
        return loading ? 'Average …' : 'No average';
    };
    return html`<div class="match-focus">
        <dl class="stats">
            ${stat('K/D/A', [p.kills, p.deaths, p.assists].map(num).join('/'), average((t) => [t.kills, t.deaths, t.assists].map((v) => fixed(v)).join('/')))}
            ${brawl ? stat('Healing', num(p.healing)) : stat('Souls per minute', num(p.soulsPerMin), `${num(p.souls)} total, ${average((t) => compact(t.souls)).toLowerCase()}`)}
            ${stat('Hero damage', num(p.heroDamage), average((t) => compact(t.heroDamage)))}
            ${stat('Kill participation', pct(p.killParticipation, 0), 'Of the team\'s kills')}
        </dl>
        ${brawl || !(p.typical || loading) ? '' : html`<p class="small muted">Average: all ${p.hero} players over the last 30 days, per match of any length.</p>`}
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
            : [{ label: 'Souls', values: teams.map((t) => compact(t.souls)) }, { label: 'Objectives', values: teams.map((t) => num(t.objectives)) }])
    ];
    return html`<div class="match-head">
            ${focus ? heroIcon(focus.heroId, 'lg') : ''}
            <div class="match-title">
                ${focus ? html`<span class="small muted truncate">${teamName(focus.team)}${nameless ? '' : html` · <bdi>${focus.name}</bdi>`}</span>` : ''}
                <h1 tabindex="-1">${focus?.won != null ? `${focus.won ? 'Won' : 'Lost'} as ${focus.hero}` : headline(dossier, focus)}</h1>
            </div>
            <button class="btn" type="button" data-share aria-label="Share match">${icon('share', 18)}<span>Share</span></button>
        </div>
        <div class="match-meta">
            <p><span class="mono">${clock(match.durationS)}</span> · ${modeText(match)}<span class="match-date">${date}</span></p>
            <span class="mono small muted">#${match.id}</span>
        </div>
        ${warnings(dossier, focus)}
        <div class="match-score ${focus ? 'has-focus' : ''}">
            ${versus(score, { words: teams.map((t) => t.won == null ? t.name : `${t.name} ${t.won ? 'won' : 'lost'}`), caption: 'Final score' })}
            ${focus ? focusStats(focus, view) : ''}
        </div>
        ${suggestions.length ? html`<div class="row row-wrap"><span class="muted">See it from one side:</span>${suggestions.map((p) => html`<button class="btn" type="button" data-focus="${p.accountId}">${heroIcon(p.heroId, 'xs')}${p.name}</button>`)}</div>` : ''}`;
}

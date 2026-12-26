/** Lanes, timeline, kills and the pre-match comparison. */
import { heroIcon, html, icon, segmented } from '../core/ui.js';
import { rank } from '../core/assets.js';
import { clock, num, pct, plural } from '../lib/format.js';
import { badgeAt } from '../lib/dossier.js';
import { DRAFT_ACCURACY } from '../lib/stats.js';
import { versus } from './result.js';
import { duels, EVEN_LANE, isBrawl, isPrivate, joinWords, laneVerdict, paperVerdict, teamName, timeline } from './words.js';

/* ---------- Lanes ---------- */

export function lanesView({ dossier, focus }) {
    if (!dossier.lanes.length) return html`<h2>Lanes</h2><p class="muted">Lane comparisons need soul checkpoints for every player.</p>`;
    const bySlot = new Map(dossier.players.map((p) => [p.slot, p]));
    const own = (lane) => Boolean(focus) && lane.slots.flat().includes(focus.slot);
    const lanes = [...dossier.lanes].sort((a, b) => own(b) - own(a));
    const at = lanes[0]?.at ?? 0;
    const widest = Math.max(3000, ...lanes.map((l) => Math.abs(l.lead ?? 0)));
    const uneven = lanes.some((l) => l.slots[0].length !== l.slots[1].length);
    const side = (lane, team) => html`<div class="lane-side team-${team}">
        <span class="lane-heroes">${lane.slots[team].map((slot) => heroIcon(bySlot.get(slot).heroId, lane.slots[team].length > 2 ? 'sm' : 'md'))}</span>
        <b class="mono">${num(lane.souls[team])}</b>
        <span class="small muted">${lane.kills[team] === null ? 'Kills unknown' : plural(lane.kills[team], 'kill')}</span>
        <span class="lane-names small">${joinWords(lane.slots[team].map((slot) => bySlot.get(slot).hero))}</span>
    </div>`;
    return html`<div class="section-head"><h2>Lanes</h2></div>
        <p class="small muted">Souls at <span class="mono">${clock(at)}</span>${at >= dossier.match.durationS ? ', when the match ended' : ''}. Leads under ${EVEN_LANE} count as even.${uneven ? ' Uneven lanes are compared per player.' : ''}</p>
        <ul class="lanes">${lanes.map((lane) => {
            const { team, text } = laneVerdict(lane);
            return html`<li class="lane ${own(lane) ? 'is-focus' : ''}">
                <h3>${lane.name}${own(lane) ? html` <span class="tag tag-focus">${focus.hero}</span>` : ''}</h3>
                <p class="lane-verdict">${team === null ? text : html`<span class="team-key team-${team}">${text}</span>`}</p>
                <div class="lane-sides">${side(lane, 0)}${side(lane, 1)}</div>
                <span class="lane-bar" aria-hidden="true">${lane.lead ? html`<i class="team-${lane.lead > 0 ? 0 : 1}" style="--share:${(Math.abs(lane.lead) / widest).toFixed(3)}"></i>` : ''}</span>
            </li>`;
        })}</ul>`;
}

/* ---------- Timeline ---------- */

export function timelineView({ dossier }) {
    const events = timeline(dossier);
    const brawl = isBrawl(dossier);
    return html`<div class="section-head"><h2>Timeline</h2></div>
        <p class="small muted">${brawl
            ? 'The bigger fights. The record of a Street Brawl does not say reliably who took which objective.'
            : 'Objectives, the bigger fights and the largest changes in the soul lead.'}</p>
        ${dossier.match.deathLogComplete === false ? html`<p class="muted">Fight results are unavailable because the death log is incomplete.</p>` : ''}
        ${!brawl && !dossier.match.objectivesKnown ? html`<p class="muted">The objective record is incomplete. Only recorded events are shown.</p>` : ''}
        ${events.length
            ? html`<ol class="timeline">${events.map((e) => html`<li class="${e.team === null ? '' : `team-${e.team}`} is-${e.kind}"><span class="mono">${clock(e.at)}</span><span>${e.text}</span></li>`)}</ol>`
            : html`<p>No timeline events to show.</p>`}`;
}

/* ---------- Who killed whom ---------- */

function most(rows, key) {
    const count = Math.max(...rows.map((row) => row[key]));
    const names = rows.filter((row) => row[key] === count).map((row) => row.enemy.hero);
    const times = count === 1 ? 'once' : count === 2 ? 'twice' : `${count} times`;
    return count > 0 ? `${joinWords(names)}, ${times}${names.length > 1 ? ' each' : ''}` : null;
}

/** The death records sometimes name no killer, so "nobody" is only said when the score agrees. */
function duelText(focus, rows) {
    const nemesis = most(rows, 'deaths');
    const victim = most(rows, 'kills');
    const { name } = focus;
    const killedBy = nemesis ? `Killed ${name} most: ${nemesis}.` : focus.deaths !== 0 ? `The record does not say who killed ${name}.` : `${name} did not die.`;
    const killed = victim ? `Killed most by ${name}: ${victim}.` : focus.kills !== 0 ? `The record does not say whom ${name} killed.` : `${name} killed nobody.`;
    return `${killedBy} ${killed}`;
}

function focusDuels(dossier, focus) {
    const rows = duels(dossier, focus);
    return html`<p>${duelText(focus, rows)}</p>
        <div>
            <div class="duel-columns" aria-hidden="true"><span>${focus.hero} against</span><span>Kills</span><span>Deaths</span></div>
            <ul class="list">${rows.map(({ enemy, kills, deaths }) => html`<li><a class="list-row duel-row" href="#/matchups/${focus.heroId}/${enemy.heroId}" aria-label="${enemy.hero}: ${plural(kills, 'kill')}, ${plural(deaths, 'death')}. Open the matchup.">
                ${heroIcon(enemy.heroId, 'sm')}<strong class="grow truncate">${enemy.hero}</strong><b class="mono ${kills ? '' : 'dim'}">${kills}</b><b class="mono ${deaths ? '' : 'dim'}">${deaths}</b>${icon('chevron', 16)}
            </a></li>`)}</ul>
        </div>
        <p class="small muted">Open a hero to see how ${focus.hero} does against it in general.</p>`;
}

/** Kills of one team as a grid: rows are the killers, columns the players they killed. */
function killGrid({ dossier, wide }, team, strongest) {
    const side = (t) => dossier.players.filter((p) => p.team === t);
    const victims = side(1 - team);
    return html`<table class="kill-grid team-${team}">
        <caption class="${wide ? '' : 'sr-only'}"><span class="team-key team-${team}">${teamName(team)} kills</span></caption>
        <thead><tr><td></td>${victims.map((p) => html`<th scope="col" class="${p.focus ? 'is-focus' : ''}" title="${p.hero}">${heroIcon(p.heroId, 'sm')}<span class="sr-only">${p.hero}</span></th>`)}</tr></thead>
        <tbody>${side(team).map((killer) => html`<tr>
            <th scope="row" class="${killer.focus ? 'is-focus' : ''}"><span>${heroIcon(killer.heroId, 'sm')}<span>${killer.hero}</span></span></th>
            ${victims.map((victim) => {
                const count = killer.killed.find((k) => k.slot === victim.slot)?.count ?? 0;
                return html`<td class="${count ? '' : 'none'}" style="--heat:${count ? Math.round(18 + (52 * count) / strongest) : 0}%">${count}</td>`;
            })}
        </tr>`)}</tbody>
    </table>`;
}

export function killsView(view) {
    const { dossier, focus, wide, killers } = view;
    if (dossier.match.deathLogComplete === false) {
        return html`<h2>Who killed whom</h2><p class="muted">The death log is incomplete. Open a player on the scoreboard to see the deaths on record.</p>`;
    }
    const strongest = Math.max(1, ...dossier.players.flatMap((p) => p.killed.map((k) => k.count)));
    const first = killers ?? (focus ? 1 - focus.team : dossier.match.winner === 1 ? 1 : 0);
    const unclaimed = dossier.players.reduce((sum, p) => sum + p.deathLog.filter((d) => d.by === p.slot || !dossier.players.some((o) => o.slot === d.by)).length, 0);
    return html`<div class="section-head"><h2>Who killed whom</h2></div>
        ${focus ? focusDuels(dossier, focus) : ''}
        ${wide ? '' : html`<div class="match-seg">${segmented('killers', [[first, `${teamName(first)} kills`], [1 - first, `${teamName(1 - first)} kills`]].sort((a, b) => a[0] - b[0]), first, 'Kills by team')}</div>`}
        <div class="kill-grids">${wide ? [0, 1].map((team) => killGrid(view, team, strongest)) : killGrid(view, first, strongest)}</div>
        <p class="small muted">Read a row from left to right: how often that hero killed each enemy.${unclaimed ? ` The record names no enemy killer for ${plural(unclaimed, 'death')}, so ${unclaimed === 1 ? 'it is' : 'they are'} left out.` : ''}</p>`;
}

/* ---------- Before the match ---------- */

/** Which ranks were averaged, and of how many players when some have none. */
function rankNote({ onDay, known }, players) {
    const complete = !known || known.every((n, team) => n === players.filter((p) => p.team === team).length);
    return `${onDay ? 'On match day' : 'Today'}${complete ? '' : `, ${known.join(' and ')} players ranked`}`;
}

const draftQuery = ({ players }) => [0, 1].map((team) => `${'ab'[team]}=${players.filter((p) => p.team === team).map((p) => p.heroId).join(',')}`).join('&');

export function beforeView({ dossier, steps }) {
    const { before } = dossier;
    const brawl = isBrawl(dossier);
    const secret = dossier.players.filter(isPrivate).length;
    const loading = ['ranks', 'experience', 'meta'].some((step) => steps[step] === 'pending');
    const missing = (step) => (steps[step] === 'pending' ? 'Loading' : steps[step] === 'failed' ? 'Did not load' : null);
    const row = (label, value, step, texts, note, reason) => (value
        ? { label, values: texts(value), note: note(value) }
        : { label, values: ['–', '–'], note: missing(step) ?? reason });
    const rows = [
        row('Average rank', before.rank, 'ranks', (r) => r.steps.map((steps) => html`<span class="versus-word">${rank(badgeAt(steps))?.name ?? 'Unknown'}</span>`), (r) => rankNote(r, dossier.players), 'Unknown: too few ranked players'),
        row('Win rate on hero', before.experience, 'experience', (e) => e.rate.map((v) => pct(v, 0)), (e) => `Median ${e.games.map((g) => num(g)).join(' and ')} ${brawl ? 'Street Brawl' : 'Standard'} games${e.known.some((n, team) => n < dossier.players.filter((p) => p.team === team).length) ? `, ${e.known.join(' and ')} players known` : ''}`, 'Unknown: too many private accounts'),
        row('Draft chance', before.draft === null ? null : { chance: before.draft }, 'meta', ({ chance }) => [pct(chance, 0), pct(1 - chance, 0)], () => (before.old ? 'Not counted: this match is too old' : 'From hero picks alone'), brawl ? 'Not available for Street Brawl' : 'Unknown')
    ];
    return html`<div class="section-head"><h2>Before the match</h2></div>
        <p>${loading ? 'Comparing the teams.' : paperVerdict(before, dossier.match.winner)}</p>
        ${versus(rows, { caption: 'How the teams compared before the match' })}
        <ul class="notes small muted">
            ${before.rank && !before.rank.onDay ? html`<li>The game recorded ${dossier.players.some((p) => p.rankOnDay) ? 'too few' : 'no'} ranks for this match, so these are today's ranks${before.old ? ', and they do not count in the comparison above' : ''}.</li>` : ''}
            <li>Win rates cover the 90 days up to the day before this match and are pulled towards 50% when there are few games. Matches that the game did not score count as losses in them.${secret && before.experience ? ` ${plural(secret, 'private account')} left out.` : ''}</li>
            ${brawl ? '' : html`<li>${before.old ? 'The draft estimate uses hero win rates of the last 30 days. This match is older, so the estimate does not count in the comparison above.' : `The draft estimate calls ${pct(DRAFT_ACCURACY)} of matches right, so it is weak evidence.`}</li>`}
            ${dossier.match.bans.length ? html`<li>Banned: ${joinWords(dossier.match.bans.map((b) => b.hero))}.</li>` : ''}
        </ul>
        ${brawl ? '' : html`<div><a class="btn" href="#/draft?${draftQuery(dossier)}">${icon('draft', 18)}Open in the draft tool</a></div>`}`;
}

/* ---------- Data ---------- */

const STEP_WORDS = { match: 'match record', profiles: 'player names', ranks: 'player ranks', experience: 'hero experience', meta: 'hero statistics', items: 'item and ability details' };

export function dataView({ steps, metadata }) {
    const named = (state) => Object.keys(STEP_WORDS).filter((step) => steps[step] === state).map((step) => STEP_WORDS[step]);
    const [done, pending, failed] = [named('done'), named('pending'), named('failed')];
    const sentence = (words) => { const text = joinWords(words); return `${text[0].toUpperCase()}${text.slice(1)}`; };
    return html`<div class="section-head"><h2>Data</h2></div>
        <p>${sentence(done)} gathered.${pending.length ? ` Still loading: ${joinWords(pending)}.` : ''}</p>
        ${failed.length ? html`<div class="notice notice-error" role="alert"><strong>${sentence(failed)} did not load</strong><p>Everything else on this page still works.</p><button class="btn" type="button" data-retry>Try again</button></div>` : ''}
        <div class="row row-wrap">
            <button class="btn" type="button" data-export ${pending.length ? html`disabled` : ''}>${icon('download', 18)}Export JSON</button>
            <p class="small muted grow">Both teams, items, deaths, checkpoint changes, movement estimates and the pre-match comparison.</p>
        </div>
        ${metadata ? html`<div class="row row-wrap">
            <button class="btn" type="button" data-export-raw>${icon('download', 18)}Full match JSON</button>
            <p class="small muted grow">The original Deadlock API response includes account IDs and any recorded paths, health samples and damage breakdowns. This file stays on your device.</p>
        </div>` : html`<p class="small muted">The full match file is unavailable in this saved copy. Reopen the match online to download it.</p>`}`;
}

/** Live positions arrive in order, without match timestamps. Only a matched death can link the two clocks. */
import { $, html, icon, on, render, stat } from '../core/ui.js';
import { clock, num } from '../lib/format.js';
import { decodePath, UNITS_PER_METRE } from '../lib/trajectory.js';
import { isBrawl, teamName } from './words.js';

const located = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.y);
const coordinates = (p) => `X ${num(p.x)} · Y ${num(p.y)}`;
const TRAIL_LENGTH = 30;

/** One SVG path of dots keeps the full track static and never connects gaps or teleports. */
function plot(hero, { samples, interval }, deaths) {
    const extent = (r, p) => located(p) ? Math.max(r, Math.abs(p.x), Math.abs(p.y)) : r;
    const scale = 186 / deaths.reduce(extent, samples.reduce(extent, 11000));
    const xy = (p) => `${(200 + p.x * scale).toFixed(1)} ${(200 - p.y * scale).toFixed(1)}`;
    const dots = (points) => points.map((p) => p ? `M${xy(p)}h.01` : '').join('');
    const last = samples.length - 1;
    const figure = html`<figure class="movement-plot stack">
        <svg class="movement-map" data-movement-map viewBox="0 0 400 400" role="img" aria-label="${hero}’s positions, with Team 1 at the bottom and Team 2 at the top">
            <path class="movement-grid" d="M50 0v400M100 0v400M150 0v400M200 0v400M250 0v400M300 0v400M350 0v400M0 50h400M0 100h400M0 150h400M0 200h400M0 250h400M0 300h400M0 350h400"/>
            <text class="team-1" x="12" y="23">TEAM 2</text>
            <text class="team-0" x="388" y="386" text-anchor="end">TEAM 1</text>
            <path class="movement-scale" d="M12 380v5h${50 * UNITS_PER_METRE * scale}v-5"/><text x="12" y="374">50 m</text>
            <path class="movement-track" d="${dots(samples)}"/>
            <g data-movement-overlay></g>
        </svg>
        <div class="stack-tight small">
            <div class="movement-value"><span data-movement-index></span><strong data-movement-health></strong></div>
            <span class="muted" data-movement-activity></span>
        </div>
        <div class="movement-scrub">
            <button class="icon-btn" type="button" aria-label="Previous sample" data-movement-step="-1">${icon('back')}</button>
            <input type="range" aria-label="Position sample" data-movement-sample min="0" max="${last}" step="1">
            <button class="icon-btn" type="button" aria-label="Next sample" data-movement-step="1">${icon('chevron')}</button>
        </div>
        <figcaption class="small muted">Pink dots show recent positions. Samples are about ${interval} s apart and can drift from the match clock.</figcaption>
    </figure>`;

    function inspect(root, index, death) {
        // An unmatched death has its own marker but no reliable live sample.
        // Never display the health, position or trail from the previous selection.
        const unmatched = death && !Number.isInteger(death.sample);
        const point = unmatched ? null : samples[index];
        let start = index;
        while (start > 0 && index - start < TRAIL_LENGTH - 1 && samples[start - 1]) start--;
        render($('[data-movement-overlay]', root), html`
            ${point ? html`<path class="movement-trail" d="${dots(samples.slice(start, index + 1))}"/>
                <circle class="movement-point" transform="translate(${xy(point)})" r="7"/>` : ''}
            ${located(death) ? html`<path class="movement-cross" transform="translate(${xy(death)})" d="M-9 -9l18 18M-9 9l18 -18"/>` : ''}`);
        const slider = $('[data-movement-sample]', root);
        const label = unmatched ? 'No linked sample' : `Sample ${num(index)} / ${num(last)}`;
        const health = point && Number.isFinite(point.health) ? `${num(point.health)}% HP` : '';
        const activity = [point?.movement, point?.combat].filter(Boolean).join(' · ');
        slider.value = index;
        slider.setAttribute('aria-valuetext', [label, health, activity, point ? coordinates(point) : 'No live position'].filter(Boolean).join(', '));
        $('[data-movement-index]', root).textContent = label;
        $('[data-movement-health]', root).textContent = unmatched ? 'HP unknown' : point ? health : 'No live position';
        $('[data-movement-activity]', root).textContent = activity;
        $('[data-movement-step="-1"]', root).disabled = index === 0;
        $('[data-movement-step="1"]', root).disabled = index === last;
    }
    return { figure, inspect };
}

function deathInfo(death, player, chart) {
    if (!death) {
        if (!player.trajectory?.deaths?.length) return player.deaths === 0 ? 'No deaths this match.' : 'No death details available.';
        return 'Choose a death to check where it happened.';
    }
    const location = located(death) ? chart ? 'The orange × marks the death.' : `Death in world units · ${coordinates(death)}` : 'Death location unavailable.';
    if (!chart) return `${location} Nearby allies and enemies are unknown.`;
    if (!Number.isInteger(death.sample)) return `${location} No reliable match to a live sample. Nearby allies and enemies are unknown. Move the slider to explore other positions.`;
    const nearby = (side, label) => html`<span>${label} · ${side
        ? html`<strong>${side.near} of ${side.known} tracked</strong>${side.known < side.total ? ` · ${side.total - side.known} unknown` : ''}`
        : 'Unknown'}</span>`;
    return html`<p>${location} Last live sample <strong>#${num(death.sample)}</strong>.</p>
        ${Number.isFinite(death.travel) ? html`<p>Travel before death · About <strong>${death.travel} m</strong> in up to 15 s</p>` : ''}
        ${death.allies || death.enemies ? html`<div>Estimated within 25 m of the death
            <p class="movement-nearby">${nearby(death.allies, 'Allies')}${nearby(death.enemies, 'Enemies')}</p>
        </div>` : 'Nearby player estimates unavailable.'}`;
}

function changes(interval, brawl) {
    if (!interval) return html`<p class="muted small">No checkpoint pair covers this death. Choose another interval to see its totals.</p>`;
    const { kills, deaths, assists, souls, perMinute, heroDamage, objectiveDamage, creeps, neutrals, healing, damageTaken } = interval;
    const differences = [
        Number.isFinite(interval.loggedKills) && `The event log credits ${interval.loggedKills} kills. The checkpoint kill counter changed by ${kills}.`,
        Number.isFinite(interval.loggedDeaths) && `The death log lists ${interval.loggedDeaths} in this interval. The checkpoint death counter changed by ${deaths}.`
    ].filter(Boolean);
    return html`${differences.length ? html`<p class="small" data-counter-difference>${differences.join(' ')}</p>` : ''}
    <dl class="stats movement-stats">
        ${brawl ? '' : [stat('Net souls', num(souls)), stat('Souls per min', num(perMinute))]}
        ${stat('K / D / A', [kills, deaths, assists].map(num).join(' / '))}
        ${stat('Hero damage', num(heroDamage))}
        ${stat('Damage taken', num(damageTaken))}
        ${stat('Healing', num(healing))}
        ${brawl ? '' : [stat('Objective damage', num(objectiveDamage)), stat('Creeps / neutrals', `${num(creeps)} / ${num(neutrals)}`)]}
    </dl>`;
}

export function mountMovement(root, dossier, { signal, matchPaths }) {
    const { players } = dossier;
    const brawl = isBrawl(dossier);
    const heading = html`<h2>${brawl ? 'Movement and combat' : 'Movement and farm'}</h2>`;
    if (!players.some((p) => p.trajectory)) {
        render(root, html`${heading}<p class="muted small" data-movement-missing>This match record has no movement or checkpoint details.</p>`);
        return () => {};
    }
    render(root, html`<div class="movement-head">${heading}
        <label class="field"><span class="sr-only">Inspect hero movement</span>
            <select class="select" data-movement-player>${players.map((p) => html`<option value="${p.slot}">${p.hero} · ${teamName(p.team)}</option>`)}</select>
        </label>
    </div><div data-movement-body></div>`);
    const body = $('[data-movement-body]', root);
    const picker = $('[data-movement-player]', root);
    let player, chart, samples, deaths, intervals, index, previousDeath;

    function checkpoint(i) {
        if (!intervals.length) return;
        $('[data-movement-interval]', body).value = i;
        render($('[data-movement-stats]', body), changes(intervals[i], brawl));
    }

    function jump(i) {
        const death = deaths[i];
        if (death) {
            previousDeath = i;
            if (samples[death.sample]) index = death.sample;
            checkpoint(intervals.findIndex(({ from, to }) => death.at > from && death.at <= to));
        } else if ($('[data-movement-interval]', body)?.value === '-1') checkpoint(intervals.length - 1);
        chart?.inspect(body, index, death);
        render($('[data-movement-note]', body), deathInfo(death, player, chart));
        const back = $('[data-back-to-death]', body);
        if (back) {
            back.hidden = Boolean(death) || !deaths[previousDeath];
            if (!back.hidden) back.textContent = `Return to the death at ${clock(deaths[previousDeath].at)}`;
        }
    }

    function select(next) {
        if (!next || player === next) return;
        player = next;
        previousDeath = -1;
        picker.value = player.slot;
        deaths = player.trajectory?.deaths ?? [];
        intervals = player.trajectory?.intervals ?? [];
        const path = decodePath(matchPaths, player.slot);
        samples = path?.samples ?? [];
        index = samples.findLastIndex(Boolean);
        chart = index >= 0 ? plot(player.hero, path, deaths) : null;
        const deathOption = (d, i) => {
            const killer = players.find((p) => p.slot === d.by);
            return html`<option value="${i}">${clock(d.at)} · ${killer ? `Killed by ${killer.hero}` : 'No killer credited'}</option>`;
        };
        render(body, html`<div class="movement-layout">
            ${chart?.figure ?? html`<p class="notice muted" data-movement-missing>No movement samples are available for ${player.hero} in this match.</p>`}
            <div class="section">
                ${deaths.length ? html`<label class="field">Jump to a death<select class="select" data-movement-death>
                    <option value="-1">${chart ? 'Explore the path' : 'Choose a death'}</option>${deaths.map(deathOption)}
                </select></label>` : ''}
                <div class="stack small muted" role="status" data-movement-note></div>
                ${chart && deaths.length ? html`<button class="btn" type="button" data-back-to-death hidden></button>` : ''}
                ${intervals.length ? html`<label class="field">Changes between checkpoints<select class="select" data-movement-interval>
                    <option value="-1" disabled hidden>Outside recorded intervals</option>
                    ${intervals.map(({ from, to }, i) => html`<option value="${i}">${clock(from)} – ${clock(to)}</option>`)}
                </select><small>Choosing a death selects its interval. The path slider moves independently. Checkpoint totals can differ from the final scoreboard.</small></label>
                <div data-movement-stats aria-live="polite"></div>` : html`<p class="small muted">Checkpoint changes unavailable.</p>`}
            </div>
        </div>`);
        // The last recorded death can lack a usable sample. Show that gap instead of skipping it.
        const initial = deaths.length - 1;
        if (deaths.length) $('[data-movement-death]', body).value = initial;
        else checkpoint(intervals.length - 1);
        jump(initial);
    }

    function scrub(i) {
        index = Math.max(0, Math.min(i, samples.length - 1));
        const death = $('[data-movement-death]', body);
        if (death && death.value !== '-1') {
            death.value = '-1';
            jump(-1);
        } else chart.inspect(body, index);
    }

    on(root, 'change', '[data-movement-player]', () => select(players.find((p) => p.slot === Number(picker.value))), { signal });
    on(root, 'change', '[data-movement-death]', (_, el) => jump(Number(el.value)), { signal });
    on(root, 'click', '[data-back-to-death]', () => {
        const picker = $('[data-movement-death]', body);
        picker.value = previousDeath;
        picker.focus({ preventScroll: true });
        jump(previousDeath);
    }, { signal });
    on(root, 'change', '[data-movement-interval]', (_, el) => checkpoint(Number(el.value)), { signal });
    on(root, 'input', '[data-movement-sample]', (_, el) => scrub(Number(el.value)), { signal });
    on(root, 'click', '[data-movement-step]', (_, el) => scrub(index + Number(el.dataset.movementStep)), { signal });
    const focus = (id) => select(players.find((p) => id && p.accountId === id) ?? players[0]);
    focus(dossier.focusId);
    return focus;
}

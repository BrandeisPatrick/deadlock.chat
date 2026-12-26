/**
 * Soul lead over time: team 1 above the zero line, team 2 below it.
 * The match itself never changes, so this is drawn once and again when its width changes.
 */
import { $, html, on, render } from '../core/ui.js';
import { clock, compact, num } from '../lib/format.js';
import { objectiveEvents, teamName } from './words.js';

const LEFT = 40;
const RIGHT = 10;
const RAIL = 14;
const TICK_STEPS = [60, 120, 300, 600, 900];

const leadText = (lead, format = compact) => (Math.round(lead) === 0 ? 'Even' : `${teamName(lead > 0 ? 0 : 1)} ahead by ${format(Math.abs(lead))}`);

/** Points the crosshair stops at: every sample and every objective, in time order. */
function readings(dossier) {
    const curve = dossier.soulCurve;
    const between = (at) => {
        const next = curve.findIndex((p) => p.at >= at);
        if (next < 1) return next === 0 ? curve[0].lead : curve.at(-1).lead;
        const [a, b] = [curve[next - 1], curve[next]];
        return a.lead + ((b.lead - a.lead) * (at - a.at)) / (b.at - a.at);
    };
    const taken = objectiveEvents(dossier).map((e) => ({ at: Math.min(e.at, dossier.match.durationS), lead: between(e.at), note: e.text, team: e.team }));
    return [...curve.map((p) => ({ at: p.at, lead: p.lead, note: `${teamName(0)} ${num(p.souls[0])}, ${teamName(1)} ${num(p.souls[1])} souls` })), ...taken].sort((a, b) => a.at - b.at);
}

function summary(curve) {
    const leads = curve.map((p) => p.lead);
    const best = [Math.max(...leads), Math.min(...leads)].map((lead, team) => ({ lead, team })).filter(({ lead, team }) => (team === 0 ? lead > 0 : lead < 0));
    if (!best.length) return 'Neither team was ever ahead.';
    const words = best.map(({ lead, team }) => `${teamName(team)} by ${compact(Math.abs(lead))} at ${clock(curve[leads.indexOf(lead)].at)}`);
    return `Largest ${words.length > 1 ? 'leads' : 'lead'}: ${words.join(', ')}.`;
}

/** Round values on the y axis: at most four steps, always including zero. */
function soulTicks(low, high) {
    const rough = (high - low) / 4;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough);
    const ticks = [];
    for (let v = Math.ceil(low / step) * step; v <= high; v += step) ticks.push(v);
    return ticks;
}

function draw(dossier, width, height) {
    const curve = dossier.soulCurve;
    const leads = curve.map((p) => p.lead);
    const span = Math.max(2000, Math.max(...leads, 0) - Math.min(...leads, 0));
    const high = Math.max(...leads, 0) + span * 0.1;
    const low = Math.min(...leads, 0) - span * 0.1;
    const end = curve.at(-1).at;
    const top = RAIL + 6;
    const bottom = top + height;
    const x = (at) => LEFT + (at / end) * (width - LEFT - RIGHT);
    const y = (lead) => top + ((high - lead) / (high - low)) * height;
    const zero = y(0);
    const line = curve.map((p, i) => `${i ? 'L' : 'M'}${x(p.at).toFixed(1)} ${y(p.lead).toFixed(1)}`).join('');
    const area = `${line}L${x(end).toFixed(1)} ${zero.toFixed(1)}L${x(0)} ${zero.toFixed(1)}Z`;
    const minutes = TICK_STEPS.find((step) => (step / end) * (width - LEFT - RIGHT) >= 72) ?? TICK_STEPS.at(-1);
    const times = Array.from({ length: Math.floor(end / minutes) + 1 }, (_, i) => i * minutes);
    const last = curve.at(-1);

    const half = (team) => html`<clipPath id="lead-clip-${team}"><rect x="0" width="${width}" y="${team === 0 ? 0 : zero}" height="${team === 0 ? zero : bottom - zero + 10}"/></clipPath>`;
    const mark = (o) => {
        const base = o.team === 0 ? 0 : bottom + 6;
        const px = x(Math.min(o.at, end));
        return o.kind === 'midboss'
            ? html`<path class="lead-boss team-${o.team}" d="M${px} ${base}l7 7l-7 7l-7 -7Z"/>`
            : html`<rect class="lead-tick team-${o.team}" x="${px - 1}" y="${base + 1}" width="2" height="12"/>`;
    };
    const markup = html`<svg width="${width}" height="${bottom + 6 + RAIL + 24}" viewBox="0 0 ${width} ${bottom + 6 + RAIL + 24}" aria-hidden="true">
        <defs>${half(0)}${half(1)}</defs>
        ${soulTicks(low, high).map((v) => html`<line class="${v === 0 ? 'lead-zero' : 'lead-grid'}" x1="${LEFT}" x2="${width - RIGHT}" y1="${Math.round(y(v)) + 0.5}" y2="${Math.round(y(v)) + 0.5}"/><text x="${LEFT - 8}" y="${y(v) + 4}" text-anchor="end">${v === 0 ? '0' : compact(Math.abs(v))}</text>`)}
        ${times.map((t) => html`<text x="${x(t)}" y="${bottom + 6 + RAIL + 19}" text-anchor="${x(t) + 20 > width ? 'end' : 'middle'}">${clock(t)}</text>`)}
        ${[0, 1].map((team) => html`<g class="team-${team}" clip-path="url(#lead-clip-${team})"><path class="lead-area" d="${area}"/><path class="lead-line" d="${line}"/></g>`)}
        ${dossier.objectives.map(mark)}
        <line class="lead-cross" y1="0" y2="${bottom + 6 + RAIL}" x1="0" x2="0" visibility="hidden"/>
        <circle class="lead-dot team-${last.lead >= 0 ? 0 : 1}" cx="${x(last.at)}" cy="${y(last.lead)}" r="4.5"/>
    </svg>`;
    return { markup, x, y };
}

export function mountLeadChart(root, dossier, { signal }) {
    const curve = dossier.soulCurve;
    if (!curve.length) {
        render(root, html`<h2>Soul lead</h2><p class="muted">Soul checkpoints are missing for one or more players. Team leads are unavailable.</p>`);
        return;
    }
    const stops = readings(dossier);
    const last = stops.length - 1;
    let chosen = null;
    let geometry;

    render(root, html`<div class="section-head"><h2>Soul lead over time</h2><button class="btn" type="button" data-chart-table aria-expanded="false" aria-controls="lead-table">Show as table</button></div>
        <div class="lead-readout"><p><span class="mono" data-at></span> <strong data-lead></strong></p><p class="small muted" data-note></p></div>
        <figure class="lead-figure">
            <span class="team-key team-0 small">Team 1 ahead</span>
            <div class="lead-plot" tabindex="0" role="slider" aria-label="Soul lead over time" aria-valuemin="0" aria-valuemax="${last}"></div>
            <span class="team-key team-1 small">Team 2 ahead</span>
            <figcaption class="small muted">The line estimates leads between checkpoints. The last checkpoint can differ from the scoreboard. Ticks mark objectives for Team 1 above and Team 2 below. Diamonds mark the Mid Boss.</figcaption>
        </figure>
        <div id="lead-table" class="table-wrap" hidden><table class="table">
            <thead><tr><th scope="col">Time</th><th scope="col">Team 1</th><th scope="col">Team 2</th><th scope="col">Lead</th></tr></thead>
            <tbody>${curve.map((p) => html`<tr><th scope="row" class="mono">${clock(p.at)}</th><td>${num(p.souls[0])}</td><td>${num(p.souls[1])}</td><td class="words">${p.lead === 0 ? 'Even' : `${teamName(p.lead > 0 ? 0 : 1)} by ${num(Math.abs(p.lead))}`}</td></tr>`)}</tbody>
        </table></div>`);
    const plot = $('.lead-plot', root);

    function read() {
        const stop = stops[chosen ?? last];
        $('[data-at]', root).textContent = clock(stop.at);
        $('[data-lead]', root).textContent = `${leadText(stop.lead)}${chosen === null ? ' at the last checkpoint' : ''}`;
        $('[data-note]', root).textContent = chosen === null ? summary(curve) : `${stop.note}.`;
        plot.setAttribute('aria-valuenow', chosen ?? last);
        plot.setAttribute('aria-valuetext', `${clock(stop.at)}: ${leadText(stop.lead, num)}. ${stop.note}.`);
        const cross = $('.lead-cross', plot);
        if (!cross) return;
        const dot = $('.lead-dot', plot);
        cross.setAttribute('visibility', chosen === null ? 'hidden' : 'visible');
        for (const end of ['x1', 'x2']) cross.setAttribute(end, geometry.x(stop.at));
        dot.setAttribute('cx', geometry.x(stop.at));
        dot.setAttribute('cy', geometry.y(stop.lead));
        dot.setAttribute('class', `lead-dot team-${stop.lead >= 0 ? 0 : 1}`);
    }

    function resize() {
        const width = Math.floor(plot.clientWidth);
        if (!width || width === geometry?.width) return;
        geometry = { width, ...draw(dossier, width, width > 700 ? 260 : 190) };
        render(plot, geometry.markup);
        read();
    }

    const choose = (index) => { chosen = index; read(); };
    const nearest = (event) => {
        const px = event.clientX - plot.getBoundingClientRect().left;
        let best = 0;
        stops.forEach((stop, i) => { if (Math.abs(geometry.x(stop.at) - px) < Math.abs(geometry.x(stops[best].at) - px)) best = i; });
        choose(best);
    };
    plot.addEventListener('pointerdown', nearest);
    plot.addEventListener('pointermove', nearest);
    // A finger leaves the reading in place; a mouse that moves away returns to the summary.
    plot.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse') choose(null); });
    plot.addEventListener('blur', () => choose(null));
    plot.addEventListener('keydown', (event) => {
        const at = chosen ?? last;
        const next = { ArrowRight: at + 1, ArrowUp: at + 1, ArrowLeft: at - 1, ArrowDown: at - 1, Home: 0, End: last }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        choose(Math.min(last, Math.max(0, next)));
    });
    on(root, 'click', '[data-chart-table]', (event, button) => {
        const table = $('#lead-table', root);
        table.hidden = !table.hidden;
        for (const part of root.querySelectorAll('.lead-figure, .lead-readout')) part.hidden = !table.hidden;
        button.setAttribute('aria-expanded', String(!table.hidden));
        button.textContent = table.hidden ? 'Show as table' : 'Show as chart';
        resize();
    });

    const observer = new ResizeObserver(resize);
    observer.observe(plot);
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    resize();
}

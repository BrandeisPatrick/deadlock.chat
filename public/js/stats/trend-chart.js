/**
 * Win rate over time: a small line for lists and a chart for the detail sheet.
 * Lines are drawn in a stretched SVG (0 to 100 on both axes) and labels are HTML
 * placed in percent, so the chart fits any width without measuring.
 */
import { html, num, pct } from '../lib/format.js';
import { LOW_SAMPLE } from '../lib/stats.js';
import { movingRate, TREND_WINDOW } from './hero-numbers.js';

export function dayName(seconds) {
    return new Date(seconds * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** Unbroken stretches of points, so a line never bridges days without enough matches. */
function stretches(points) {
    const runs = [[]];
    for (const point of points) {
        if (point.y === null) runs.push([]); else runs.at(-1).push(point);
    }
    return runs.filter((run) => run.length > 1);
}

function lines(points, className) {
    return stretches(points).map((run) => html`<polyline class="${className}" points="${run.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')}"/>`);
}

/** Height all small lines share, so that a steep line on one hero means the same as on another. */
export function sharedSpan(trends) {
    return Math.max(0.02, ...trends.map(({ line }) => {
        const rates = line.filter((p) => p.rate !== null).map((p) => p.rate);
        return rates.length ? Math.max(...rates) - Math.min(...rates) : 0;
    }));
}

/** Small line without axes. Decorative: the change next to it is the readable value. */
export function sparkline(line, span) {
    const known = line.filter((p) => p.rate !== null);
    if (known.length < 2) return html`<span class="spark"></span>`;
    const rates = known.map((p) => p.rate);
    const middle = (Math.max(...rates) + Math.min(...rates)) / 2;
    const place = (rate) => 50 - ((rate - middle) / span) * 80;
    const points = line.map((p, i) => ({ x: (i / (line.length - 1)) * 100, y: p.rate === null ? null : place(p.rate) }));
    const end = points.findLast((p) => p.y !== null);
    return html`<span class="spark" aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="none">${lines(points, 'line-quiet')}</svg><i style="left:${end.x.toFixed(1)}%;top:${end.y.toFixed(1)}%"></i></span>`;
}

const STEPS = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2];

function axis(rates) {
    const low = Math.min(...rates);
    const high = Math.max(...rates);
    const step = STEPS.find((s) => Math.ceil(high / s) - Math.floor(low / s) <= 4) ?? 0.25;
    const from = Math.floor(low / step);
    const to = Math.max(from + 1, Math.ceil(high / step));
    return { min: from * step, max: to * step, digits: step < 0.01 ? 1 : 0, ticks: Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step) };
}

/** Points of the detail chart: the rate of each day (when a day has enough matches) and the seven-day rate. */
export function trendPoints(days) {
    const average = movingRate(days);
    return days.map((d, i) => ({ day: d.day, matches: d.matches, rate: d.matches >= LOW_SAMPLE ? d.wins / d.matches : null, average: average[i].rate }));
}

export function readout(point) {
    const parts = [
        point.rate === null ? '' : `${pct(point.rate)} that day`,
        point.average === null ? '' : `${pct(point.average)} over 7 days`
    ].filter(Boolean);
    return html`<b>${dayName(point.day)}</b> ${parts.join(', ') || 'too few matches'}`;
}

export function trendChart(points) {
    const rates = points.flatMap((p) => [p.rate, p.average]).filter((r) => r !== null);
    if (points.filter((p) => p.average !== null).length < 2) return html`<p class="muted small">Too few matches at this rank to draw a trend.</p>`;
    const { min, max, ticks, digits } = axis(rates);
    const top = (rate) => 100 - ((rate - min) / (max - min)) * 100;
    const across = (i) => (i / (points.length - 1)) * 100;
    const series = (key) => points.map((p, i) => ({ x: across(i), y: p[key] === null ? null : top(p[key]) }));
    const last = points.findLastIndex((p) => p.average !== null);
    const daily = stretches(series('rate')).length > 0;
    return html`<figure class="trend">
        <figcaption><h3>Win rate over ${points.length} days</h3>
            <p class="trend-key">${daily ? html`<span><i class="key-daily"></i>Each day</span>` : ''}<span><i class="key-average"></i>${TREND_WINDOW}-day average</span></p></figcaption>
        <p class="trend-readout small" data-readout>${readout(points[last])}</p>
        <div class="trend-plot" data-plot>
            ${ticks.map((t) => html`<span class="trend-tick" style="top:${top(t).toFixed(2)}%">${pct(t, digits)}</span>`)}
            <div class="trend-area" data-area><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                ${ticks.map((t) => html`<line class="grid" x1="0" x2="100" y1="${top(t).toFixed(2)}" y2="${top(t).toFixed(2)}"/>`)}
                ${lines(series('rate'), 'line-daily')}${lines(series('average'), 'line-average')}
            </svg><i class="trend-dot" style="left:${across(last).toFixed(2)}%;top:${top(points[last].average).toFixed(2)}%"></i><i class="trend-cross" data-cross hidden></i></div>
        </div>
        <p class="trend-dates small"><span>${dayName(points[0].day)}</span><span>${dayName(points.at(-1).day)}</span></p>
        <details class="stats-more"><summary>Show as a table</summary><div class="table-wrap"><table class="table"><caption class="sr-only">Win rate by day</caption>
            <thead><tr><th scope="col">Day</th><th scope="col">Win rate</th><th scope="col">${TREND_WINDOW}-day average</th><th scope="col">Matches</th></tr></thead>
            <tbody>${[...points].reverse().map((p) => html`<tr><th scope="row">${dayName(p.day)}</th><td>${pct(p.rate)}</td><td>${pct(p.average)}</td><td>${num(p.matches)}</td></tr>`)}</tbody>
        </table></div></details>
    </figure>`;
}

/** Head to head: one hero against another, over whole matches and in the same lane, and what to buy. */
import { $, edgeBar, edgeText, emptyBox, errorBox, heroIcon, html, icon, itemIcon, on, pickHero, render, skeleton } from '../core/ui.js';
import { hero, item } from '../core/assets.js';
import { getCounters, getHeroStats, getItemStats } from '../core/deadlock.js';
import { go } from '../core/router.js';
import { counterRows, heroRates } from '../lib/stats.js';
import { clock, fixed, num, pct, points } from '../lib/format.js';
import { createDataSet, drawStatus, followStatus } from './dataset.js';
import { redraw } from './dom.js';
import { filterSelects, linkTo, onFilters, readFilters } from './filters.js';
import { ITEM_MIN_MATCHES, isClear, itemLifts } from './insight.js';
import { rememberHero } from './picker.js';

const MAX_ITEMS = 8;
// Tier 5 items show up in too few standard matches to plan a purchase around.
const MAX_TIER = 4;

export function mountVersus(root, { heroId, enemyId, query, signal }) {
    const [mine, theirs] = [hero(heroId).name, hero(enemyId).name];
    let filters = readFilters(query);
    rememberHero(heroId);

    render(root, html`
        <header>
            <h1 class="sr-only">${mine} vs ${theirs}</h1>
            <div class="vs-head">
                <button type="button" class="vs-hero" data-change="mine">${heroIcon(heroId, 'lg')}<span>${mine}</span><span class="sr-only">, change your hero</span></button>
                <button type="button" class="vs-swap" data-swap>${icon('sync')}<span>Swap<span class="sr-only"> sides</span></span></button>
                <button type="button" class="vs-hero" data-change="theirs">${heroIcon(enemyId, 'lg')}<span>${theirs}</span><span class="sr-only">, change the enemy hero</span></button>
            </div>
        </header>
        <div class="section">
            <div class="mu-controls">${filterSelects(filters)}</div>
            <p class="mu-status" data-status></p>
        </div>
        <div class="mu-body vs-body" data-body>
            <section class="section" data-numbers></section>
            <section class="section" data-items></section>
        </div>
        <nav class="row row-wrap" aria-label="More on these heroes" data-links></nav>`);

    const part = (selector) => $(selector, root);
    const set = createDataSet({
        heroStats: getHeroStats,
        whole: (f, options) => getCounters({ ...f, sameLane: false }, options),
        lane: (f, options) => getCounters({ ...f, sameLane: true }, options),
        usualItems: (f, options) => getItemStats({ ...f, heroId }, options),
        versusItems: (f, options) => getItemStats({ ...f, heroId, enemyIds: [enemyId] }, options)
    }, { signal, onChange: draw });

    function draw() {
        const rates = set.data('heroStats') ? heroRates(set.data('heroStats')) : null;
        // The enemy's row holds the same matches seen from the other side, so one row is enough.
        const find = (source) => (rates && set.data(source) ? counterRows(set.data(source), rates, heroId).find((r) => r.heroId === enemyId) ?? null : undefined);
        const [whole, lane] = [find('whole'), find('lane')];
        drawStatus(part('[data-status]'), set);
        part('[data-body]').classList.toggle('is-old', set.busy);
        part('[data-body]').setAttribute('aria-busy', String(set.busy));
        redraw(part('[data-numbers]'), numbers(whole, lane));
        redraw(part('[data-items]'), items(whole));
        redraw(part('[data-links]'), html`
            <a class="btn" href="${linkTo('/draft', set.filters, { a: heroId, b: enemyId })}">Open in draft tool</a>
            <a class="btn" href="${linkTo(`/matchups/${heroId}`, set.filters)}">All ${mine} matchups</a>
            <a class="btn" href="${linkTo(`/matchups/${enemyId}`, set.filters)}">All ${theirs} matchups</a>`);
    }

    function numbers(whole, lane) {
        const error = set.error('heroStats') ?? set.error('whole');
        if (error) return errorBox(error, { title: 'This matchup did not load' });
        if (whole === undefined) return skeleton(9);
        if (whole === null) return emptyBox('Too few matches', `${mine} and ${theirs} have hardly met with these filters. Try a longer time window or a wider rank range.`);
        const laneCell = (show) => (lane ? show(lane) : lane === null ? 'Too few' : set.error('lane') ? 'Failed' : '…');
        const line = (label, show, note = '') => html`<tr><th scope="row">${label}${note ? html`<small>${note}</small>` : ''}</th><td>${show(whole)}</td><td>${laneCell(show)}</td></tr>`;
        const difference = (value, digits) => {
            const size = Math.abs(value).toFixed(digits);
            return Number(size) === 0 ? size : `${value > 0 ? '+' : '−'}${digits ? size : num(Math.abs(value))}`;
        };
        return html`<p class="vs-verdict">${verdict(whole)}</p>
            ${set.error('lane') ? html`<p class="vs-partial" role="alert">The same-lane numbers did not load. <button class="link" type="button" data-retry>Try again</button></p>` : ''}
            <div class="table-wrap"><table class="table vs-table">
                <caption class="sr-only">${mine} against ${theirs}</caption>
                <thead><tr><td></td><th scope="col">Whole match</th><th scope="col">Same lane</th></tr></thead>
                <tbody>
                    ${line(`${mine} wins`, (r) => html`<b>${pct(r.rate)}</b>`)}
                    ${line('Expected', (r) => pct(r.expected), "From both heroes' overall win rates")}
                    ${line('Edge', (r) => html`<span class="vs-edge"><span><b class="${isClear(r) ? (r.edge > 0 ? 'pos' : 'neg') : ''}">${points(r.edge)}</b> ±${fixed(r.edgeMargin * 100)}</span>${edgeBar(r.edge, 0.025)}</span>`, 'What the matchup adds, in points')}
                    ${line('Matches', (r) => num(r.matches))}
                </tbody>
                <tbody>
                    <tr><th scope="rowgroup" colspan="3" class="vs-group">Average per match, ${mine} minus ${theirs}</th></tr>
                    ${line('Souls', (r) => difference(r.soulDiff, 0))}
                    ${line('Kills', (r) => difference(r.kills - r.enemyKills, 1))}
                    ${line('Deaths', (r) => difference(r.deaths - r.enemyDeaths, 1))}
                    ${line('Last hits', (r) => difference(r.lastHitDiff, 0))}
                    ${line('Denies', (r) => difference(r.denyDiff, 1))}
                </tbody>
            </table></div>
            <p class="muted small">Averages cover everything each hero did in the match, not only what they did to each other. Some heroes always farm or fight more, so judge the matchup by the edge.</p>`;
    }

    function verdict(row) {
        const size = Math.abs(row.edge);
        if (!isClear(row) || size < 0.0025) return html`<strong>About what you would expect.</strong> ${mine} wins ${pct(row.rate)} in ${num(row.matches)} matches, and both heroes' overall win rates predict ${pct(row.expected)}.`;
        const degree = size < 0.0075 ? 'Slightly' : size < 0.015 ? 'Noticeably' : 'Much';
        return html`<strong>${degree} ${row.edge > 0 ? 'better' : 'worse'} than expected for ${mine}.</strong> ${mine} wins ${pct(row.rate)} here, ${fixed(size * 100)} points ${row.edge > 0 ? 'more' : 'less'} than both heroes' overall win rates predict.`;
    }

    function items(whole) {
        const title = html`<h2>What to buy against ${theirs}</h2>`;
        const error = set.error('versusItems') ?? set.error('usualItems');
        if (error) return html`${title}${errorBox(error, { title: 'Item numbers did not load' })}`;
        if (whole === null || set.error('whole') || set.error('heroStats')) return '';
        const [usual, versus] = [set.data('usualItems'), set.data('versusItems')];
        if (!usual || !versus) return html`${title}${skeleton(6)}`;
        const lifts = itemLifts(usual, versus, (id) => Boolean(item(id)?.shopable) && item(id).tier <= MAX_TIER)?.slice(0, MAX_ITEMS);
        const rule = html`<p class="muted small">Listed only with at least ${num(ITEM_MIN_MATCHES)} matches in this matchup and a difference well above chance. In a check, 38 of 44 items listed this way were better again in other weeks.</p>`;
        if (!lifts) return html`${title}${emptyBox('Too few matches to judge items', 'Try a longer time window or all ranks.')}${rule}`;
        if (!lifts.length) return html`${title}${emptyBox('No item stands out', `Nothing ${mine} buys does clearly better against ${theirs} than usual. Follow your normal build.`)}${rule}`;
        return html`${title}
            <details class="rule"><summary>What the points mean</summary><p class="mu-explain">Points these items win here beyond what is expected. Late, expensive items always look good, because they are bought in matches already being won. So an item is compared with its own usual win rate, adjusted for what ${theirs} does to everything bought around the same time. The points are lower than the plain difference, because part of any difference is chance.</p></details>
            <ul class="list">${lifts.map((row) => {
                const known = item(row.itemId);
                return html`<li class="list-row">${itemIcon(row.itemId)}
                    <span class="grow stack-tight"><strong>${known.name}</strong><span class="meta">Tier ${known.tier}, bought around ${clock(row.boughtAt)}</span><span class="meta">${pct(row.rate)} won, ${pct(row.expected)} expected</span></span>
                    ${edgeText(row.lift)}</li>`;
            })}</ul>${rule}`;
    }

    const load = () => set.show(filters, ['heroStats', 'whole', 'lane', 'usualItems', 'versusItems']);

    onFilters(root, (next) => { filters = next; load(); });
    on(root, 'click', '[data-retry]', () => set.retry());
    on(root, 'click', '[data-swap]', () => go(linkTo(`/matchups/${enemyId}/${heroId}`, filters)));
    on(root, 'click', '[data-change]', async (event, button) => {
        const changesMine = button.dataset.change === 'mine';
        const id = await pickHero({ title: changesMine ? 'Which hero do you play?' : 'Against which hero?', exclude: [changesMine ? enemyId : heroId] });
        if (id && !signal.aborted) go(linkTo(changesMine ? `/matchups/${id}/${enemyId}` : `/matchups/${heroId}/${id}`, filters));
    });

    load();
    return followStatus(part('[data-status]'), set);
}

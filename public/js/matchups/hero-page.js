/** One hero's matchups: which opponents and partners go better or worse than hero strength alone predicts. */
import { $, edgeBar, edgeText, emptyBox, errorBox, heroIcon, html, icon, on, pickHero, render, segmented, skeleton } from '../core/ui.js';
import { hero } from '../core/assets.js';
import { getCounters, getHeroStats, getSynergy } from '../core/deadlock.js';
import { go, replaceQuery } from '../core/router.js';
import { counterRows, heroRates, synergyRows } from '../lib/stats.js';
import { compact, fixed, num, pct, signed } from '../lib/format.js';
import { createDataSet, drawStatus, followStatus } from './dataset.js';
import { redraw } from './dom.js';
import { filterSelects, linkTo, onFilters, readFilters } from './filters.js';
import { isClear, isEven, standouts } from './insight.js';
import { rememberHero } from './picker.js';

const TABS = {
    opponents: {
        source: 'counters', rows: counterRows,
        preposition: 'against', all: 'All opponents',
        small: 'matchups move the win chance by less than one point: how you play the lane matters more',
        none: 'No matchup stands out'
    },
    partners: {
        source: 'synergy', rows: synergyRows,
        preposition: 'with', all: 'All partners',
        small: 'pairs move the win chance by less than one point: how you play together matters more',
        none: 'No partner stands out'
    }
};
/** Not "easiest" and "hardest": a strong hero that wins less against you than usual can still win most of the time. */
const SIDES = { bad: 'worse than expected', good: 'better than expected' };
const sideTitle = (side, { preposition }) => `${side === 'bad' ? 'Worse' : 'Better'} than expected ${preposition}`;
const SORTS = {
    edge: ['Edge', (row) => row.edge],
    rate: ['Win rate', (row) => row.rate],
    souls: ['Souls', (row) => row.soulDiff],
    matches: ['Matches', (row) => row.matches]
};
/** Full bar length. Lane effects reach about 2.5 points, whole-match effects about 2. */
const barMax = (sameLane) => (sameLane ? 0.025 : 0.02);

export function mountHeroPage(root, { heroId, query, signal }) {
    const name = hero(heroId).name;
    const state = {
        filters: { ...readFilters(query), sameLane: query.get('lane') === 'same' },
        tab: query.get('tab') === 'partners' ? 'partners' : 'opponents',
        sort: Object.hasOwn(SORTS, query.get('sort')) ? query.get('sort') : 'edge',
        ascending: query.get('order') === 'up',
        text: ''
    };
    rememberHero(heroId);

    render(root, html`
        <header class="mu-hero">${heroIcon(heroId, 'lg')}
            <div class="stack-tight grow"><h1>${name}</h1><p class="muted" data-overall></p></div>
            <button class="btn" type="button" data-change>Change<span class="sr-only"> hero</span></button>
        </header>
        <div class="section">
            <div class="mu-controls">${filterSelects(state.filters)}
                ${segmented('lane', [['whole', 'Whole match'], ['same', 'Same lane']], state.filters.sameLane ? 'same' : 'whole', 'Which matches count')}
            </div>
            <div class="mu-tabs">${segmented('tab', [['opponents', 'Opponents'], ['partners', 'Partners']], state.tab, 'Show')}</div>
            <p class="mu-status" data-status></p>
        </div>
        <div class="mu-body" data-body>
            <section class="section" data-top></section>
            <section class="section" data-all>
                <div class="mu-tools"><h2 data-all-title></h2>
                    <label><span class="sr-only">Filter by hero name</span><input class="input" type="search" placeholder="Filter by name" autocomplete="off" data-text></label>
                    <label class="only-narrow"><span class="sr-only">Sort by</span><select class="select" data-sort-select></select></label>
                </div>
                <div class="stack" data-table></div>
            </section>
        </div>`);

    const set = createDataSet({
        heroStats: getHeroStats,
        counters: getCounters,
        synergy: getSynergy
    }, { signal, onChange: draw });
    const part = (selector) => $(selector, root);

    function rowsNow() {
        const { source, rows } = TABS[state.tab];
        const data = set.data(source);
        const stats = set.data('heroStats');
        return data && stats ? rows(data, heroRates(stats), heroId) : null;
    }

    function draw() {
        const tab = TABS[state.tab];
        const error = set.error('heroStats') ?? set.error(tab.source);
        const rows = rowsNow();
        drawOverall();
        drawStatus(part('[data-status]'), set);
        part('[data-body]').classList.toggle('is-old', set.busy);
        part('[data-body]').setAttribute('aria-busy', String(set.busy || !(rows || error)));
        part('[data-all]').hidden = Boolean(error) || rows?.length === 0;
        part('[data-all-title]').textContent = tab.all;
        if (error) redraw(part('[data-top]'), errorBox(error, { title: `The ${state.tab} did not load` }));
        else if (!rows) redraw(part('[data-top]'), html`<div class="cols-2">${Object.keys(SIDES).map((side) => html`<div class="stack"><h2>${sideTitle(side, tab)}</h2>${skeleton(5)}</div>`)}</div>`);
        else if (!rows.length) redraw(part('[data-top]'), emptyBox(`Too few matches for ${name}`, 'Try a longer time window or a wider rank range.'));
        else redraw(part('[data-top]'), topLists(rows, tab));
        drawTable(rows);
    }

    function drawOverall() {
        const row = set.data('heroStats')?.find((r) => r.hero_id === heroId);
        render(part('[data-overall]'), row
            ? html`<span class="${set.busy ? 'dim' : ''}"><b class="mono mu-rate">${pct(row.wins / row.matches)}</b> win rate in ${compact(row.matches)} matches</span>`
            : set.data('heroStats') ? 'No matches with these filters' : set.error('heroStats') ? '' : 'Loading win rate');
    }

    const versusLink = (enemyId) => linkTo(`/matchups/${heroId}/${enemyId}`, set.filters);

    function topLists(rows, tab) {
        const [bad, good] = [standouts(rows, -1), standouts(rows, 1)];
        const list = (side, picks) => html`<div class="stack"><h2>${sideTitle(side, tab)}</h2>${picks.length
            ? html`<ol class="list">${picks.map((row) => html`<li>${topRow(row)}</li>`)}</ol>`
            : html`<p class="muted">${name} does not do clearly ${SIDES[side]} ${tab.preposition} anyone.</p>`}</div>`;
        return html`<details class="rule"><summary>What the edge means</summary><p class="mu-explain"><b>Edge</b> is how many points more or less ${name} wins ${tab.preposition} a hero than both heroes' overall win rates predict, so nobody is listed just for being strong. Most ${tab.small}. For who wins most often outright, sort the full list by win rate.</p></details>
            ${bad.length || good.length
                ? html`<div class="cols-2">${list('bad', bad)}${list('good', good)}</div>`
                : emptyBox(tab.none, 'With these filters every difference is small enough to be chance. More days or all ranks give a clearer answer.')}`;
    }

    function topRow(row) {
        const inside = html`${heroIcon(row.heroId)}<span class="grow stack-tight"><strong>${hero(row.heroId).name}</strong><span class="meta">${pct(row.rate)} won, ${pct(row.expected)} expected</span></span>
            <span class="mu-edge">${edgeText(row.edge)}${edgeBar(row.edge, barMax(set.filters.sameLane))}</span>`;
        return state.tab === 'opponents'
            ? html`<a class="list-row" href="${versusLink(row.heroId)}" data-key="top-${row.heroId}">${inside}${icon('chevron', 16)}</a>`
            : html`<div class="list-row">${inside}</div>`;
    }

    function drawTable(rows = rowsNow()) {
        if (part('[data-all]').hidden) return;
        const opponents = state.tab === 'opponents';
        const columns = Object.entries(SORTS).filter(([key]) => opponents || key !== 'souls');
        const sort = columns.some(([key]) => key === state.sort) ? state.sort : 'edge';
        const value = SORTS[sort][1];
        redraw(part('[data-sort-select]'), columns.flatMap(([key, [label]]) => [false, true].map((up) => html`<option value="${key} ${up ? 'up' : ''}" ${key === sort && up === state.ascending ? html`selected` : ''}>${label}, ${up ? 'lowest' : 'highest'} first</option>`)));
        if (!rows) { redraw(part('[data-table]'), skeleton(8)); return; }
        const visible = rows.filter((row) => hero(row.heroId).name.toLowerCase().includes(state.text))
            .sort((a, b) => (state.ascending ? 1 : -1) * (value(a) - value(b)));
        if (!visible.length) { redraw(part('[data-table]'), html`<p class="muted">No hero has that name.</p>`); return; }
        redraw(part('[data-table]'), html`<div class="table-wrap"><table class="table mu-table">
            <thead><tr><th scope="col">Hero</th>${columns.map(([key, [label]]) => html`<th scope="col" class="col-${key}" aria-sort="${key !== sort ? 'none' : state.ascending ? 'ascending' : 'descending'}"><button type="button" data-sort="${key}" data-key="sort-${key}">${label}</button></th>`)}</tr></thead>
            <tbody>${visible.map((row) => html`<tr>
                <td>${heroCell(row, opponents)}</td>
                <td class="col-edge ${isClear(row) ? '' : 'mu-unclear'}"><div class="mu-edge-cell"><span class="mu-edge">${edgeText(row.edge)}${edgeBar(row.edge, barMax(set.filters.sameLane))}</span><small class="dim only-wide">±${fixed(row.edgeMargin * 100)}</small></div></td>
                <td class="col-rate">${pct(row.rate)}</td>
                ${opponents ? html`<td class="col-souls">${signed(row.soulDiff)}</td>` : ''}
                <td class="col-matches">${num(row.matches)}</td>
            </tr>`)}</tbody></table></div>
            <p class="muted small">Edges are pulled towards zero when there are few matches. About even: any effect is under half a point. Uncertain: too few matches to tell the effect from chance.${opponents ? ` Souls: average difference at the end of the match, ${name} minus the opponent.` : ''}</p>`);
    }

    function heroCell(row, linked) {
        const note = row.lowSample ? 'Few matches' : isClear(row) ? '' : isEven(row) ? 'About even' : 'Uncertain';
        const text = html`${heroIcon(row.heroId, 'sm')}<span class="stack-tight"><strong>${hero(row.heroId).name}</strong><span class="meta"><span class="only-narrow">${compact(row.matches)} matches</span>${note ? html`<span>${note}</span>` : ''}</span></span>`;
        return linked ? html`<a class="mu-cell" href="${versusLink(row.heroId)}" data-key="row-${row.heroId}">${text}</a>` : html`<span class="mu-cell">${text}</span>`;
    }

    const load = () => set.show(state.filters, ['heroStats', TABS[state.tab].source]);

    onFilters(root, (next) => { state.filters = { ...next, sameLane: state.filters.sameLane }; load(); });
    on(root, 'click', '[data-seg]', (event, button) => {
        const { seg, value } = button.dataset;
        for (const other of button.parentElement.children) other.setAttribute('aria-pressed', String(other === button));
        if (seg === 'lane') {
            state.filters = { ...state.filters, sameLane: value === 'same' };
            replaceQuery({ lane: value === 'same' ? 'same' : '' });
        } else {
            state.tab = value;
            replaceQuery({ tab: value === 'partners' ? value : '' });
        }
        load();
    });
    function sortBy(key, ascending) {
        state.sort = key;
        state.ascending = ascending;
        replaceQuery({ sort: key === 'edge' ? '' : key, order: ascending ? 'up' : '' });
        drawTable();
    }
    on(root, 'click', '[data-sort]', (event, button) => {
        const { sort } = button.dataset;
        sortBy(sort, sort === state.sort && !state.ascending);
    });
    on(root, 'change', '[data-sort-select]', (event, select) => {
        const [key, up] = select.value.split(' ');
        sortBy(key, Boolean(up));
    });
    on(root, 'input', '[data-text]', (event, input) => { state.text = input.value.trim().toLowerCase(); drawTable(); });
    on(root, 'click', '[data-retry]', () => set.retry());
    on(root, 'click', '[data-change]', async () => {
        const id = await pickHero({ title: 'Which hero do you play?' });
        if (id && !signal.aborted) go(linkTo(`/matchups/${id}`, state.filters, { lane: state.filters.sameLane ? 'same' : '', tab: state.tab === 'partners' ? 'partners' : '' }));
    });

    load();
    return followStatus(part('[data-status]'), set);
}

/** Item statistics: what to buy, compared with other items of the same tier. */
import { emptyBox, errorBox, heroIcon, html, icon, itemIcon, edgeBar, edgeText, debounce, loadStyles, on, openSheet, pickHero, render, segmented, skeleton, stat, stepIntoSheet, tierMark, $ } from '../core/ui.js';
import { ensureItems, hero, heroList, item } from '../core/assets.js';
import { apiUrl, getHeroStats, getItemStats } from '../core/deadlock.js';
import { getJson } from '../core/http.js';
import { replaceQuery } from '../core/router.js';
import { load, minutes, onStatus } from '../core/sync.js';
import { clock, compact, num, pct, points } from '../lib/format.js';
import { LOW_SAMPLE } from '../lib/stats.js';
import { LIST_RULE, rankTiers } from '../lib/tiers.js';
import { apiFilters, countText, describe, filterQuery, RANK_MEANING, readFilters, searchField, select, timeAndRank } from '../stats/filters.js';
import { COMMON_SHARE, itemNumbers, RARE_SHARE, TIERS, tierAverages, typicalOrder } from '../stats/item-numbers.js';
import { announce, BUSY_TEXT, createLoader, freshText } from '../stats/loader.js';
import { focusKey, onSort, plusMinus, readSort, redraw, sortControl, sortQuery, sortRows, splitFew, table } from '../stats/table.js';

export const title = 'Items';

const DEFAULT_SORT = 'edge';
const BUYERS_SHOWN = 6;
const SHOWN = 15;
/** The shop has one price for each of its own tiers. The page says the price, because its letters are called tiers. */
const PRICES = { 1: 800, 2: 1600, 3: 3200, 4: 6400 };
const price = (tier) => `${num(PRICES[tier])} souls`;
const SLOTS = [['', 'All slots'], ['weapon', 'Weapon'], ['vitality', 'Vitality'], ['spirit', 'Spirit']];
const TIER_OPTIONS = [['', 'All prices'], ...TIERS.map((tier) => [String(tier), price(tier)])];
const FEW_TEXT = `Bought in under ${LOW_SAMPLE} matches: too few to rank`;

const slotName = (slot) => SLOTS.find(([value]) => value === slot)?.[1] ?? '';
/** An item that is only just better or worse than its tier may be so by chance; it stays uncoloured. */
const edgeValue = (row) => (!row.few && Math.abs(row.edge) > row.margin ? edgeText(row.edge) : html`<span class="edge">${points(row.edge)}</span>`);

const COLUMNS = [
    { key: 'name', label: 'Item', first: 'asc', value: (r) => r.name, cell: (r) => html`${itemIcon(r.id, 'sm')}<span>${r.name}</span>${tierMark(r.grade, 'sm')}` },
    { key: 'edge', label: 'Against its price', rate: true, value: (r) => r.edge, cell: (r) => html`<span class="edge-cell">${edgeBar(r.edge, 0.06)}<span>${edgeValue(r)}${plusMinus(r)}</span></span>` },
    { key: 'rate', label: 'Win\u00a0rate', rate: true, value: (r) => r.rate, cell: (r) => pct(r.rate) },
    { key: 'share', label: 'Bought\u00a0in', value: (r) => r.share, cell: (r) => pct(r.share) },
    { key: 'time', label: 'Average time', first: 'asc', value: (r) => r.buyTime, cell: (r) => clock(r.buyTime) },
    { key: 'cost', label: 'Price', first: 'asc', value: (r) => r.cost, cell: (r) => num(r.cost) },
    { key: 'slot', label: 'Slot', first: 'asc', words: true, value: (r) => r.slot, cell: (r) => slotName(r.slot) },
    { key: 'matches', label: 'Matches', value: (r) => r.matches, cell: (r) => compact(r.matches) }
];

function phoneRow(row, column) {
    const byEdge = ['name', 'edge', 'slot', 'cost'].includes(column.key);
    return html`<li><button type="button" class="list-row stats-row" data-open="${row.id}" data-key="open-${row.id}" aria-haspopup="dialog">
        ${itemIcon(row.id)}
        <span class="grow stack-tight"><strong>${row.name}</strong><span class="meta">${price(row.tier)}${row.share === null ? '' : `, ${pct(row.share, row.share < 0.1 ? 1 : 0)} buy it`}</span></span>
        <span class="row-value">${byEdge ? html`<b><span class="sr-only">against its price </span>${edgeValue(row)}</b><small>${row.few ? plusMinus(row) : html`<span class="sr-only">win rate </span>${pct(row.rate)}`}</small>`
            : html`<b>${column.cell(row)}</b><small>${points(row.edge)}<span class="sr-only"> against its price</span></small>`}</span>
        <span class="row-tier">${tierMark(row.grade)}</span>
    </button></li>`;
}

function phoneList({ ranked, few }, column, all) {
    const byEdge = ['name', 'edge', 'slot', 'cost'].includes(column.key);
    return html`<div class="stats-legend" aria-hidden="true"><span class="grow">Item</span><span class="row-value">${byEdge ? 'Points' : column.label}</span><span class="row-tier">Tier</span></div>
        <ul class="list">${(all ? ranked : ranked.slice(0, SHOWN)).map((r) => phoneRow(r, column))}${few.length && (all || ranked.length <= SHOWN) ? html`<li class="stats-few">${FEW_TEXT}</li>${few.map((r) => phoneRow(r, column))}` : ''}</ul>
        ${!all && ranked.length > SHOWN ? html`<button class="btn btn-block" type="button" data-all data-key="all">Show all ${num(ranked.length + few.length)}</button>` : ''}`;
}

function orderView(entries, name) {
    if (entries.every((r) => r.share === null)) {
        return emptyBox(`The number of ${name} matches did not load`, 'Without it there is no telling which items are common.', html`<button class="btn" type="button" data-retry>Try again</button>`);
    }
    const phases = typicalOrder(entries);
    if (!phases.some((phase) => phase.items.length)) return emptyBox('Nothing is bought that often', `No item that fits these filters is bought in ${pct(COMMON_SHARE, 0)} or more of ${name} matches.`);
    return html`<p class="muted small">Items bought in at least ${pct(COMMON_SHARE, 0)} of ${name} matches, by the average time they are bought. It mixes many builds, so nobody buys exactly this list.</p>
        <div class="phases">${phases.map((phase) => html`<section class="stack"><h2>${phase.label} <small class="muted">${phase.note}</small></h2>
            ${phase.items.length ? html`<ol class="list">${phase.items.map((r) => html`<li><button type="button" class="list-row stats-row" data-open="${r.id}" data-key="open-${r.id}" aria-haspopup="dialog">
                ${itemIcon(r.id)}<span class="grow stack-tight"><strong>${r.name}</strong><span class="meta">${price(r.tier)}, bought in ${pct(r.share, 0)}</span></span>
                <span class="row-value"><b>${clock(r.buyTime)}</b>${r.few ? '' : html`<small>${points(r.edge)}<span class="sr-only"> against its price</span></small>`}</span></button></li>`)}</ol>`
                : html`<p class="muted small">Nothing with these filters.</p>`}</section>`)}</div>
        <p class="muted small">On the right: average time bought, and the win rate against other items of the same price.</p>`;
}

function meanings(averages, who) {
    return html`<details class="stats-more"><summary>What the numbers mean</summary><dl class="meanings">
        <dt>Tiers</dt><dd>${LIST_RULE} They rank the items of one price by how many points they win more than its average.</dd>
        <dt>Against its price</dt><dd>The item's win rate minus the average of all items of its price bought ${who}, in points. ${averages ? `Those averages are ${TIERS.map((tier) => `${pct(averages.get(tier))} for ${price(tier)}`).join(', ')}.` : ''} Green and red mean the difference is larger than chance would explain.</dd>
        <dt>It is a comparison, not proof</dt><dd>Some items are bought because a match is going well or badly. Metal Skin, for example, is near the bottom for almost every hero, most likely because players buy it when an enemy gun is already winning.</dd>
        <dt>Bought in</dt><dd>Share of matches in which the item was bought at least once: of the hero's matches when a hero is chosen, otherwise of all matches played by all players.</dd>
        <dt>Average time</dt><dd>Match time when it was bought, on average.</dd>
        <dt>Sold or upgraded</dt><dd>Share of purchases that did not last to the end. Building an item into a better one counts too, which is why it is high for cheap items.</dd>
        <dt>Rank</dt><dd>${RANK_MEANING}</dd>
    </dl></details>`;
}

/**
 * How often each hero buys the item. This query is slow (2 to 9 s, and it times out with a rank
 * filter), so it always covers the same 30 days and all ranks, and it is not retried.
 */
function getBuyers(itemId, options) {
    const url = apiUrl('/analytics/hero-stats', { include_item_ids: itemId });
    return load(url, async () => (await getJson(url, { attempts: 1, timeoutMs: 15_000 })).map((r) => ({ hero_id: r.hero_id, matches: r.matches })), { ttl: minutes(24 * 60), ...options });
}

export async function mount(root, { query, signal }) {
    await Promise.all([loadStyles('heroes'), loadStyles('items')]);
    if (signal.aborted) return undefined;

    const oneOf = (options, value) => (options.some(([known]) => known === value) ? value : '');
    const playable = (id) => (heroList().some((h) => h.id === id) ? id : null);
    const view = {
        ...readFilters(query),
        hero: playable(Number(query.get('hero'))),
        slot: oneOf(SLOTS, query.get('slot')),
        tier: oneOf(TIER_OPTIONS, query.get('tier')),
        search: query.get('q') ?? '',
        all: false,
        rare: query.get('rare') === '1',
        order: query.get('view') === 'order',
        sort: readSort(query, COLUMNS, DEFAULT_SORT),
        open: Number(query.get('item')) || null
    };
    let sheet = null;
    let entries = [];
    const wide = matchMedia('(min-width: 860px)');

    render(root, html`<div class="page-head"><h1 class="sr-only">Items</h1><p>Strongest items, each compared with others of the same price. +2.0 means two points more wins.</p></div>
        <section class="section">
            <div class="stats-bar items-bar"><button class="btn hero-choice" type="button" data-choose-hero aria-haspopup="dialog"></button>${searchField('Find an item', view.search)}
                <div class="filters">${select('slot', 'Slot', SLOTS, view.slot)}${select('tier', 'Price', TIER_OPTIONS, view.tier)}${timeAndRank(view)}</div></div>
            <div data-switch></div>
            <div class="stats-head"><p class="fresh" role="status" data-status></p><div class="only-narrow" data-sorting></div></div>
            <div data-list>${skeleton(8)}</div>
        </section>
        <section class="section stats-foot" data-meanings></section>`);
    const list = $('[data-list]', root);

    const stats = createLoader(signal, draw);
    const buyers = createLoader(signal, drawBuyers);

    function drawControls() {
        render($('[data-choose-hero]', root), html`${view.hero ? heroIcon(view.hero, 'xs') : icon('heroes')}<span class="truncate">${view.hero ? hero(view.hero).name : 'Any hero'}</span>${icon('chevron', 16)}`);
        $('[data-choose-hero]', root).setAttribute('aria-label', view.hero ? `Hero: ${hero(view.hero).name}. Change` : 'Hero: any. Choose one');
        redraw($('[data-switch]', root), view.hero ? segmented('view', [['ranking', 'Ranking'], ['order', 'Typical order']], isOrder() ? 'order' : 'ranking', 'How to show the items') : '');
    }

    const isOrder = () => view.order && Boolean(view.hero);

    /** Matches played by the people counted: one hero's, or every player's. */
    function playerMatches({ shown, parts }) {
        const rows = parts.heroes?.data ?? [];
        if (shown.hero) return rows.find((r) => r.hero_id === shown.hero)?.matches ?? null;
        return rows.reduce((total, r) => total + r.matches, 0) || null;
    }

    function drawStatus() {
        const { parts, shown, loading } = stats.state;
        const line = $('[data-status]', root);
        if (loading || !parts) { announce(line, loading ? BUSY_TEXT : ''); return; }
        const players = playerMatches(stats.state);
        const count = players ? `${countText(shown.hero ? players : players / 12, shown)}.\n` : '';
        announce(line, `${count}${freshText(parts.items)}`);
    }

    function draw() {
        const { state } = stats;
        drawStatus();
        list.setAttribute('aria-busy', String(state.loading));
        if (state.error) {
            entries = [];
            render(list, errorBox(state.error));
            return;
        }
        if (!state.parts) {
            render(list, skeleton(8));
            return;
        }
        entries = itemNumbers(state.parts.items.data, shopItem, playerMatches(state));
        const likely = entries.filter((r) => !r.few && (r.share === null || !state.shown.hero || r.share >= RARE_SHARE));
        TIERS.forEach((tier) => rankTiers(likely.filter((r) => r.tier === tier).sort((a, b) => b.edge - a.edge)).forEach((grade, row) => { row.grade = grade; }));
        drawList();
        drawMeanings();
        drawSheet();
    }

    function shopItem(id) {
        const found = item(id);
        return found?.shopable ? found : undefined;
    }

    function drawMeanings() {
        const { parts, shown } = stats.state;
        const box = $('[data-meanings]', root);
        const open = $('details', box)?.open;
        redraw(box, meanings(tierAverages(parts.items.data, shopItem), shown.hero ? `on ${hero(shown.hero).name}` : 'by anybody'));
        if (open) $('details', box).open = true;
    }

    /** Slot, tier and search narrow the list; they do not change what an item is compared with. */
    function drawList() {
        const { shown } = stats.state;
        const text = view.search.trim().toLowerCase();
        const fitting = entries.filter((r) => (!view.slot || r.slot === view.slot) && (!view.tier || r.tier === Number(view.tier)) && r.name.toLowerCase().includes(text));
        const column = COLUMNS.find((c) => c.key === view.sort.key);
        // Somebody who types a name wants that item, however rarely it is bought.
        const hiding = shown.hero && !view.rare && !text;
        const rows = hiding ? fitting.filter((r) => r.share === null || r.share >= RARE_SHARE) : fitting;
        const rare = shown.hero && !text ? fitting.filter((r) => r.share !== null && r.share < RARE_SHARE).length : 0;
        const order = isOrder() && shown.hero;
        redraw($('[data-sorting]', root), order ? '' : sortControl(COLUMNS, view.sort));

        if (!entries.length) {
            render(list, emptyBox('No purchases with these filters', 'Try a longer period or a wider rank.', html`<button class="btn" type="button" data-reset>Show all ranks, 30 days</button>`));
        } else if (!fitting.length) {
            render(list, emptyBox('No item fits', text ? `Nothing found for “${view.search.trim()}” with this slot and price.` : 'There is no item with this slot and price.', html`<button class="btn" type="button" data-clear>Clear search, slot and price</button>`));
        } else if (order) {
            redraw(list, orderView(fitting, hero(shown.hero).name));
        } else {
            const parts = splitFew(sortRows(rows, column, view.sort.dir), column);
            redraw(list, html`${rows.length ? (wide.matches
                ? table({ caption: 'Item statistics', columns: COLUMNS, sort: view.sort, fewText: FEW_TEXT, ...parts })
                : phoneList(parts, column, view.all || Boolean(text))) : ''}
                ${rare ? html`<p class="rare"><span class="muted">${num(rare)} ${rare === 1 ? 'item' : 'items'} bought in under ${pct(RARE_SHARE, 0)} of ${hero(shown.hero).name} matches.</span>
                    <button class="btn" type="button" data-rare data-key="rare">${view.rare ? 'Hide them' : 'Show them'}</button></p>` : ''}`);
        }
    }

    function drawSheet() {
        if (!view.open) return;
        const known = shopItem(view.open);
        if (!known) { closeSheet(); return; }
        if (!sheet) sheet = openSheet(known.name, html`<div class="stack sheet-hero" data-item-sheet></div><section class="stack" data-buyers></section>`, { onClose: closeSheet, addressed: true });
        const { shown } = stats.state;
        const row = entries.find((r) => r.id === view.open);
        const who = shown.hero ? `${hero(shown.hero).name} matches` : 'all matches played';
        render($('[data-item-sheet]', sheet.body), html`
            <div class="row">${itemIcon(known.id, 'lg')}${tierMark(row?.grade)}<div class="stack-tight"><p>${num(known.cost)} souls. ${slotName(known.slot)}.</p>
                <p class="muted small">${known.active ? 'Active: you have to use it.' : 'Passive: it works by itself.'}</p></div></div>
            ${row ? html`<dl class="stats item-stats">
                    ${stat('Against its price', edgeValue(row), plusMinus(row) ? html`${plusMinus(row)} points` : 'points')}
                    ${stat('Win rate', pct(row.rate), `average at this price ${pct(row.tierRate)}`)}
                    ${stat('Bought in', pct(row.share), `of ${who}`)}
                    ${stat('Average time', clock(row.buyTime), `${pct(row.buyPoint, 0)} into the match`)}
                    ${stat('Sold or upgraded', pct(row.gone, 0), row.goneTime ? `at ${clock(row.goneTime)} on average` : '')}
                    ${stat('Matches', compact(row.matches), 'with this item')}</dl>
                    <p class="muted small">${describe(shown)}${shown.hero ? `, ${hero(shown.hero).name} only` : ''}.${row.few ? ' Few matches: treat the win rate as a guess.' : ''}</p>`
                : emptyBox('No numbers for this item', `It was hardly bought ${shown.hero ? `on ${hero(shown.hero).name} ` : ''}with these filters.`)}`);
        loadBuyers();
    }

    function loadBuyers() {
        if (buyers.state.wanted === view.open && !buyers.state.error) { drawBuyers(); return; }
        buyers.run(view.open, { rows: (options) => getBuyers(view.open, options), heroes: (options) => getHeroStats({}, options) });
    }

    /** An extra: when it fails or finds nothing, the sheet simply has no list of heroes. */
    function drawBuyers() {
        const box = sheet && $('[data-buyers]', sheet.body);
        const { shown, wanted, parts, loading } = buyers.state;
        if (!box || wanted !== view.open) return;
        const heading = html`<h3>Bought most on <small class="muted">last 30 days, all ranks</small></h3>`;
        if (loading) { render(box, html`${heading}${skeleton(3)}`); return; }
        const total = new Map((parts?.heroes?.data ?? []).map((r) => [r.hero_id, r.matches]));
        const rows = (shown === view.open ? parts.rows.data : [])
            .filter((r) => r.matches >= LOW_SAMPLE && total.get(r.hero_id) >= LOW_SAMPLE)
            .map((r) => ({ id: r.hero_id, share: Math.min(1, r.matches / total.get(r.hero_id)) }))
            .sort((a, b) => b.share - a.share)
            .slice(0, BUYERS_SHOWN);
        render(box, rows.length ? html`${heading}<ul class="list">${rows.map((r) => html`<li><a class="list-row" href="#/items?${heroQuery(r.id)}">${heroIcon(r.id, 'sm')}<strong class="grow">${hero(r.id).name}</strong><span class="muted small">in ${pct(r.share, 0)} of matches</span>${icon('chevron', 16)}</a></li>`)}</ul>` : '');
    }

    function heroQuery(id) {
        const { days, rank } = filterQuery(view);
        return new URLSearchParams({ hero: id, ...(days && { days }), ...(rank && { rank }) }).toString();
    }

    /** Also runs when the user follows a link in the sheet: the address then belongs to the next view. */
    function closeSheet() {
        const id = view.open;
        sheet = null;
        view.open = null;
        if (signal.aborted) return;
        replaceQuery({ item: null });
        if (document.activeElement === document.body) focusKey(list, `open-${id}`);
    }

    function loadStats() {
        const wanted = { days: view.days, rank: view.rank, hero: view.hero };
        const filters = apiFilters(wanted);
        stats.run(wanted, {
            async items(options) {
                const result = await getItemStats({ ...filters, heroId: wanted.hero ?? undefined }, options);
                await ensureItems(result.data.map((r) => r.item_id));
                return result;
            },
            heroes: (options) => getHeroStats(filters, options)
        });
    }

    /** Changes that only affect how loaded numbers are shown. */
    function show(entry, urlEntry) {
        Object.assign(view, entry);
        replaceQuery(urlEntry);
        if (stats.state.parts) drawList();
    }

    const setSort = (sort) => show({ sort }, sortQuery(sort, COLUMNS, DEFAULT_SORT));
    const setNarrowing = (entry) => show(entry, { q: { ...view, ...entry }.search.trim(), slot: { ...view, ...entry }.slot, tier: { ...view, ...entry }.tier });

    on(root, 'change', '[data-filter]', (event, target) => {
        const name = target.dataset.filter;
        if (name === 'slot' || name === 'tier') { setNarrowing({ [name]: target.value }); return; }
        view[name] = name === 'days' ? Number(target.value) : target.value;
        replaceQuery(filterQuery(view));
        loadStats();
    });
    on(root, 'click', '[data-choose-hero]', async () => {
        const chosen = await pickHero({ title: 'Items for which hero?', allowNone: 'Any hero' });
        if (chosen === null || signal.aborted || (chosen || null) === view.hero) return;
        view.hero = chosen || null;
        replaceQuery({ hero: view.hero });
        // The order view and the rarely bought items only exist for a single hero.
        if (!view.hero) {
            Object.assign(view, { rare: false, order: false });
            replaceQuery({ rare: null, view: null });
        }
        drawControls();
        loadStats();
    });
    const search = debounce((value) => { if (!signal.aborted) setNarrowing({ search: value }); }, 120);
    on(root, 'input', '[data-search]', (event, target) => search(target.value));
    on(root, 'click', '[data-seg="view"]', (event, target) => {
        const order = target.dataset.value === 'order';
        show({ order }, { view: order ? 'order' : null });
        drawControls();
    });
    onSort(root, COLUMNS, () => view.sort, setSort);
    on(root, 'click', '[data-all]', () => { view.all = true; drawList(); });
    on(root, 'click', '[data-rare]', () => show({ rare: !view.rare }, { rare: view.rare ? null : 1 }));
    on(root, 'click', '[data-retry]', loadStats);
    on(root, 'click', '[data-clear]', () => {
        $('[data-search]', root).value = '';
        $('[data-filter="slot"]', root).value = '';
        $('[data-filter="tier"]', root).value = '';
        setNarrowing({ search: '', slot: '', tier: '' });
    });
    on(root, 'click', '[data-reset]', () => {
        $('[data-filter="days"]', root).value = '30';
        $('[data-filter="rank"]', root).value = '';
        Object.assign(view, { days: 30, rank: '' });
        replaceQuery(filterQuery(view));
        loadStats();
    });
    on(root, 'click', '[data-open]', (event, target) => {
        view.open = Number(target.dataset.open);
        stepIntoSheet();
        replaceQuery({ item: view.open });
        drawSheet();
    });

    wide.addEventListener('change', () => stats.state.parts && drawList(), { signal });
    const stopStatus = onStatus(drawStatus);
    drawControls();
    loadStats();
    return () => { search.cancel(); stopStatus(); };
}

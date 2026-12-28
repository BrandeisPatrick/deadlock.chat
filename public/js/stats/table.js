/**
 * Sorting and table pieces shared by the hero and item statistics.
 *
 * A column is { key, label, value(row), cell(row), first, rate }:
 *   first   direction used when the column is picked: 'desc' (default) or 'asc'
 *   rate    the value is a win rate or built on one, so rows with few matches go last
 */
import { fixed, html } from '../lib/format.js';
import { $, icon, on, render } from '../core/ui.js';

/** From this margin on (in either direction) a win rate is shown with its uncertainty. */
const NOTABLE_MARGIN = 0.01;

/** "±2.1" for a row whose win rate rests on few matches, otherwise an empty string. */
export function plusMinus(row) {
    return row.margin >= NOTABLE_MARGIN ? html`<small class="give">±${fixed(row.margin * 100)}</small>` : '';
}

const firstDirection = (column) => column.first ?? 'desc';

export function readSort(query, columns, fallback) {
    const column = columns.find((c) => c.key === query.get('sort')) ?? columns.find((c) => c.key === fallback);
    const dir = query.get('dir');
    return { key: column.key, dir: dir === 'asc' || dir === 'desc' ? dir : firstDirection(column) };
}

export function sortQuery(sort, columns, fallback) {
    const column = columns.find((c) => c.key === sort.key);
    return { sort: sort.key === fallback ? null : sort.key, dir: sort.dir === firstDirection(column) ? null : sort.dir };
}

/** Picking the active column again turns the order around. */
function nextSort(sort, key, columns) {
    if (sort.key === key) return { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' };
    return { key, dir: firstDirection(columns.find((c) => c.key === key)) };
}

const unknown = (value) => value === null || value === undefined || Number.isNaN(value);

/** Sorted copy. Missing values and, for win rates, rows with few matches go last in either direction. */
export function sortRows(rows, column, dir) {
    const sign = dir === 'asc' ? 1 : -1;
    const group = (row) => (unknown(column.value(row)) ? 2 : column.rate && row.few ? 1 : 0);
    return [...rows].sort((a, b) => {
        if (group(a) !== group(b)) return group(a) - group(b);
        const x = column.value(a);
        const y = column.value(b);
        const order = unknown(x) ? 0 : typeof x === 'string' ? x.localeCompare(y) : x - y;
        return order * sign || a.name.localeCompare(b.name);
    });
}

/** Sort choice for phones, where there are no column headers. */
export function sortControl(columns, sort) {
    const down = sort.dir === 'desc';
    return html`<div class="stats-sort"><label><span class="sr-only">Sort by</span><select class="select" data-sort-by data-key="sort-by">${columns.map((c) => (c.key === sort.key
        ? html`<option value="${c.key}" selected>${c.label}</option>`
        : html`<option value="${c.key}">${c.label}</option>`))}</select></label>
        <button class="icon-btn stats-dir" type="button" data-sort-turn data-key="sort-turn" data-dir="${sort.dir}" aria-label="${down ? 'Highest first. Show lowest first' : 'Lowest first. Show highest first'}">${icon('chevron')}</button></div>`;
}

/** Listens to the headings and to the phone's sort control. current() gives the active sort. */
export function onSort(root, columns, current, change) {
    on(root, 'click', '[data-sort]', (event, target) => change(nextSort(current(), target.dataset.sort, columns)));
    on(root, 'click', '[data-sort-turn]', () => change(nextSort(current(), current().key, columns)));
    on(root, 'change', '[data-sort-by]', (event, target) => change(nextSort({}, target.value, columns)));
}

function tableHead(columns, sort) {
    return html`<thead><tr>${columns.map((c) => {
        const dir = c.key === sort.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
        return html`<th scope="col" aria-sort="${dir}"><button type="button" data-sort="${c.key}" data-key="sort-${c.key}">${c.label}</button></th>`;
    })}</tr></thead>`;
}

/** Table with a heading row in front of the rows that have too few matches to rank. */
export function table({ caption, columns, sort, ranked, few, fewText }) {
    const row = (r) => html`<tr data-open="${r.id}">${columns.map((c, i) => (i === 0
        ? html`<th scope="row"><button type="button" class="stats-name" data-key="open-${r.id}" aria-haspopup="dialog">${c.cell(r)}</button></th>`
        : html`<td class="${c.words ? 'words' : ''}">${c.cell(r)}</td>`))}</tr>`;
    return html`<div class="table-wrap stats-table"><table class="table"><caption class="sr-only">${caption}</caption>${tableHead(columns, sort)}
        <tbody>${ranked.map(row)}</tbody>
        ${few.length ? html`<tbody><tr class="stats-few"><td colspan="${columns.length}">${fewText}</td></tr>${few.map(row)}</tbody>` : ''}
    </table></div>`;
}

/** Splits sorted rows into those that can be ranked by this column and those with too few matches. */
export function splitFew(rows, column) {
    return column.rate ? { ranked: rows.filter((r) => !r.few), few: rows.filter((r) => r.few) } : { ranked: rows, few: [] };
}

/** Like render(), but keeps keyboard focus and sideways scroll, which a new sort order would reset. */
export function redraw(element, fragment) {
    const key = element.contains(document.activeElement) ? document.activeElement.dataset.key : '';
    const left = $('.table-wrap', element)?.scrollLeft ?? 0;
    render(element, fragment);
    const wrap = $('.table-wrap', element);
    if (wrap) wrap.scrollLeft = left;
    if (key) focusKey(element, key);
}

export function focusKey(element, key) {
    $(`[data-key="${CSS.escape(key)}"]`, element)?.focus({ preventScroll: true });
}

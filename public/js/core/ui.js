/** Shared UI pieces. Functions return html`` fragments unless noted. */
import { html, trusted, safeUrl, points, timeAgo, esc } from '../lib/format.js';
import { hero, heroList, item, rank } from './assets.js';
import { OWN_RULE } from '../lib/tiers.js';

export { html };

/** Renders a fragment into an element. The only place that writes innerHTML. */
export function render(element, fragment) {
    element.innerHTML = String(html`${fragment}`);
    return element;
}

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** Delegated listener: on(root, 'click', '[data-x]', (event, target) => ...). */
export function on(root, type, selector, handler, options) {
    root.addEventListener(type, (event) => {
        const target = event.target.closest?.(selector);
        if (target && root.contains(target)) handler(event, target);
    }, options);
}

export function debounce(fn, ms) {
    let timer;
    const wrapped = (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
    wrapped.cancel = () => clearTimeout(timer);
    return wrapped;
}

const styles = new Map();
/** Loads /styles/views/<name>.css once and resolves when it is applied. Call it first in mount(). */
export function loadStyles(name) {
    if (!styles.has(name)) {
        styles.set(name, new Promise((resolve) => {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = `./styles/views/${name}.css`;
            link.onload = link.onerror = resolve;
            document.head.append(link);
        }));
    }
    return styles.get(name);
}

const ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    match: '<path d="M5 4v7a7 7 0 0 0 14 0V4"/><path d="M9 21h6M12 18v3M5 6H2M22 6h-3"/>',
    swords: '<path d="M4 4l10 10M4 4h4M4 4v4M20 4 10 14M20 4h-4M20 4v4M7 13l4 4M6 20l3-3M17 13l-4 4M18 20l-3-3"/>',
    draft: '<rect x="3" y="4" width="7" height="7"/><rect x="14" y="4" width="7" height="7"/><rect x="3" y="14" width="7" height="6"/><path d="M14 17h7M17.5 13.5v7"/>',
    heroes: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.600-7 8-7s8 3 8 7"/>',
    items: '<path d="M12 3 4 7v10l8 4 8-4V7z"/><path d="m4 7 8 4 8-4M12 11v10"/>',
    settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    sync: '<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>',
    star: '<path d="m12 3 2.700 5.700 6.300.8-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.5l6.300-.8z"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    chevron: '<path d="m9 5 7 7-7 7"/>',
    back: '<path d="m15 5-7 7 7 7"/>',
    play: '<path fill="currentColor" d="M8 5v14l11-7z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    share: '<path d="M12 15V4M8 7l4-4 4 4M5 13v7h14v-7"/>',
    picture: '<path d="M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6"/><circle cx="15.5" cy="9" r="1"/>',
    send: '<path d="M4 12h15M13 6l6 6-6 6"/>',
    download: '<path d="M12 4v11M8 12l4 4 4-4M5 20h14"/>',
    spark: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 16l.8 2.200L22 19l-2.200.8L19 22l-.8-2.200L16 19l2.200-.8z"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3"/>',
    check: '<path d="m4 13 5 5L20 6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    alert: '<path d="M12 3 2 20h20zM12 10v4M12 17v.5"/>',
    // The orders of the coach.
    aim: '<circle cx="12" cy="12" r="6.5"/><path d="M12 2v6M12 16v6M2 12h6M16 12h6"/>',
    farm: '<path d="M12 3l7 9-7 9-7-9zM12 8l3 4-3 4-3-4z"/>',
    buy: '<path d="M5 8h14l1 13H4zM8.5 11V7a3.5 3.5 0 0 1 7 0v4"/>',
    avoid: '<circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/>',
    push: '<path d="M12 21V5M5 12l7-7 7 7"/>',
    defend: '<path d="m12 3 8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>',
    group: '<circle cx="8.5" cy="8" r="3.5"/><path d="M2 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.5.8 4 2.700 4 5.5"/>',
    save: '<path d="M6 3h12M6 21h12M7.5 3c0 5 9 8 9 18M16.5 3c0 5-9 8-9 18"/>'
};

export function icon(name, size = 20) {
    return html`<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true">${trusted(ICONS[name] ?? '')}</svg>`;
}

/* The three main tabs: solid shapes with stencil gaps, like the headings. */
const SIGNS = {
    home: '<path d="M8.100 7 8.900 3.300c.1-.6.7-.9 1.200-.7l1.900.7 1.900-.7c.5-.2 1.100.1 1.200.7L15.900 7z"/><path d="M3.800 8.200c2.5.6 5.200.9 8.200.9s5.700-.3 8.200-.9c-.6 1.5-1.800 2.300-3.600 2.700H7.400c-1.800-.4-3-1.200-3.600-2.700z"/><path d="M8.300 12h7.400c-.1 2.700-1.600 4.600-3.700 4.600S8.400 14.700 8.300 12z"/><path d="M2.800 22c.2-3.400 2-5.300 5.200-5.900l3.200 3.200V22zM21.200 22c-.2-3.400-2-5.300-5.200-5.900l-3.200 3.200V22z"/>',
    stats: '<path d="M3.5 14.5 6 12.700l2.5 1.800V20h-5zM9.5 9.5 12 7.700l2.5 1.800V20h-5zM15.5 4.300 18 2.5l2.5 1.800V20h-5zM2.5 21h19v1.5h-19z"/>',
    coach: '<path d="M6.300 6.200 7 2.900c.1-.5.5-.8 1-.7 2.300.4 4.5.3 6.700-.2.5-.1 1 .2 1.100.7l.6 3.100c-3.200 1-6.700 1.200-10.100.4z"/><path d="M2.300 7c5.600 2.200 12.600 1.900 18.200-.9.200 1.5-.6 2.5-2.100 3.200-4.300 1.900-9.5 2.100-13.700.6C3.200 9.400 2.300 8.5 2.300 7z"/><path fill-rule="evenodd" d="M5.600 11.300c3.700 1.100 7.900 1 11.600-.2l5.300 2.800-5.200 1.5c-.4 1.900-1.300 3.200-1.300 4 0 .9 1.200 1.300 1.800 2.600H3.300c.1-3.100 1.300-4.900 3.100-5.800-.6-1.5-.9-3.200-.8-4.900zm7.800 1.100a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600z"/>'
};
export const sign = (name) => html`<svg class="icon" width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${trusted(SIGNS[name])}</svg>`;

/** Round hero portrait. size: 'xs' 24 | 'sm' 32 | 'md' 44 | 'lg' 72 px. Decorative unless label is true. */
export function heroIcon(id, size = 'md', { label = false } = {}) {
    const h = hero(id);
    return html`<span class="hero-icon hero-icon-${size}" style="--hero:${/^#[0-9a-f]{3,8}$/i.test(h.color) ? h.color : '#777777'}">${h.icon
        ? html`<img src="${safeUrl(h.icon)}" alt="${label ? h.name : ''}" loading="lazy" decoding="async">`
        : html`<b aria-hidden="${!label}">${h.name.slice(0, 2)}</b>`}</span>`;
}

export function itemIcon(id, size = 'md') {
    const i = item(id);
    return html`<span class="item-icon item-icon-${size} slot-${i?.slot ?? 'none'}">${i?.icon ? html`<img src="${safeUrl(i.icon)}" alt="" loading="lazy" decoding="async">` : ''}</span>`;
}

export function avatar(url, name = '', size = 'md') {
    const src = safeUrl(url);
    const initial = [...String(name)].slice(0, 1).join('').toUpperCase() || '?';
    return html`<span class="avatar avatar-${size}">${src
        ? html`<img src="${src}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-initial="${initial}">`
        : html`<b aria-hidden="true">${initial}</b>`}</span>`;
}

/** Without a connection there is no picture: the initial takes its place. */
export function watchAvatars() {
    document.addEventListener('error', ({ target }) => {
        if (!target.dataset?.initial) return;
        const initial = document.createElement('b');
        initial.setAttribute('aria-hidden', 'true');
        initial.textContent = target.dataset.initial;
        target.replaceWith(initial);
    }, true);
}

/** Rank emblem with its name; renders "Unranked" when there is no badge. */
export function rankTag(badge, { compact = false } = {}) {
    const r = rank(badge);
    if (!r) return compact ? '' : html`<span class="rank rank-none">Unranked</span>`;
    return html`<span class="rank" title="${r.name}"><img src="${safeUrl(r.image)}" alt="${compact ? r.name : ''}" loading="lazy" decoding="async">${compact ? '' : html`<span>${r.name}</span>`}</span>`;
}

/**
 * Bar growing left (bad) or right (good) from a centre line. value and max are
 * ratios (0.012 = 1.2 points). Always pair it with the number, which edgeText gives.
 */
export function edgeBar(value, max = 0.02) {
    const share = Math.min(1, Math.abs(value) / max) * 50;
    return html`<span class="edge-bar" aria-hidden="true"><i class="${value >= 0 ? 'pos' : 'neg'}" style="width:${share.toFixed(1)}%"></i></span>`;
}

export function edgeText(value, digits = 1) {
    return html`<span class="edge ${value > 0.0005 ? 'pos' : value < -0.0005 ? 'neg' : ''}">${points(value, digits)}</span>`;
}

/** Win or loss of one match in a history. The game leaves some matches out of both, such as one a teammate abandoned. */
export function resultWord({ win, notScored }) {
    return notScored ? html`<strong class="muted">Not scored</strong>` : html`<strong class="${win ? 'pos' : 'neg'}">${win ? 'Win' : 'Loss'}</strong>`;
}

export function stat(label, value, note = '') {
    return html`<div class="stat"><dt>${label}</dt><dd>${value}</dd>${note ? html`<dd class="stat-note">${note}</dd>` : ''}</div>`;
}

/** The letter of a tier, or nothing when there was no fair comparison. */
export function tierMark(grade, size = '') {
    if (!grade?.tier) return '';
    return html`<span class="tier tier-${grade.tier.toLowerCase()}${size ? ` tier-${size}` : ''}"><span class="sr-only">Tier </span>${grade.tier}</span>`;
}

/** One core number with its tier. */
export function gradeTile(label, value, note, grade) {
    return html`<div class="grade"><dt>${label}</dt><dd class="grade-value">${value}</dd>${note ? html`<dd class="grade-note">${note}</dd>` : ''}${grade?.tier ? html`<dd class="grade-tier">${tierMark(grade)}</dd>` : ''}</div>`;
}

/** What the letters mean, one tap away. text: what is compared with what. */
export function tierRule(text) {
    return html`<details class="rule"><summary>What S to D mean</summary><div class="stack"><p>${text}</p><p>${OWN_RULE}</p></div></details>`;
}

/** Closed by default: a title, and what waits behind it. */
export function fold(name, title, content, { open = false } = {}) {
    return html`<details class="fold" data-fold="${name}" ${open ? html`open` : ''}><summary><h2>${title}</h2>${icon('chevron')}</summary>${content}</details>`;
}

export function skeleton(rows = 5, kind = 'row') {
    return html`<div class="skeletons" role="status" aria-label="Loading">${Array.from({ length: rows }, () => html`<div class="skeleton skeleton-${kind}"></div>`)}</div>`;
}

export function emptyBox(title, text = '', action = '') {
    return html`<div class="notice"><strong>${title}</strong>${text ? html`<p>${text}</p>` : ''}${action}</div>`;
}

/** Error notice. Give the retry button a handler with on(root, 'click', '[data-retry]', ...). */
export function errorBox(error, { retry = true, title = 'That did not load' } = {}) {
    return html`<div class="notice notice-error" role="alert">${icon('alert')}<strong>${title}</strong>
        <p>${error?.name === 'ApiError' ? error.message : 'Something went wrong on this page.'}</p>
        ${retry ? html`<button class="btn" type="button" data-retry>Try again</button>` : ''}</div>`;
}

/** Segmented control. options: [[value, label]]. Listen for clicks on [data-seg="name"]. */
export function segmented(name, options, selected, label) {
    return html`<div class="seg" role="group" aria-label="${label}">${options.map(([value, text]) => html`<button type="button" data-seg="${name}" data-value="${value}" aria-pressed="${String(String(value) === String(selected))}">${text}</button>`)}</div>`;
}

export function freshness(at, stale = false) {
    return html`<span class="fresh" data-at="${at}">${stale ? 'Refreshing' : `Updated ${timeAgo(at)}`}</span>`;
}

let toastTimer;
export function toast(message, { href, label } = {}) {
    const box = $('#toast');
    // An open sheet covers and disables everything outside it, so the message goes inside.
    const host = $('dialog[open]') ?? document.body;
    if (box.parentElement !== host) host.append(box);
    render(box, html`<span>${message}</span>${href ? html`<a href="${href}">${label ?? 'View'}</a>` : ''}`);
    box.classList.add('show');
    $('a', box)?.addEventListener('click', () => { clearTimeout(toastTimer); box.classList.remove('show'); });
    const inUse = () => box.contains(document.activeElement) || (matchMedia('(hover: hover)').matches && box.matches(':hover'));
    const wait = () => {
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { if (inUse()) wait(); else box.classList.remove('show'); }, href ? 10_000 : 5000);
    };
    wait();
}

/** A step in the history for a sheet, so that the Back button of a phone closes the sheet and stays on the screen. */
export function stepIntoSheet() {
    if (!history.state?.sheet) history.pushState({ ...history.state, sheet: true }, '');
}

/**
 * Opens a modal: a bottom sheet on phones, a centred dialog on larger screens.
 * Returns { body, close }. onClose runs however it is closed.
 * addressed: the address says that it is open. Then its opener takes the step, when there is one to take.
 */
export function openSheet(title, fragment, { onClose, wide = false, addressed = false } = {}) {
    if (!addressed) stepIntoSheet();
    const dialog = document.createElement('dialog');
    dialog.className = `sheet${wide ? ' sheet-wide' : ''}`;
    dialog.setAttribute('aria-label', title);
    render(dialog, html`<header><h2>${title}</h2><button class="icon-btn" type="button" data-close aria-label="Close">${icon('close')}</button></header><div class="sheet-body">${fragment}</div>`);
    const leave = () => dialog.open && dialog.close();
    // Only for a step back to the screen below. After a link in the sheet, onClose has to wait until the next screen has taken over.
    const stepped = () => { if (history.state?.entry && !history.state.sheet) leave(); };
    let closing = false;
    const close = () => {
        if (closing || !dialog.open) return;
        closing = true;
        if (!history.state?.sheet) { leave(); return; }
        // The step back closes it, so that onClose already finds the address of the screen below.
        history.back();
        setTimeout(leave, 400);
    };
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
    dialog.addEventListener('click', (event) => { if (event.target === dialog || event.target.closest('[data-close]')) close(); });
    dialog.addEventListener('close', () => {
        window.removeEventListener('popstate', stepped);
        window.removeEventListener('hashchange', leave);
        // The browser can close it by itself, for example at a second press of Escape.
        if (!closing && history.state?.sheet) history.back();
        const message = $('#toast', dialog);
        if (message) document.body.append(message);
        dialog.remove();
        onClose?.();
    });
    window.addEventListener('popstate', stepped);
    window.addEventListener('hashchange', leave);
    document.body.append(dialog);
    dialog.showModal();
    return { body: $('.sheet-body', dialog), close };
}

/**
 * Hero picker sheet. Resolves with a hero id, or null when dismissed.
 * exclude: hero ids shown as disabled.
 */
export function pickHero({ title = 'Choose a hero', exclude = [], allowNone = '' } = {}) {
    return new Promise((resolve) => {
        const taken = new Set(exclude);
        let chosen = null;
        const { body, close } = openSheet(title, html`
            <label class="field"><span class="sr-only">Filter heroes</span><input type="search" class="input" placeholder="Filter heroes" autocomplete="off" data-filter></label>
            <div class="hero-grid">
                ${allowNone ? html`<button type="button" class="hero-pick" data-hero="0" data-name=""><span class="hero-icon hero-icon-lg"><b>–</b></span><span>${allowNone}</span></button>` : ''}
                ${heroList().map((h) => html`<button type="button" class="hero-pick" data-hero="${h.id}" data-name="${h.name.toLowerCase()}" ${taken.has(h.id) ? trusted('disabled') : ''}>${heroIcon(h.id, 'lg')}<span>${h.name}</span></button>`)}
            </div>`, { onClose: () => resolve(chosen) });
        const filter = $('[data-filter]', body);
        if (matchMedia('(hover: hover)').matches) filter.focus();
        filter.addEventListener('input', () => {
            const text = filter.value.trim().toLowerCase();
            $$('.hero-pick', body).forEach((button) => { button.hidden = Boolean(text) && !button.dataset.name.includes(text); });
        });
        filter.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter') return;
            // Closing the sheet gives focus back to the button that opened it, and the same key press would press that again.
            event.preventDefault();
            $('.hero-pick:not([hidden]):not(:disabled)', body)?.click();
        });
        on(body, 'click', '[data-hero]', (event, target) => { chosen = Number(target.dataset.hero); close(); });
    });
}

/** Saves text as a file on the user's device. */
export function download(filename, text, type = 'application/json') {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** Shares a link with the system share sheet, or copies it. */
export async function shareLinkOrCopy(title, url) {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        try { await navigator.share({ title, url }); return; } catch (error) { if (error?.name === 'AbortError') return; }
    }
    toast(await copyText(url) ? 'Link copied' : 'Could not copy the link');
}

export { esc };

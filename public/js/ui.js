// Shared bits of markup and UI behaviour used by several views.

import { esc, img } from './util.js';
import { hero, rankInfo } from './assets.js';

/** Build a hash link: href('match-search', 123) -> "#match-search/123" */
export function href(route, arg = '') {
    return `#${route}${arg !== '' && arg != null ? `/${encodeURIComponent(arg)}` : ''}`;
}

/** Navigate to a route. Re-renders even when the hash is unchanged (e.g. searching the same player again). */
export function navigate(route, arg = '') {
    const target = href(route, arg);
    if (location.hash === target) {
        window.dispatchEvent(new Event('dlc:navigate'));
    } else {
        location.hash = target;
    }
}

export function loadingHTML(text = 'Loading…') {
    return `<div class="state state-loading" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span><span>${esc(text)}</span></div>`;
}

export function emptyHTML(title, body = '') {
    return `<div class="state state-empty"><p class="state-title">${esc(title)}</p>${body ? `<p class="state-body">${esc(body)}</p>` : ''}</div>`;
}

/** Render an error with a Retry button into `container`. */
export function showError(container, error, onRetry, title = 'Something went wrong') {
    const message = error?.message || String(error || 'Unknown error');
    container.innerHTML = `
        <div class="state state-error" role="alert">
            <p class="state-title">${esc(title)}</p>
            <p class="state-body">${esc(message)}</p>
            ${onRetry ? '<button type="button" class="btn btn-ghost" data-retry>Try again</button>' : ''}
        </div>`;
    if (onRetry) container.querySelector('[data-retry]').addEventListener('click', onRetry, { once: true });
}

/** Small skeleton rows shown while a list loads. */
export function skeletonRows(count = 6) {
    return `<div class="skeleton-list" aria-hidden="true">${'<div class="skeleton-row"></div>'.repeat(count)}</div>`;
}

export function heroIcon(heroId, { size = 40, cls = '' } = {}) {
    const h = hero(heroId);
    const style = h.color ? ` style="--hero:${esc(h.color)}"` : '';
    return `<span class="hero-icon ${esc(cls)}"${style}>${img(h.icon, { alt: h.name, size })}</span>`;
}

export function rankPill(badge, { withImage = false } = {}) {
    const r = rankInfo(badge);
    if (!r) return '<span class="rank-pill rank-none">Unranked</span>';
    const style = r.color ? ` style="--rank:${esc(r.color)}"` : '';
    const image = withImage && r.image ? img(r.image, { alt: '', size: 28, cls: 'rank-img' }) : '';
    return `<span class="rank-pill"${style} title="${esc(r.name)}">${image}${esc(r.name)}</span>`;
}

/** Segmented control. options: [{value,label}] */
export function segmented(name, options, current, label) {
    return `
        <div class="segmented" role="radiogroup" aria-label="${esc(label || name)}" data-seg="${esc(name)}">
            ${options
                .map(
                    (o) =>
                        `<button type="button" role="radio" data-value="${esc(o.value)}" aria-checked="${String(o.value) === String(current)}">${esc(o.label)}</button>`
                )
                .join('')}
        </div>`;
}

/** Wire every segmented control inside `root`; calls onChange(name, value). */
export function bindSegmented(root, onChange) {
    root.querySelectorAll('[data-seg]').forEach((group) => {
        group.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button || button.getAttribute('aria-checked') === 'true') return;
            group.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === button)));
            onChange(group.dataset.seg, button.dataset.value);
        });
    });
}

let toastTimer;
export function toast(message) {
    let el = document.getElementById('toast');
    if (!el) {
        el = document.createElement('div');
        el.id = 'toast';
        el.className = 'toast';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/** Copy text, falling back to a prompt where the Clipboard API is unavailable. */
export async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        toast('Link copied');
    } catch {
        window.prompt('Copy this link:', text);
    }
}

/** Share on phones that support it, otherwise copy. */
export async function shareLink(title, url) {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        try {
            await navigator.share({ title, url });
            return;
        } catch (error) {
            if (error?.name === 'AbortError') return;
        }
    }
    copyText(url);
}

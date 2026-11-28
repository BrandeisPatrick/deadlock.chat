// Small shared helpers. No DOM state lives here.

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escape any value for safe interpolation into HTML text or attributes. */
export function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

// ---------------------------------------------------------------- numbers

export function fmtInt(n) {
    return Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '–';
}

export function fmtCompact(n) {
    if (!Number.isFinite(n)) return '–';
    const abs = Math.abs(n);
    if (abs >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B`;
    if (abs >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
    if (abs >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
    return String(Math.round(n));
}

export function fmtPct(n, digits = 1) {
    return Number.isFinite(n) ? `${n.toFixed(digits)}%` : '–';
}

export function fmtDec(n, digits = 2) {
    return Number.isFinite(n) ? n.toFixed(digits) : '–';
}

/** (kills + assists) / deaths, treating zero deaths as one death. */
export function kda(kills, deaths, assists) {
    return (kills + assists) / Math.max(1, deaths);
}

export function fmtDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return '–';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
}

export function timeAgo(unixSeconds) {
    if (!unixSeconds) return '';
    const diff = Date.now() / 1000 - unixSeconds;
    if (diff < 60) return 'just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    if (diff < 86400 * 30) return `${Math.floor(diff / 86400)}d ago`;
    return new Date(unixSeconds * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Win-rate colour class used across the app. */
export function wrClass(pct) {
    if (!Number.isFinite(pct)) return '';
    if (pct >= 52) return 'good';
    if (pct >= 48) return 'mid';
    return 'bad';
}

// ---------------------------------------------------------------- steam ids

const STEAM64_BASE = 76561197960265728n;

export function accountIdToSteam64(accountId) {
    return (BigInt(accountId) + STEAM64_BASE).toString();
}

export function steam64ToAccountId(steam64) {
    return Number(BigInt(steam64) - STEAM64_BASE);
}

/**
 * Work out what the user typed into a player search box.
 * Returns one of:
 *   { kind: 'account', accountId }     – a SteamID64, SteamID3 / account id, or /profiles/ URL
 *   { kind: 'vanity', vanity }         – a steamcommunity.com/id/<name> URL
 *   { kind: 'name', query }            – anything else: search Steam names
 *   { kind: 'empty' }
 */
export function parsePlayerQuery(raw) {
    const input = String(raw ?? '').trim();
    if (!input) return { kind: 'empty' };

    const url = input.match(/steamcommunity\.com\/(id|profiles)\/([^/?#\s]+)/i);
    if (url) {
        const [, type, value] = url;
        if (type.toLowerCase() === 'profiles' && /^\d{17}$/.test(value)) {
            return { kind: 'account', accountId: steam64ToAccountId(value) };
        }
        return { kind: 'vanity', vanity: decodeURIComponent(value) };
    }

    // [U:1:12345] style SteamID3
    const steam3 = input.match(/^\[?U:1:(\d+)\]?$/i);
    if (steam3) return { kind: 'account', accountId: Number(steam3[1]) };

    if (/^7656119\d{10}$/.test(input)) {
        return { kind: 'account', accountId: steam64ToAccountId(input) };
    }
    // Bare account ids are 6-10 digits. Shorter numbers are more likely a Steam name like "1337",
    // and the name search matches account ids too, so nothing is lost.
    if (/^\d{6,10}$/.test(input) && Number(input) < 2 ** 32) {
        return { kind: 'account', accountId: Number(input) };
    }
    return { kind: 'name', query: input };
}

// ---------------------------------------------------------------- misc

export function debounce(fn, wait) {
    let timer;
    const debounced = (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), wait);
    };
    debounced.cancel = () => clearTimeout(timer);
    return debounced;
}

/** localStorage that never throws (private mode, quota, disabled storage). */
export const store = {
    get(key, fallback = null) {
        try {
            const raw = localStorage.getItem(key);
            return raw == null ? fallback : JSON.parse(raw);
        } catch {
            return fallback;
        }
    },
    set(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch {
            return false;
        }
    },
};

/** A tiny inline SVG used when a remote image fails or is missing. */
export const PLACEHOLDER_AVATAR =
    'data:image/svg+xml,' +
    encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#1a1a1a"/><circle cx="32" cy="24" r="11" fill="#555"/><path d="M12 58c2-12 10-18 20-18s18 6 20 18" fill="#555"/></svg>'
    );

/** <img> markup that hides itself (showing the parent's fallback) when loading fails. */
export function img(src, { alt = '', cls = '', size = null, eager = false } = {}) {
    if (!src) return `<span class="img-fallback ${esc(cls)}" aria-hidden="true"></span>`;
    const dims = size ? ` width="${size}" height="${size}"` : '';
    return `<img src="${esc(src)}" alt="${esc(alt)}" class="${esc(cls)}"${dims} loading="${eager ? 'eager' : 'lazy'}" decoding="async" onerror="this.onerror=null;this.classList.add('img-broken')">`;
}

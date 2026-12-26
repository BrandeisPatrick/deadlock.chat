/**
 * HTML templating and number formatting. Runs in the browser and in Node.
 *
 * Every view builds markup with html`...`, which escapes every interpolated
 * value. Steam names are attacker-controlled and AI keys live in web storage,
 * so nothing may reach innerHTML except through this function.
 */

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

export function esc(value) {
    return String(value ?? '').replace(/[&<>"'`]/g, (c) => ENTITIES[c]);
}

class SafeHtml {
    constructor(markup) { this.markup = markup; }
    toString() { return this.markup; }
}

function serialize(value) {
    if (value === null || value === undefined || value === false || value === true) return '';
    if (value instanceof SafeHtml) return value.markup;
    if (Array.isArray(value)) return value.map(serialize).join('');
    return esc(value);
}

/** Tagged template: interpolations are escaped; nested html`` and arrays are joined as-is. */
export function html(strings, ...values) {
    let out = strings[0];
    values.forEach((value, i) => { out += serialize(value) + strings[i + 1]; });
    return new SafeHtml(out);
}

/** Marks a string as trusted markup. Only for constants written in this codebase. */
export function trusted(markup) {
    return new SafeHtml(String(markup));
}

/** Returns the URL only when it is https (or same-origin); otherwise an empty string. */
export function safeUrl(url) {
    const value = String(url ?? '');
    return /^https:\/\//i.test(value) || /^\/(?!\/)/.test(value) || value.startsWith('#') ? value : '';
}

export function num(value) {
    if (!Number.isFinite(value)) return '–';
    return Math.round(value).toLocaleString('en-US');
}

export function compact(value) {
    if (!Number.isFinite(value)) return '–';
    const abs = Math.abs(value);
    if (abs >= 1e6) return `${(value / 1e6).toFixed(abs >= 1e7 ? 0 : 1)}M`;
    if (abs >= 1e4) return `${(value / 1e3).toFixed(0)}k`;
    if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}k`;
    return String(Math.round(value));
}

export function pct(ratio, digits = 1) {
    return Number.isFinite(ratio) ? `${(ratio * 100).toFixed(digits)}%` : '–';
}

/** Signed percentage points, e.g. 0.012 -> "+1.2". Uses a real minus sign. */
export function points(delta, digits = 1) {
    if (!Number.isFinite(delta)) return '–';
    const rounded = (delta * 100).toFixed(digits);
    if (Number(rounded) === 0) return (0).toFixed(digits);
    return delta > 0 ? `+${rounded}` : `−${rounded.replace('-', '')}`;
}

export function signed(value, formatter = num) {
    if (!Number.isFinite(value)) return '–';
    if (Math.round(value) === 0) return '0';
    return value > 0 ? `+${formatter(value)}` : `−${formatter(Math.abs(value))}`;
}

export function fixed(value, digits = 1) {
    return Number.isFinite(value) ? value.toFixed(digits) : '–';
}

export function clock(seconds) {
    if (!Number.isFinite(seconds)) return '–';
    const s = Math.max(0, Math.round(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function timeAgo(ms, now = Date.now()) {
    if (!Number.isFinite(ms)) return 'never';
    const s = Math.max(0, Math.round((now - ms) / 1000));
    if (s < 45) return 'just now';
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
    if (s < 86400) return `${Math.round(s / 3600)}h ago`;
    if (s < 86400 * 45) return `${Math.round(s / 86400)}d ago`;
    return new Date(ms).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

export function plural(count, one, many = `${one}s`) {
    return `${num(count)} ${count === 1 ? one : many}`;
}

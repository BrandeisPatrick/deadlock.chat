/**
 * Turns provider failures into plain sentences.
 *
 * Provider messages are read here to tell failures apart and are never shown or kept:
 * some of them repeat part of the key.
 */

const WAITS = [[3600, 'hour'], [60, 'minute'], [1, 'second']];

function waitText(seconds) {
    if (!seconds) return 'in a minute';
    const [size, unit] = WAITS.find(([length]) => seconds >= length) ?? WAITS.at(-1);
    const count = Math.max(1, Math.ceil(seconds / size));
    return `in ${count} ${unit}${count === 1 ? '' : 's'}`;
}

const MESSAGES = {
    // Google says that a new key can take up to a minute to work.
    key: (p) => `${p} did not accept this key. Check that you copied all of it, or create a new one.${p === 'Google Gemini' ? ' If you created it just now, wait a minute and try again.' : ''}`,
    expired: (p) => `This ${p} key has expired or was blocked. Create a new one.`,
    credit: (p) => `This ${p} account has no credit or quota left. Add credit there, or use another provider.`,
    limited: (p, wait) => `${p} is limiting requests on this key. Try again ${waitText(wait)}.`,
    model: () => 'This key cannot use the chosen model. Pick another one in settings.',
    denied: (p) => `${p} does not allow this key to do that. Check the permissions of the key and whether ${p} works in your country.`,
    bad: (p) => `${p} did not accept the request for this model. Pick another model in settings.`,
    busy: (p) => `${p} is overloaded or having trouble. Try again in a moment.`,
    refused: () => 'The model declined to answer. Try again, or pick another model in settings.',
    cut: () => 'The answer reached the length limit and was cut off. Try again, or pick another model in settings.',
    interrupted: (p) => `The connection to ${p} ended before the answer was complete. Try again.`,
    empty: () => 'The model sent an empty answer. Try again, or pick another model in settings.',
    network: (p) => `Could not reach ${p}. Check your connection, and any ad blocker or firewall that could be blocking it.`,
    unclear: (p) => `${p} refused the request, and the browser is not told why. The usual reasons are no credit on the account or a model that this key cannot use.`,
    offline: () => 'You are offline. Try again when you are connected.'
};

export class AiError extends Error {
    /** kind: a key of MESSAGES. provider: display name. wait: seconds until a retry can work. */
    constructor(kind, provider = 'The AI provider', wait = 0) {
        super(MESSAGES[kind](provider, wait));
        this.name = 'AiError';
        this.kind = kind;
    }
}

/** Failures that settings can fix. */
export const FIX_IN_SETTINGS = new Set(['key', 'expired', 'credit', 'model', 'denied', 'bad', 'refused', 'cut', 'empty', 'unclear']);

// Errors inside a stream carry a type or code instead of an HTTP status.
const STATUS_OF_TYPE = {
    authentication_error: 401, billing_error: 402, insufficient_quota: 429, permission_error: 403, not_found_error: 404,
    rate_limit_error: 429, rate_limit_exceeded: 429, invalid_request_error: 400
};

/** "Please try again in 1m30.5s" -> 91 */
function waitSeconds(headers, error) {
    const header = Number(headers?.get('retry-after'));
    if (header > 0) return header;
    const details = Array.isArray(error.details) ? error.details : [];
    const text = `${details.map((d) => (d?.retryDelay ? `in ${d.retryDelay}` : '')).join(' ')} ${error.message ?? ''}`;
    const [, hours = 0, minutes = 0, amount = 0, unit] = text.match(/\bin (?=[\d.]+(?:h|ms?|s))(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)(ms|s))?/) ?? [];
    return Math.ceil(Number(hours) * 3600 + Number(minutes) * 60 + Number(amount) / (unit === 'ms' ? 1000 : 1));
}

/** Google wraps some error bodies in an array. */
export const errorIn = (body) => (Array.isArray(body) ? body[0] : body)?.error ?? null;

/**
 * @param {string} provider display name
 * @param {number} status   HTTP status, or 0 for an error event inside a stream
 * @param {object} error    the provider's error object
 */
export function toAiError(provider, status, error, headers) {
    const { type, message } = error ?? {};
    const text = String(message ?? '');
    const code = [error?.code, type].find((value) => Object.hasOwn(STATUS_OF_TYPE, value));
    const known = status || Number(error?.code) || STATUS_OF_TYPE[code] || 500;
    const fail = (kind, wait) => new AiError(kind, provider, wait);

    if (known === 402 || code === 'insufficient_quota' || (known === 400 && /credit balance/i.test(text))) return fail('credit');
    if (known === 429) {
        const wait = waitSeconds(headers, error ?? {});
        return !wait && /quota|billing|spend/i.test(text) ? fail('credit') : fail('limited', wait);
    }
    // Google answers 400 or 403 for a wrong key.
    if (known === 401 || ((known === 400 || known === 403) && /\b(valid|invalid|expired|leaked)\b.{0,40}api key|api key.{0,40}\b(valid|invalid|expired|leaked)\b/i.test(text))) return fail(/\b(expired|leaked)\b/i.test(text) ? 'expired' : 'key');
    // Google's answer in countries it does not serve. Another model would not help.
    if (known === 400 && /location is not supported/i.test(text)) return fail('denied');
    if (known === 404 || (known === 400 && /model\b.{0,60}\b(not|invalid|unsupported)\b|\bnot a valid model\b/i.test(text))) return fail('model');
    if (known === 403) return fail(/moderation|flagged/i.test(text) ? 'refused' : 'denied');
    return fail(known >= 400 && known < 500 && known !== 408 && known !== 409 ? 'bad' : 'busy');
}

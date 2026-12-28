/** Steam identity helpers. The Deadlock API uses 32-bit account ids; Steam URLs use 64-bit ids. */

const OFFSET = 76561197960265728n;

export function toAccountId(steamId64) {
    return Number(BigInt(steamId64) - OFFSET);
}

export function toSteamId64(accountId) {
    return (BigInt(accountId) + OFFSET).toString();
}

export function profileUrl(accountId) {
    return `https://steamcommunity.com/profiles/${toSteamId64(accountId)}`;
}

const isAccountId = (n) => Number.isSafeInteger(n) && n > 0 && n <= 0xffffffff;

/**
 * Works out what the user typed into the search box.
 * Returns one of:
 *   { type: 'account', accountId }   SteamID64, SteamID3, or a /profiles/ URL
 *   { type: 'vanity', vanity }       a /id/ URL, which the server has to resolve
 *   { type: 'number', number }       ambiguous: a match id, an account id, or a numeric name
 *   { type: 'name', name }           a Steam display name
 *   { type: 'empty' }
 */
export function parseQuery(input) {
    const text = String(input ?? '').trim();
    if (!text) return { type: 'empty' };

    const url = text.match(/steamcommunity\.com\/(id|profiles)\/([^/?#\s]+)/i);
    const id64 = (value) => {
        const accountId = toAccountId(value);
        return isAccountId(accountId) ? { type: 'account', accountId } : { type: 'name', name: text };
    };
    if (url) {
        if (url[1].toLowerCase() === 'id') return { type: 'vanity', vanity: decodeSafe(url[2]) };
        if (/^\d{17}$/.test(url[2])) return id64(url[2]);
    }
    if (/^7656\d{13}$/.test(text)) return id64(text);

    const steam3 = text.match(/^\[?U:1:(\d{1,10})\]?$/i);
    if (steam3 && isAccountId(Number(steam3[1]))) return { type: 'account', accountId: Number(steam3[1]) };

    if (/^\d{5,12}$/.test(text)) return { type: 'number', number: Number(text) };
    return { type: 'name', name: text };
}

/**
 * Reads what the previous version of the site saved: whatever was typed into its search box. There, 8 to 10
 * digits meant an account id, and any other word a custom URL.
 * Returns { accountId }, { vanity }, or {} when it was neither.
 */
export function parseOldQuery(input) {
    const parsed = parseQuery(input);
    if (parsed.type === 'account') return { accountId: parsed.accountId };
    if (parsed.type === 'vanity') return { vanity: parsed.vanity };
    const text = String(input ?? '').trim();
    if (/^\d{8,10}$/.test(text)) return isAccountId(Number(text)) ? { accountId: Number(text) } : {};
    return /^[A-Za-z0-9_-]{2,64}$/.test(text) ? { vanity: text } : {};
}

function decodeSafe(value) {
    try { return decodeURIComponent(value); } catch { return value; }
}

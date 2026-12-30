/** The static site can request one server-built review. There is no credential or prompt in this module. */
export function coachOrigin() {
    const origin = document.querySelector('meta[name="coach-origin"]')?.content ?? '';
    // Only a build-time Workers origin is supported. No query, fragment, path or userinfo.
    return /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(origin) ? origin : '';
}

let ready;
/** Reviews written ahead of time that this build carries: { match, account, at, review }. */
function readyRows() {
    if (!document.querySelector('meta[name="ready-reviews"]')?.content) return Promise.resolve([]);
    ready ??= fetch('./data/reviews.json').then((response) => { if (!response.ok) throw new Error(); return response.json(); })
        .then((rows) => rows.filter((row) => isId(row?.match) && isId(row.account) && Number.isFinite(row.at) && isReview(row.review)))
        .catch(() => { ready = undefined; return []; });
    return ready;
}

/** The ready reviews of one match, by account id. */
export async function readyReviews(matchId) {
    return new Map((await readyRows()).filter((row) => row.match === matchId).map((row) => [row.account, { at: row.at, data: { review: row.review } }]));
}

/** The matches of one player that have a ready review. */
export async function readyMatches(accountId) {
    return new Set((await readyRows()).filter((row) => row.account === accountId).map((row) => row.match));
}

/** The newest ready review of each player, by account id. */
export async function newestReady() {
    return new Map((await readyRows()).toSorted((a, b) => a.match - b.match).map((row) => [row.account, row]));
}

const failures = {
    daily: 'That was your last review for today. The coach is back tomorrow.',
    today: 'The coach has seen a lot of matches today and needs some sleep. Try again tomorrow.',
    spent: 'The coach is taking a break. All reviews the site could pay for are used up. Your letters and stats are still here.',
    duplicate: 'You already asked for this review today. Try again tomorrow.',
    busy: 'The coach needs a minute between reviews.',
    not_found: 'The coach could not find this match or player.',
    too_large: 'This match is too large for a review.',
    unavailable: 'Coaching is temporarily unavailable. You can still explore the match below.'
};

const isText = (value, longest) => typeof value === 'string' && value.length > 0 && value.length <= longest;
const isId = (value) => Number.isSafeInteger(value) && value > 0;

/** Only the known shape reaches the page. */
export function isReview(r) {
    return isText(r?.verdict, 300) && typeof r.won === 'boolean' && isId(r.durationS) && (r.kda === null || isText(r.kda, 20)) &&
        Array.isArray(r.notes) && r.notes.length <= 13 && r.notes.every((n) => isText(n, 200)) &&
        Array.isArray(r.grades) && r.grades.length <= 4 && r.grades.every((g) => isText(g?.label, 40) && /^[SABCD]$/.test(g.tier) && isText(g.value, 20) && isText(g.usual, 20) && g.share >= 0 && g.share <= 100) &&
        Array.isArray(r.moments) && r.moments.length > 0 && r.moments.length <= 6 && r.moments.every((m) => ['good', 'missed', 'cost'].includes(m?.kind) && Number.isFinite(m.at) &&
            isText(m.title, 60) && isText(m.big, 40) && isText(m.detail, 300) && isText(m.line, 300) && Array.isArray(m.heroes) && m.heroes.every(isId) && (m.item === null || isId(m.item))) &&
        isText(r.tip?.line, 300) && isText(r.tip.goal, 200) && (r.tip.ability === null || isId(r.tip.ability));
}

/** Send only the match number and selected slot to the site. No retries, redirects or shared caches. */
export async function siteReview({ matchId, slot, signal }) {
    const origin = coachOrigin();
    if (!origin || !Number.isSafeInteger(matchId) || matchId <= 0 ||
        !Number.isInteger(slot) || slot < 1 || slot > 12) throw new Error(failures.unavailable);
    let response;
    try {
        response = await fetch(origin + '/review', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ matchId, slot }), signal,
            credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error'
        });
    } catch {
        throw new Error('The coach could not connect. Your match stats are still here.');
    }
    const body = await response.json().catch(() => null);
    if (!response.ok || !isReview(body?.review)) {
        const reason = body?.error;
        throw new Error(typeof reason === 'string' && Object.hasOwn(failures, reason) ? failures[reason] : failures.unavailable);
    }
    return body.review;
}

/** The static site can request one server-built review. There is no credential or prompt in this module. */
export function coachOrigin() {
    const origin = document.querySelector('meta[name="coach-origin"]')?.content ?? '';
    // Only a build-time Workers origin is supported. No query, fragment, path or userinfo.
    return /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(origin) ? origin : '';
}

const failures = {
    daily: 'This network has reached its daily review limit. Try again tomorrow.',
    monthly: 'The site has reached its monthly review limit. Reviews will reopen next month.',
    duplicate: 'This network already requested this review. Repeats are blocked for the rest of the UTC month and at least 24 hours to avoid a second charge.',
    busy: 'Please wait a minute between reviews.',
    not_found: 'The coach could not find this match or player.',
    too_large: 'This match is too large for a review.',
    unavailable: 'Coaching is temporarily unavailable. You can still explore the match below.'
};

/** Send only the match number and selected slot to the site. No retries, redirects or shared caches. */
export async function siteReview({ matchId, slot, signal }) {
    const origin = coachOrigin();
    if (!origin || !Number.isSafeInteger(matchId) || matchId <= 0 ||
        (slot !== null && (!Number.isInteger(slot) || slot < 1 || slot > 12))) throw new Error(failures.unavailable);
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
    if (!response.ok || typeof body?.text !== 'string' || !body.text.trim() || body.text.length > 16000) {
        const reason = body?.error;
        if (reason === 'duplicate') {
            const wait = Number(response.headers.get('Retry-After'));
            if (Number.isInteger(wait) && wait > 0 && wait <= 31 * 86400) {
                const date = new Date(Date.now() + wait * 1000);
                const until = date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
                throw new Error(`This network already requested this review. To avoid a second charge, repeats are blocked until ${until}, even if the reply was lost.`);
            }
        }
        throw new Error(typeof reason === 'string' && Object.hasOwn(failures, reason) ? failures[reason] : failures.unavailable);
    }
    return body.text;
}

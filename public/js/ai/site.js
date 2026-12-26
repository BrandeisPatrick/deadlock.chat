/** Reviews written with the key this site provides, when there is one (api/analyze.mjs). */
import { AiError } from './errors.js';

const NAME = 'Deadlock Stats';
let status;

/** { available, model }. Never rejects: without an answer the site simply offers no key. */
export function siteStatus() {
    status ??= (async () => {
        try {
            const response = await fetch('/api/analyze?status=1');
            if (response.ok) return await response.json();
        } catch { /* offline, or a host without functions */ }
        status = undefined;
        return { available: false, model: null };
    })();
    return status;
}

/** Returns { text, model }. The answer arrives in one piece, after up to a minute. */
export async function siteReview({ matchId, accountId, signal }) {
    const query = new URLSearchParams({ match_id: matchId, ...(accountId ? { account_id: accountId } : {}) });
    let response;
    try {
        response = await fetch(`/api/analyze?${query}`, { signal });
        const body = await response.json();
        if (response.ok) return body;
        const error = new AiError('busy', NAME);
        if (typeof body.error === 'string') error.message = body.error;
        throw error;
    } catch (error) {
        if (signal?.aborted || error instanceof AiError) throw error;
        if (response) throw new AiError('busy', NAME);
        throw new AiError(navigator.onLine === false ? 'offline' : 'network', NAME);
    }
}

/** One site-funded coaching review per target. Finished reviews remain readable offline. */
import { $, html, icon, loadStyles, render } from '../core/ui.js';
import { store } from '../core/store.js';
import { timeAgo } from '../lib/format.js';
import { mountCards } from './cards.js';
import { coachOrigin, readyReviews, siteReview } from './site.js';

const TITLE = 'Go through my match';

export async function mountAiPanel(container, { matchId, accountId, players, expanded, signal }) {
    const player = players.find((p) => accountId && p.accountId === accountId);
    const slot = player?.slot ?? null;
    const key = `ai:coach:v2:${matchId}:${slot}`;
    const [, stored, ready] = await Promise.all([loadStyles('ai'), player && store.get(key), readyReviews(matchId)]);
    if (signal.aborted) return;
    const live = Boolean(coachOrigin()) && window.self === window.top;
    const saved = stored?.data?.review ? stored : ready.get(player?.accountId);
    const availability = saved ? 'Saved review' : live ? 'Free' : ready.size ? 'Choose a hero' : 'Not enabled';
    render(container, html`<details class="ai" ${expanded ? html`open` : ''}>
        <summary>${icon('spark', 18)}<strong>AI review</strong><span data-state>${availability}</span>${icon('chevron', 16)}</summary>
        <div class="ai-main">
            ${live || saved || ready.size ? html`<label class="field">Which player are you?
                <select class="select" data-review-focus>
                    <option value="">Choose a hero</option>
                    ${players.map((p) => html`<option value="${p.accountId}" ${p.accountId === accountId ? html`selected` : ''}>${p.hero} · Team ${p.team + 1}</option>`)}
                </select>
            </label>` : ''}
            <div data-content></div>
        </div>
    </details>`);
    const main = $('[data-content]', container);
    const status = $('[data-state]', container);
    const picker = $('[data-review-focus]', container);

    function display(record) {
        status.textContent = 'Saved review';
        render(main, html`<div class="ai-review stack"><div data-cards></div>
            <p class="muted small">Moments and numbers come from the match data. Claude wrote the coach’s lines ${timeAgo(record.at)}. It can be wrong.</p>
        </div>`);
        mountCards($('[data-cards]', main), record.data.review, { heroId: player.heroId, signal });
    }

    if (saved) return display(saved);
    if (!live) {
        render(main, html`<p class="muted">${ready.size ? `Ready for ${players.filter((p) => ready.has(p.accountId)).map((p) => p.hero).join(' and ')} in this match.` : 'The coach is not in yet. Your letters and stats are below.'}</p>`);
        return;
    }
    if (!player) return;
    render(main, html`<div class="stack">
        <p>A few key moments, one thing to try. Three free reviews a day.</p>
        <div><button type="button" class="btn btn-primary" data-run>${TITLE}</button></div>
        <p role="status" data-notice></p>
        <p class="muted small">Sends match stats to Anthropic, without names or account IDs.</p>
    </div>`);
    const button = $('[data-run]', main);
    const notice = $('[data-notice]', main);
    button.addEventListener('click', async () => {
        if (button.disabled || signal.aborted) return;
        button.disabled = true;
        picker.disabled = true;
        container.setAttribute('data-generating', '');
        button.textContent = 'Reviewing…';
        status.textContent = 'Reviewing…';
        notice.textContent = 'The coach is watching your match. This takes about ten seconds.';
        const controller = new AbortController();
        const stop = () => controller.abort();
        signal.addEventListener('abort', stop, { once: true });
        const timer = setTimeout(stop, 75000);
        try {
            const review = await siteReview({ matchId, slot, signal: controller.signal });
            const record = await store.set(key, { review });
            if (!signal.aborted) display(record);
        } catch (error) {
            if (signal.aborted) return;
            status.textContent = 'Unavailable';
            button.textContent = TITLE;
            button.disabled = false;
            notice.textContent = controller.signal.aborted ? 'The review timed out. Please try again later.' : error.message;
        } finally {
            clearTimeout(timer);
            signal.removeEventListener('abort', stop);
            container.removeAttribute('data-generating');
            picker.disabled = false;
        }
    }, { signal });
}

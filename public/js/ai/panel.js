/** One site-funded coaching review per target. Finished reviews remain readable offline. */
import { $, html, icon, loadStyles, on, render } from '../core/ui.js';
import { timeAgo } from '../lib/format.js';
import { summaryView } from './cards.js';
import { openMoments } from './moments.js';
import { coachOrigin, keptReview, newReview, readyReviews } from './site.js';

const TITLE = 'Go through my match';

export async function mountAiPanel(container, { matchId, accountId, players, expanded, signal }) {
    const player = players.find((p) => accountId && p.accountId === accountId);
    const [, saved, ready] = await Promise.all([loadStyles('ai'), player && keptReview(matchId, player), readyReviews(matchId)]);
    if (signal.aborted) return;
    const live = Boolean(coachOrigin()) && window.self === window.top;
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
        const { review } = record.data;
        status.textContent = 'Saved review';
        render(main, html`<div class="ai-review stack">${summaryView(review)}
            <p class="muted small">Moments and numbers come from the match data. Claude wrote the coach’s lines ${timeAgo(record.at)}. It can be wrong.</p>
        </div>`);
        on(main, 'click', '[data-moments]', () => openMoments({ ...review, matchId, accountId, heroId: player.heroId }), { signal });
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
            const record = await newReview(matchId, player, controller.signal);
            if (!signal.aborted) display(record);
        } catch (error) {
            if (signal.aborted) return;
            status.textContent = 'Unavailable';
            button.textContent = TITLE;
            button.disabled = false;
            notice.textContent = error.message;
        } finally {
            clearTimeout(timer);
            signal.removeEventListener('abort', stop);
            container.removeAttribute('data-generating');
            picker.disabled = false;
        }
    }, { signal });
}

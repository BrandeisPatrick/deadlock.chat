/** One site-funded coaching review per target. Finished reviews remain readable offline. */
import { $, html, icon, loadStyles, render } from '../core/ui.js';
import { store } from '../core/store.js';
import { timeAgo } from '../lib/format.js';
import { markdown } from './markdown.js';
import { coachOrigin, siteReview } from './site.js';

/** The verdict first; the rest of the review opens below it. */
function reviewText(text) {
    const next = text.search(/\n#{1,3}\s/);
    const [lead, rest] = next > 0 ? [text.slice(0, next), text.slice(next)] : [text, ''];
    return html`<div class="ai-text">${markdown(lead)}</div>
        ${rest ? html`<details class="ai-more"><summary>Read the full review${icon('chevron', 16)}</summary><div class="ai-text">${markdown(rest)}</div></details>` : ''}`;
}

export async function mountAiPanel(container, { matchId, accountId, players, expanded, signal }) {
    const player = players.find((p) => accountId && p.accountId === accountId);
    const slot = player?.slot ?? null;
    const key = `ai:coach:v1:${matchId}:${slot ?? 'team'}`;
    const [, saved] = await Promise.all([loadStyles('ai'), store.get(key)]);
    if (signal.aborted) return;
    const live = Boolean(coachOrigin()) && window.self === window.top;
    const title = player ? `Coach ${player.hero}` : 'Review both teams';
    const availability = saved ? 'Saved review' : live ? 'Site funded' : 'Not enabled';
    render(container, html`<details class="ai" ${expanded ? html`open` : ''}>
        <summary>${icon('spark', 18)}<strong>AI review</strong><span data-state>${availability}</span>${icon('chevron', 16)}</summary>
        <div class="ai-main">
            ${live || saved ? html`<label class="field">Choose your hero for personal coaching
                <select class="select" data-review-focus>
                    <option value="">Both teams · match review</option>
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
        render(main, html`<div class="ai-review stack">
            <p class="muted small">Claude · ${player?.hero ?? 'Both teams'} · ${timeAgo(record.at)}</p>
            ${reviewText(record.data.text)}
            <p class="muted small">AI can make mistakes. Check it against the match below.</p>
        </div>`);
    }

    if (saved?.data?.text) return display(saved);
    if (!live) {
        render(main, html`<p class="muted">Site-funded coaching is offline. You can still check builds, damage and recorded deaths below.</p>`);
        return;
    }
    render(main, html`<div class="stack">
        <p class="muted small">The site covers up to two attempts per network per day, while the monthly budget lasts. One attempt per match and selection per UTC month, at least 24 hours apart. Failed attempts can count.</p>
        <p class="muted small">The coach sends match stats and movement estimates to Anthropic without player names or account IDs.</p>
        <div><button type="button" class="btn btn-primary" data-run>${title}</button></div>
        <p class="small" role="status" data-notice></p>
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
        notice.textContent = 'You can explore the match while Claude reviews it.';
        const controller = new AbortController();
        const stop = () => controller.abort();
        signal.addEventListener('abort', stop, { once: true });
        const timer = setTimeout(stop, 60000);
        try {
            const text = await siteReview({ matchId, slot, signal: controller.signal });
            const record = await store.set(key, { text });
            if (!signal.aborted) display(record);
        } catch (error) {
            if (signal.aborted) return;
            status.textContent = 'Unavailable';
            button.textContent = title;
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

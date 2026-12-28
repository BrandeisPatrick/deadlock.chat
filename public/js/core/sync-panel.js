/** The sync pill in the top bar and the panel it opens. */
import { html, icon, on, openSheet, render, shareLinkOrCopy, stat, toast, $ } from './ui.js';
import { onStatus, status } from './sync.js';
import { savedPlayers, shareLink, syncAll } from './players.js';
import { store } from './store.js';
import { plural, timeAgo } from '../lib/format.js';

const LABELS = { syncing: 'Syncing', offline: 'Offline', limited: 'Sync paused', error: 'Sync failed' };
const NOTES = {
    offline: 'You are offline. Saved players sync again when you are back.',
    limited: 'The Deadlock API is limiting requests right now. Saved players sync again by themselves.',
    error: 'The last request to the Deadlock API failed. Saved players sync again by themselves.'
};

function describe({ state, lastSync }) {
    if (LABELS[state]) return LABELS[state];
    if (!lastSync) return 'Not synced yet';
    const ago = timeAgo(lastSync);
    return `Synced ${ago === 'just now' ? 'now' : ago}`;
}

function resultText({ synced, failed, error }) {
    if (!failed) return `${plural(synced, 'player')} synced`;
    const why = error?.name === 'ApiError' ? ` ${error.message}` : '';
    return synced ? `${synced} of ${plural(synced + failed, 'player')} synced.${why}` : `Nothing was synced.${why}`;
}

export function mountSyncPill(button) {
    const narrow = matchMedia('(max-width: 359.98px)');
    const shortLabels = { synced: 'Synced', limited: 'Paused', error: 'Failed' };
    const update = () => {
        const current = status();
        button.dataset.state = current.state === 'synced' && !current.lastSync ? 'idle' : current.state;
        const label = LABELS[current.state] || current.lastSync ? describe(current) : 'Sync';
        button.setAttribute('aria-label', label);
        $('span', button).textContent = (narrow.matches && shortLabels[button.dataset.state]) || label;
    };
    narrow.addEventListener('change', update);
    // Short requests should not make the pill flicker.
    let timer;
    onStatus((next) => { clearTimeout(timer); timer = setTimeout(update, next.state === 'syncing' ? 250 : 0); });
    setInterval(update, 30_000);
    button.addEventListener('click', openPanel);
}

function openPanel() {
    const { body } = openSheet('Sync', html`<div data-panel></div>`);
    const panel = $('[data-panel]', body);
    panel.className = 'stack';
    // The buttons are drawn again on every status change. The focus goes back to the one that had it, as soon as it can be used.
    let focused = null;
    const draw = () => {
        const current = status();
        const players = savedPlayers().length;
        if (panel.contains(document.activeElement)) focused = document.activeElement.dataset.key;
        render(panel, html`
            <dl class="stats">${stat('Status', html`<span class="stat-words">${describe(current)}</span>`)}${stat('Saved players', players)}</dl>
            ${NOTES[current.state] ? html`<p>${NOTES[current.state]}</p>` : ''}
            <p class="muted small">Saved players refresh every five minutes while the app is open, and when you come back to it. What you opened in the last month stays available offline.</p>
            <button class="btn btn-primary btn-block" type="button" data-key="sync" data-sync ${current.state === 'syncing' || !players ? html`disabled` : ''}>${icon('sync')}Sync now</button>
            <button class="btn btn-block" type="button" data-key="share" data-share ${players ? '' : html`disabled`}>${icon('share')}Send saved players to another device</button>
            <button class="btn btn-quiet btn-block" type="button" data-key="clear" data-clear>${icon('trash')}Clear downloaded data</button>`);
        const button = focused && document.activeElement === document.body ? $(`[data-key="${focused}"]`, panel) : null;
        if (button && !button.disabled) { button.focus({ preventScroll: true }); focused = null; }
    };
    const stop = onStatus(draw);
    body.closest('dialog').addEventListener('close', stop);
    on(panel, 'click', '[data-sync]', async () => {
        toast(navigator.onLine ? resultText(await syncAll({ force: true })) : 'You are offline');
    });
    on(panel, 'click', '[data-share]', () => shareLinkOrCopy('My Deadlock players', shareLink()));
    on(panel, 'click', '[data-clear]', async () => { await store.clear(); toast('Downloaded data cleared. Saved players and AI reviews are kept.'); draw(); });
}

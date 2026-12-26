/** The sync pill in the top bar and the panel it opens. */
import { html, icon, on, openSheet, render, shareLinkOrCopy, stat, toast, $ } from './ui.js';
import { onStatus, status } from './sync.js';
import { savedPlayers, shareLink, syncAll } from './players.js';
import { store } from './store.js';
import { plural, timeAgo } from '../lib/format.js';

const LABELS = { syncing: 'Syncing', offline: 'Offline', error: 'Sync failed' };

function describe({ state, lastSync }) {
    return LABELS[state] ?? (lastSync ? `Synced ${timeAgo(lastSync)}` : 'Up to date');
}

export function mountSyncPill(button) {
    const update = () => {
        const current = status();
        button.dataset.state = current.state;
        $('span', button).textContent = describe(current);
    };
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
    const draw = () => {
        const current = status();
        const players = savedPlayers().length;
        render(panel, html`
            <dl class="stats">${stat('Status', describe(current))}${stat('Saved players', players)}</dl>
            <p class="muted small">Saved players refresh every five minutes while the app is open, and when you come back to it. Everything you have opened stays available offline.</p>
            <button class="btn btn-primary btn-block" type="button" data-sync ${current.state === 'syncing' || !players ? html`disabled` : ''}>${icon('sync')}Sync now</button>
            <button class="btn btn-block" type="button" data-share ${players ? '' : html`disabled`}>${icon('share')}Send saved players to another device</button>
            <button class="btn btn-quiet btn-block" type="button" data-clear>${icon('trash')}Clear downloaded data</button>`);
    };
    const stop = onStatus(draw);
    body.closest('dialog').addEventListener('close', stop);
    on(panel, 'click', '[data-sync]', async () => {
        await syncAll({ force: true });
        toast(status().state === 'error' ? 'Some players could not be synced' : `${plural(savedPlayers().length, 'player')} synced`);
    });
    on(panel, 'click', '[data-share]', () => shareLinkOrCopy('My Deadlock players', shareLink()));
    on(panel, 'click', '[data-clear]', async () => { await store.clear(); toast('Downloaded data cleared. Saved players and AI reviews are kept.'); draw(); });
}

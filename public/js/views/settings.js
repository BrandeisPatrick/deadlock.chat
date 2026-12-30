/** Settings contain no API credentials. Clearing downloads preserves the user's saved players. */
import { html, loadStyles, on, render, toast } from '../core/ui.js';
import { savedPlayers } from '../core/players.js';
import { store } from '../core/store.js';
import { plural } from '../lib/format.js';
import { coachOrigin } from '../ai/site.js';

export const title = 'Settings';

export async function mount(root, { signal }) {
    await loadStyles('settings');
    if (signal.aborted) return;
    const count = savedPlayers().filter((p) => !p.sample).length;
    render(root, html`<div class="page-head"><h1>Settings</h1></div>
        <section class="section settings" aria-labelledby="data-heading">
            <h2 id="data-heading">On this device</h2>
            <div class="settings-body">
                <p>${count ? `${plural(count, 'player')} saved.` : 'No players saved yet.'} This browser keeps your saved players, match downloads and completed reviews.</p>
                <div class="row row-wrap"><button class="btn" type="button" data-clear>Clear downloaded data</button><button class="btn" type="button" data-clear-reviews>Delete AI reviews</button></div>
                <p class="small muted">Both actions keep your saved players. Clearing downloads also keeps your reviews.</p>
            </div>
        </section>
        <section class="section settings" aria-labelledby="coach-heading">
            <h2 id="coach-heading">Coach</h2>
            <div class="settings-body">
                <p>${coachOrigin() ? 'The site pays for up to three match reviews and ten questions a day for each visitor, within a fixed budget.' : 'The coach is not in yet.'} No personal key is needed.</p>
                <p class="small muted">When you request a review, our service looks up the match and sends key moments, stats and items to Claude. It leaves out player names and account IDs. Public matches can still be recognizable.</p>
                <p class="small muted">When you ask the coach a question, your text and screenshots go to Claude, and player names in them are looked up in public match data. This site does not keep them.</p>
            </div>
        </section>
        <p class="muted small">Data from <a href="https://deadlock-api.com" target="_blank" rel="noopener noreferrer">deadlock-api.com</a>. Not affiliated with Valve.</p>`);
    on(root, 'click', '[data-clear]', async () => { await store.clear(); toast('Downloaded data cleared'); }, { signal });
    on(root, 'click', '[data-clear-reviews]', async () => { await store.clearReviews(); toast('AI reviews deleted'); }, { signal });
}

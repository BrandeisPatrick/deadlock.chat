/** Adds the players in a share link, after the user confirms. */
import { emptyBox, html, on, render, toast } from '../core/ui.js';
import { importPlayers, playersInCode } from '../core/players.js';
import { go } from '../core/router.js';
import { plural } from '../lib/format.js';

export const title = 'Add players';

export function mount(root, { query }) {
    const code = query.get('p');
    const { total, fresh } = playersInCode(code);
    if (!fresh.length) {
        render(root, emptyBox(total ? 'You already have these players' : 'This link has no players in it', '', html`<a class="btn" href="#/">Go to players</a>`));
        return;
    }
    render(root, html`<section class="section">
        <div class="page-head"><h1>Add ${plural(fresh.length, 'player')}</h1><p>This link was shared from another device. The players will be added to your saved list here.</p></div>
        <div class="row"><button class="btn btn-primary" type="button" data-add>Add ${plural(fresh.length, 'player')}</button><a class="btn" href="#/">Cancel</a></div>
    </section>`);
    on(root, 'click', '[data-add]', async (event, button) => {
        button.disabled = true;
        const count = await importPlayers(code);
        toast(`${plural(count, 'player')} added`);
        go('/');
    });
}

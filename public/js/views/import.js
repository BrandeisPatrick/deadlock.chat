/** Adds the players in a share link, after the user confirms. */
import { emptyBox, html, on, render, toast } from '../core/ui.js';
import { importPlayers, LIMIT, playersInCode } from '../core/players.js';
import { go } from '../core/router.js';
import { plural } from '../lib/format.js';

export const title = 'Add players';

export function mount(root, { query }) {
    const code = query.get('p');
    const { ids, fresh, room } = playersInCode(code);
    if (!fresh.length) {
        render(root, emptyBox(ids.length ? 'You already have these players' : 'This link has no players in it', '', html`<a class="btn" href="#/">Go to players</a>`));
        return;
    }
    if (!room) {
        render(root, emptyBox('Your list is full', `It holds ${LIMIT} players. Remove some on the players screen, then open this link again.`, html`<a class="btn" href="#/">Go to players</a>`));
        return;
    }
    render(root, html`<section class="section">
        <div class="page-head"><h1>Add ${plural(room, 'player')}</h1><p>This link was shared from another device. The players will be added to your saved list here.${room < fresh.length ? ` The list holds ${LIMIT} players, so only the first ${room} of the ${fresh.length} new ones fit.` : ''}</p></div>
        <div class="row"><button class="btn btn-primary" type="button" data-add>Add ${plural(room, 'player')}</button><a class="btn" href="#/">Cancel</a></div>
    </section>`);
    on(root, 'click', '[data-add]', async (event, button) => {
        button.disabled = true;
        const { added, left } = await importPlayers(code);
        toast(left ? `${added} of ${plural(added + left, 'player')} added. The list holds ${LIMIT}.` : `${plural(added, 'player')} added`);
        go('/');
    });
}

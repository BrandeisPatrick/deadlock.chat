/** The coach, and how a match went for a player: the first thing a review shows. Its key moments open from there (moments.js). */
import { html, icon, tierMark } from '../core/ui.js';
import { clock, trusted } from '../lib/format.js';

/* The coach: a crow in a hat. Only the eye, the brow and the beak change with the mood. */
const FACES = {
    good: '<path d="M33 31q4-5 8 0" stroke="#fbf5e6" stroke-width="2.500" fill="none"/><path d="M45 32l15 3-14 3z" fill="#c77a1c"/><path d="M46 39l10-1-9 6z" fill="#a9611a"/>',
    missed: '<circle cx="37" cy="31" r="4.500" fill="#fbf5e6"/><circle cx="38.500" cy="30" r="2" fill="#1c1811"/><path d="M32 23l9 1" stroke="#fbf5e6" stroke-width="2"/><path d="M45 32l16 5-16 4z" fill="#c77a1c"/>',
    cost: '<path d="M32.500 31.500h9" stroke="#fbf5e6" stroke-width="2.500"/><path d="M32 27l9 2" stroke="#fbf5e6" stroke-width="2"/><path d="M45 34l15 6-15 2z" fill="#c77a1c"/>',
    plain: '<circle cx="37" cy="31" r="4.500" fill="#fbf5e6"/><circle cx="38.500" cy="31" r="2.200" fill="#1c1811"/><path d="M45 32l16 4-16 5z" fill="#c77a1c"/>'
};
export function coach(mood) {
    return html`<svg class="coach" width="72" height="72" viewBox="0 0 64 64" aria-hidden="true">${trusted(`<path d="M8 64c0-13 6-19 11-22-3-15 6-22 15-22s15 8 13 19c-1 6-4 9-4 12 5 3 8 7 8 13z" fill="#1c1811"/><path d="M14 64c1-6 4-10 8-12l10 7 9-7c4 2 6 6 7 12z" fill="#b93226"/><path d="M10 21c9 5 28 5 40-1l1 3c-12 7-33 7-42 1z" fill="#17352b"/><path d="M17 21l2-15c7-3 17-4 24-1l2 14c-8 4-20 5-28 2z" fill="#17352b"/><path d="M17.600 16.500c8 3 19 2 27-1l.600 4c-8 4-20 4.500-28 2z" fill="#c77a1c"/>${FACES[mood]}`)}</svg>`;
}

/** The coach on a dark stage with a line on a strip of paper, as in the talks of the game. */
export const says = (mood, line) => html`<div class="says">${coach(mood)}<div class="says-line"><b>Coach</b><p>${line}</p></div></div>`;

/** How it went, the way to the key moments (a button with data-moments), and the numbers beside the player's usual. */
export function summaryView({ verdict, won, durationS, kda, notes, grades, moments }) {
    return html`<section class="summary" aria-label="Match review">
        <h3 class="card-kind">${won ? 'You won' : 'You lost'} <span>${clock(durationS)}${kda ? ` · ${kda}` : ''}</span></h3>
        ${says(won ? 'good' : 'plain', verdict)}
        <button type="button" class="btn btn-primary" data-moments>${icon('aim', 20)}${moments.length > 1 ? `See the ${moments.length} key moments` : 'See the key moment'}</button>
        ${grades.length ? html`<dl class="usual">${grades.map((g) => html`<div><dt>${g.label}</dt><dd>${tierMark(g)}<b>${g.value}</b><span class="usual-bar" aria-hidden="true"><i style="width:${g.share}%"></i></span><small>usual ${g.usual}</small></dd></div>`)}</dl>` : ''}
        ${notes.map((note) => html`<p class="muted small">${note}</p>`)}
    </section>`;
}

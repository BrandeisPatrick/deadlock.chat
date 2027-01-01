/** The match review as cards to tap through: how it went, a few key moments in time order, one thing to try. */
import { $, $$, heroIcon, html, icon, itemIcon, on, render, tierMark } from '../core/ui.js';
import { hero } from '../core/assets.js';
import { clock, trusted } from '../lib/format.js';

const KINDS = { good: ['Well played', 'check'], missed: ['Missed chance', 'clock'], cost: ['Costly', 'alert'] };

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

function opening({ verdict, won, durationS, kda, notes, grades }) {
    return html`<article class="card" data-card="plain">
        <h3 class="card-kind">${won ? 'You won' : 'You lost'} <span>${clock(durationS)}${kda ? ` · ${kda}` : ''}</span></h3>
        ${says(won ? 'good' : 'plain', verdict)}
        ${grades.length ? html`<dl class="usual">${grades.map((g) => html`<div><dt>${g.label}</dt><dd>${tierMark(g)}<b>${g.value}</b><span class="usual-bar" aria-hidden="true"><i style="width:${g.share}%"></i></span><small>usual ${g.usual}</small></dd></div>`)}</dl>` : ''}
        ${notes.map((note) => html`<p class="muted small">${note}</p>`)}
    </article>`;
}

/** watch: there is a map near the cards to see it on. Something about the whole match has no moment. */
function moment(m, durationS, watch) {
    const [label, sign] = KINDS[m.kind];
    return html`<article class="card" data-card="${m.kind}">
        <h3 class="card-kind">${icon(sign, 18)}${label} <span>${m.at === durationS ? 'Whole match' : clock(m.at)}</span></h3>
        ${says(m.kind, m.line)}
        <div class="card-fact">
            <div class="card-icons">${m.heroes.slice(0, 3).map((id) => heroIcon(id, 'md', { label: true }))}${m.item ? itemIcon(m.item, 'md') : ''}</div>
            <div><h4>${m.title}</h4><p class="card-big">${m.big}</p><p>${m.detail}</p></div>
        </div>
        ${watch && m.at < durationS ? html`<div><button type="button" class="btn" data-watch="${m.at}">${icon('play', 18)}Watch it on the map</button></div>` : ''}
    </article>`;
}

function ending(tip, heroId) {
    const ability = tip.ability && hero(heroId).abilities?.find((a) => a.id === tip.ability);
    return html`<article class="card" data-card="tip">
        <h3 class="card-kind">${icon('spark', 18)}Try next</h3>
        ${says('good', tip.line)}
        <div class="card-fact">
            <div class="card-icons">${heroIcon(heroId)}</div>
            <div><h4>${ability ? ability.name : 'Next match'}</h4><p class="card-goal">${tip.goal}</p></div>
        </div>
    </article>`;
}

export function cardsView(review, heroId, { watch = false } = {}) {
    const cards = [opening(review), ...review.moments.map((m) => moment(m, review.durationS, watch)), ending(review.tip, heroId)];
    const place = (at) => Math.min(98, Math.max(2, (at / review.durationS) * 100));
    return html`<section class="cards" aria-label="Match review">
        <div class="cards-line" aria-hidden="true">${review.moments.map((m) => html`<i data-card="${m.kind}" style="left:${place(m.at).toFixed(1)}%"></i>`)}</div>
        <div class="cards-stack">${cards}</div>
        <div class="cards-nav"><button type="button" class="btn" data-step="-1">Back</button><span role="status"></span><button type="button" class="btn btn-primary" data-step="1">Next</button></div>
    </section>`;
}

/** Turns to one card. Past the last one it starts over. Returns the card it is on. */
export function showCard(container, to) {
    const all = $$('.card', container), at = (to + all.length) % all.length;
    all.forEach((card, i) => { card.inert = i !== at; card.classList.toggle('is-on', i === at); });
    $$('.cards-line i', container).forEach((dot, i) => dot.classList.toggle('is-on', i === at - 1));
    const [back, next] = $$('[data-step]', container);
    back.style.visibility = at ? '' : 'hidden';
    next.textContent = at === all.length - 1 ? 'Start over' : 'Next';
    $('[role=status]', container).textContent = `${at + 1} of ${all.length}`;
    return at;
}

/** After a press on Back or Next. */
export function stepCard(container, button) {
    const at = showCard(container, $$('.card', container).findIndex((card) => card.classList.contains('is-on')) + Number(button.dataset.step));
    // The next card is read from its top, also when the last one was longer than the screen. The buttons stay in sight where they fit.
    const box = $('.cards', container), nav = $('.cards-nav', container);
    const covered = parseFloat(getComputedStyle(nav).scrollMarginBottom) + (parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0);
    if (box.getBoundingClientRect().top < 0 || nav.getBoundingClientRect().bottom > innerHeight - covered) box.scrollIntoView({ block: 'start' });
    return at;
}

export function mountCards(container, review, { heroId, signal }) {
    render(container, cardsView(review, heroId));
    on(container, 'click', '[data-step]', (event, button) => stepCard(container, button), { signal });
    showCard(container, 0);
}

/** Matchups without a hero: choose one. The grid is the page, so nothing has to be opened first. */
import { $, $$, heroIcon, html, render } from '../core/ui.js';
import { redraw } from './dom.js';
import { hero, heroList } from '../core/assets.js';
import { getHistory } from '../core/deadlock.js';
import { savedPlayers } from '../core/players.js';
import { store } from '../core/store.js';
import { byHero } from '../lib/history.js';
import { pct, plural } from '../lib/format.js';

const LAST_HERO_KEY = 'deadlock_matchups_hero';

export function rememberHero(id) {
    try { localStorage.setItem(LAST_HERO_KEY, String(id)); } catch { /* storage blocked: only the shortcut is lost */ }
}

function lastHero() {
    try {
        const id = Number(localStorage.getItem(LAST_HERO_KEY));
        return hero(id).playable ? id : null;
    } catch { return null; }
}

const YOURS = 6;
const shortcut = (id, note) => html`<li><a class="mu-shortcut" href="#/matchups/${id}" data-key="hero-${id}">${heroIcon(id)}<span class="stack-tight"><strong>${hero(id).name}</strong><span class="meta">${note}</span></span></a></li>`;

const topHeroes = (matches) => byHero(matches).filter((h) => hero(h.heroId).playable).slice(0, YOURS);
const shortcuts = (rows) => html`<ul class="mu-shortcuts">${rows.map((h) => shortcut(h.heroId, `${plural(h.matches, 'match', 'matches')}, ${pct(h.winRate, 0)} won`))}</ul>`;
const waiting = html`<ul class="mu-shortcuts" aria-hidden="true">${Array.from({ length: YOURS }, () => html`<li class="skeleton mu-wait"></li>`)}</ul>`;
const yours = (player, list) => html`<div class="stack-tight"><h2>Your heroes</h2><p class="muted small">Played most by ${player.label}, your first saved player.</p></div>${list}`;

export async function mountPicker(root, { signal, unknown = false }) {
    const last = lastHero();
    // The example players of a first visit say nothing about the visitor.
    const player = savedPlayers().find((p) => !p.sample);
    // The home page keeps these up to date, so they are usually here and the hero grid below never moves.
    const saved = player && (await store.get(`history:${player.accountId}`))?.data;
    if (signal.aborted) return;
    render(root, html`
        <div class="page-head"><h1 class="sr-only">Matchups</h1><p>${unknown ? 'That link has no known hero in it. ' : ''}Choose the hero you play to see which opponents and partners go better or worse than expected.</p></div>
        ${last ? html`<section class="section"><h2>Last opened</h2><ul class="mu-shortcuts">${shortcut(last, 'Open matchups')}</ul></section>` : ''}
        ${player ? html`<section class="section" data-yours ${saved && !topHeroes(saved).length ? html`hidden` : ''}>${yours(player, saved ? shortcuts(topHeroes(saved)) : waiting)}</section>` : ''}
        <section class="section">
            <div class="mu-tools"><h2>All heroes</h2><label><span class="sr-only">Filter heroes</span><input class="input" type="search" placeholder="Filter heroes" autocomplete="off" data-filter></label></div>
            <div class="hero-grid">${heroList().map((h) => html`<a class="hero-pick mu-pick" href="#/matchups/${h.id}" data-name="${h.name.toLowerCase()}">${heroIcon(h.id, 'lg')}<span>${h.name}</span></a>`)}</div>
            <p class="muted" data-none hidden>No hero has that name.</p>
        </section>`);

    const input = $('[data-filter]', root);
    input.addEventListener('input', () => {
        const text = input.value.trim().toLowerCase();
        const links = $$('.mu-pick', root);
        links.forEach((link) => { link.hidden = !link.dataset.name.includes(text); });
        $('[data-none]', root).hidden = links.some((link) => !link.hidden);
    });
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && input.value.trim()) $('.mu-pick:not([hidden])', root)?.click();
    });

    if (!player) return;
    const section = $('[data-yours]', root);
    const draw = ({ data }) => {
        const rows = topHeroes(data);
        if (saved) section.hidden = !rows.length;
        redraw(section, yours(player, rows.length ? shortcuts(rows) : html`<p class="muted">No matches on record.</p>`));
    };
    /** The first answer takes the place of the skeleton, and keeps its height until the window changes. */
    const drawFirst = (fill) => {
        const { offsetHeight } = section;
        fill();
        section.style.minHeight = `${offsetHeight}px`;
        window.addEventListener('resize', () => { section.style.minHeight = ''; }, { once: true, signal });
    };
    getHistory(player.accountId, { signal, onUpdate: (next) => { if (!signal.aborted) draw(next); } }).then(
        (result) => { if (!saved && !signal.aborted) drawFirst(() => draw(result)); },
        () => { if (!saved && !signal.aborted) drawFirst(() => redraw(section, yours(player, html`<p class="muted">The matches did not load.</p>`))); }
    );
}

/** Matchups without a hero: choose one. The grid is the page, so nothing has to be opened first. */
import { $, $$, heroIcon, html, render } from '../core/ui.js';
import { hero, heroList } from '../core/assets.js';
import { getHistory } from '../core/deadlock.js';
import { savedPlayers } from '../core/players.js';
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
const shortcut = (id, note) => html`<li><a class="mu-shortcut" href="#/matchups/${id}">${heroIcon(id)}<span class="stack-tight"><strong>${hero(id).name}</strong><span class="meta">${note}</span></span></a></li>`;

/** Drawn before the matches are here, so the hero grid below stays where it is. */
const yours = (player, list) => html`<div class="stack-tight"><h2>Your heroes</h2><p class="muted small">Played most by ${player.label}, your first saved player.</p></div>${list}`;

export function mountPicker(root, { signal, unknown = false }) {
    const last = lastHero();
    const player = savedPlayers()[0];
    render(root, html`
        <div class="page-head"><h1>Matchups</h1><p>${unknown ? 'That link has no known hero in it. ' : ''}Choose the hero you play to see which opponents and partners go better or worse than expected.</p></div>
        ${last ? html`<section class="section"><h2>Last opened</h2><ul class="mu-shortcuts">${shortcut(last, 'Open matchups')}</ul></section>` : ''}
        ${player ? html`<section class="section" data-yours>${yours(player, html`<ul class="mu-shortcuts" aria-hidden="true">${Array.from({ length: YOURS }, () => html`<li class="skeleton mu-wait"></li>`)}</ul>`)}</section>` : ''}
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
    const drawYours = ({ data }) => {
        if (signal.aborted) return;
        const top = byHero(data).filter((h) => hero(h.heroId).playable).slice(0, YOURS);
        const section = $('[data-yours]', root);
        section.hidden = !top.length;
        render(section, yours(player, html`<ul class="mu-shortcuts">${top.map((h) => shortcut(h.heroId, `${plural(h.matches, 'match', 'matches')}, ${pct(h.winRate, 0)} won`))}</ul>`));
    };
    // A shortcut only: when it fails, the full grid is still there.
    getHistory(player.accountId, { signal, onUpdate: drawYours }).then(drawYours, () => drawYours({ data: [] }));
}

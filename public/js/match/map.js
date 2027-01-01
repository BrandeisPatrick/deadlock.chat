/** The map of the game with a portrait for every hero. Everything on it is placed in percent of the same square. */
import { heroIcon, html } from '../core/ui.js';
import { WORLD } from '../lib/scene.js';

/** From /v1/assets/map: the picture covers this many units on each side of the centre. */
const MAP = 'https://assets-bucket.deadlock-api.com/assets-api-res/images/maps/minimap_midtown_mid.png';
const MAP_RADIUS = 10752;

const percent = (units) => `${((units + WORLD) / (2 * WORLD) * 100).toFixed(2)}%`;

/** lines: the paths to draw under the heroes. more: what else stands on the map. tags: room for a word below each portrait. */
export function mapView(players, { label, lines, more = '', tags = false }) {
    // A picture does not stretch between its edges, so it gets a size as well.
    const side = MAP_RADIUS / WORLD * 100, edge = (100 - side) / 2;
    return html`<div class="replay-map" role="img" aria-label="${label}">
        <img class="replay-ground" src="${MAP}" alt="" decoding="async" style="top:${edge.toFixed(2)}%;left:${edge.toFixed(2)}%;width:${side.toFixed(2)}%;max-width:none">
        <svg viewBox="${-WORLD} ${-WORLD} ${2 * WORLD} ${2 * WORLD}" aria-hidden="true">${lines}</svg>${more}
        ${players.map((p) => html`<span class="replay-hero team-${p.team}" data-replay-hero="${p.slot}" title="${p.hero}" hidden>${heroIcon(p.heroId, 'xs')}${tags ? html`<b></b>` : ''}</span>`)}
    </div>`;
}

export function putAt(el, place) {
    el.style.left = percent(place.x);
    el.style.top = percent(-place.y);
}

export function putHero(el, place, followed) {
    el.hidden = !place;
    if (!place) return;
    putAt(el, place);
    el.classList.toggle('is-down', place.down);
    el.classList.toggle('is-followed', followed);
}

/** The d of a path through these places. */
export const pathOf = (places) => places.map((p, i) => `${i ? 'L' : 'M'}${Math.round(p.x)} ${Math.round(-p.y)}`).join('');

/**
 * The key moments of a review, one screen each, like the coach of a chess app goes through a game: the whole map as it stood,
 * what happened, what the coach says and what to do next time. One button goes to the next moment. Nothing here is played back.
 */
import { $, $$, heroIcon, html, icon, itemIcon, loadStyles, on, openSheet, render } from '../core/ui.js';
import { ensureHeroes, hero } from '../core/assets.js';
import { getMatch } from '../core/deadlock.js';
import { readMetadata } from '../core/match-record.js';
import { clock } from '../lib/format.js';
import { adviceFor, isPlaced, timeOf } from '../lib/moments.js';
import { buildReplay } from '../lib/replay.js';
import { nameAt, sceneAt, spread, timesOf, WORLD } from '../lib/scene.js';
import { mapView, pathOf, putAt, putHero } from '../match/map.js';
import { joinWords } from '../match/words.js';
import { says } from './cards.js';

const KINDS = { good: ['Well played', 'check'], missed: ['Missed chance', 'clock'], cost: ['Costly', 'alert'], tip: ['Try next', 'spark'] };
function momentCard(m) {
    const advice = adviceFor(m);
    return html`<article class="card" data-card="${m.kind}">
        <h3>${m.item ? itemIcon(m.item, 'sm') : ''}${m.title} <span class="card-big">${m.big}</span></h3>
        <p>${m.detail}</p>
        ${says(m.kind, m.line)}
        ${advice ? html`<p class="card-next">${icon('spark', 20)}<span><b>Next time</b> ${advice}</span></p>` : ''}
    </article>`;
}

function tipCard(tip, heroId) {
    const ability = tip.ability && hero(heroId).abilities?.find((a) => a.id === tip.ability);
    return html`<article class="card" data-card="tip"><h3 class="card-goal">${tip.goal}</h3>${ability ? html`<p>Ability: ${ability.name}</p>` : ''}${says('good', tip.line)}</article>`;
}

/** What the map would show, or { missing } with the reason why there is none. */
async function loadWorld(matchId, signal) {
    try {
        const match = (await getMatch(matchId, { signal })).data;
        const [metadata] = await Promise.all([readMetadata(match.archive), ensureHeroes(match.players.map((p) => p.heroId)), loadStyles('movement')]);
        const replay = metadata && buildReplay(JSON.parse(metadata.text).match_info);
        return replay ? { replay, players: match.players.map((p) => ({ ...p, hero: hero(p.heroId).name })) } : { missing: 'This match has no recorded positions.' };
    } catch (error) {
        if (!signal.aborted) console.error(error);
        return { missing: 'The map did not load.' };
    }
}

/** @param review the review with the matchId, accountId and heroId it is about */
export function openMoments({ moments, tip, durationS, matchId, accountId, heroId }) {
    const life = new AbortController(), { signal } = life;
    const kinds = [...moments.map((m) => m.kind), 'tip'], last = moments.length;
    // time: what the map shows, one of the times of the moment.
    let at = 0, time = 0, world = null;

    const { body, close } = openSheet('Key moments', html`
        <div class="steps" aria-hidden="true">${kinds.map((kind) => html`<i data-card="${kind}"></i>`)}</div>
        <div class="scene" data-scene><div data-scene-map hidden></div><div class="scene-poster" data-poster></div></div>
        <div class="cards-stack" data-stack>${moments.map(momentCard)}${tipCard(tip, heroId)}</div>
        <div class="cards-nav"><button type="button" class="btn" data-step="-1">Back</button><span role="status"></span><button type="button" class="btn btn-primary" data-step="1"></button></div>`,
    { wide: true, onClose: () => life.abort() });
    const sheet = body.closest('dialog'), heading = $('h2', sheet), [back, next] = $$('[data-step]', body);
    const [scene, map, poster, stack] = ['[data-scene]', '[data-scene-map]', '[data-poster]', '[data-stack]'].map((s) => $(s, body));
    sheet.classList.add('moments');

    /** In place of the map, until it is there or when there is none. */
    function drawPoster() {
        render(poster, html`<span>${[heroId, ...(moments[at]?.heroes ?? [])].slice(0, 4).map((id) => heroIcon(id, 'lg', { label: true }))}</span><small>${world?.missing ?? 'Loading the map'}</small>`);
    }

    function drawMap() {
        const { replay, players, me } = world, m = moments[at], placed = Boolean(m) && isPlaced(m, durationS);
        map.classList.toggle('is-deaths', !placed);
        render($('[data-key]', map), placed ? html`<b class="team-${me.team}">Your team</b><b class="team-${1 - me.team}">Enemy team</b>` : '');
        if (placed) drawMoment(m); else drawDeaths();
        const times = placed ? timesOf(replay, m, me.slot) : [];
        render($('[data-times]', map), times.length > 1 ? times.map((t) => html`<button type="button" data-time="${t}" aria-pressed="${String(t === time)}">${clock(t)}</button>`) : '');
    }

    /** A moment that is about the whole match has no place of its own. */
    function drawDeaths() {
        const all = world.replay.deaths.filter((d) => d.slot === world.me.slot && d.x !== null);
        render($('[data-deaths]', map), all.map(() => html`<i class="scene-cross"></i>`));
        $$('[data-deaths] i', map).forEach((el, i) => putAt(el, all[i]));
        const words = all.length ? 'Where you died' : world.me.deaths === 0 ? 'You did not die' : 'Where you died is not recorded';
        render($('[data-key]', map), html`<b class="${all.length ? 'scene-cross' : ''}">${words}</b>`);
        $('.replay-map', map).setAttribute('aria-label', `The whole map. ${words}${all.length ? `: ${joinWords(all.map((d) => clock(d.at)))}` : ''}.`);
    }

    function drawMoment(m) {
        const { replay, players, me } = world, ground = $('.replay-map', map);
        const about = players.filter((p) => p.team !== me.team && m.heroes.includes(p.heroId)).map((p) => p.slot);
        const found = sceneAt(replay, { at: time, slot: me.slot, slots: players.map((p) => p.slot), about });
        const heroes = new Map($$('[data-replay-hero]', map).map((el) => [Number(el.dataset.replayHero), el]));
        for (const [slot, el] of heroes) {
            putHero(el, found.places.get(slot), slot === me.slot);
            el.classList.toggle('is-named', found.about.includes(slot));
            $('b', el).textContent = slot === me.slot ? 'You' : found.about.includes(slot) ? el.title : '';
        }
        // From here on in pixels of the map. Portraits are far larger than a hero on it: they may touch, but none hides another,
        // and the player stays in the exact place, with room for the word beside it.
        const unit = 2 * WORLD / (ground.clientWidth || 300), outer = scene.getBoundingClientRect(), inner = ground.getBoundingClientRect();
        const room = [outer.left - inner.left, outer.top - inner.top, outer.right - inner.left, outer.bottom - inner.top];
        const reach = (slot) => ($('.hero-icon', heroes.get(slot)).offsetWidth || 24) / 2, label = (slot) => $('b', heroes.get(slot));
        const names = [];
        /** Puts the name where it covers the least, and returns its middle on the map. */
        const putName = (slot, all) => {
            const at = (place) => [(WORLD + place.x) / unit, (WORLD - place.y) / unit], [x, y] = at(all.get(slot)), { offsetWidth: w, offsetHeight: h } = label(slot);
            const faces = [...all].filter(([other]) => heroes.has(other) && other !== slot).map(([other, place]) => { const [a, b] = at(place), r = reach(other); return [a - r, b - r, a + r, b + r]; });
            const [dx, dy] = nameAt({ x, y, reach: reach(slot) + (slot === me.slot ? 4 : 0) }, [w, h], names, slot === me.slot ? [] : faces, room);
            names.push([x + dx - w / 2, y + dy - h / 2, x + dx + w / 2, y + dy + h / 2]);
            label(slot).style.translate = `calc(-50% + ${dx.toFixed(1)}px) calc(-50% + ${dy.toFixed(1)}px)`;
            return { x: all.get(slot).x + dx * unit, y: all.get(slot).y - dy * unit };
        };
        const mine = found.places.get(me.slot);
        if (mine) found.places.set('you', putName(me.slot, found.places));
        const places = spread(found.places, (key) => (key === 'you' ? label(me.slot).offsetHeight / 2 : reach(key)) * unit, [me.slot, 'you'], [room[0] * unit - WORLD, WORLD - room[3] * unit, room[2] * unit - WORLD, WORLD - room[1] * unit]);
        for (const [slot, el] of heroes) putHero(el, places.get(slot), slot === me.slot);
        for (const slot of found.about) putName(slot, places);
        const draw = (name, line) => $(`[data-line=${name}]`, map).setAttribute('d', pathOf(line));
        // Up to the portrait, which can stand a little beside the last place.
        const trail = (slot) => (places.has(slot) ? [...found.trails.get(slot) ?? [], places.get(slot)] : []);
        draw('you', trail(me.slot));
        draw('them', trail(found.killer));
        draw('hit', places.has(found.killer) && mine ? [places.get(found.killer), mine] : []);
        const close = (own) => players.filter((p) => found.near.includes(p.slot) && (p.team === me.team) === own).map((p) => p.hero + (places.get(p.slot).down ? ' (dead)' : ''));
        ground.setAttribute('aria-label', `The whole map at ${clock(time)}. ${mine ? `Near you, ${[['your team', close(true)], ['enemy team', close(false)]].map(([team, all]) => `${team}: ${joinWords(all) || 'nobody'}`).join(', ')}.` : 'Where you were is not known.'}`);
    }

    function drawScene() {
        map.hidden = !world?.replay;
        poster.hidden = !map.hidden;
        if (map.hidden) drawPoster(); else drawMap();
    }

    function show(to) {
        at = to;
        time = moments[at]?.at ?? 0;
        const [label, sign] = KINDS[kinds[at]], when = moments[at] && timeOf(moments[at], durationS);
        sheet.dataset.card = kinds[at];
        render(heading, html`${icon(sign, 20)}${label}${when ? html` <span data-at>${Number.isFinite(when) ? clock(when) : when}</span>` : ''}`);
        $$('.card', stack).forEach((card, i) => { card.inert = i !== at; card.classList.toggle('is-on', i === at); });
        $$('.steps i', body).forEach((step, i) => step.classList.toggle('is-done', i <= at));
        back.style.visibility = at ? '' : 'hidden';
        next.textContent = at === last ? 'Done' : 'Next';
        $('[role=status]', body).textContent = `${at + 1} of ${last + 1}`;
        stack.scrollTop = 0;
        drawScene();
    }

    function step(by) {
        if (at + by > last) close(); else if (at + by >= 0) show(at + by);
    }

    on(body, 'click', '[data-step]', (event, button) => step(Number(button.dataset.step)), { signal });
    on(body, 'click', '[data-time]', (event, button) => { time = Number(button.dataset.time); $('[data-at]', heading).textContent = clock(time); drawMap(); $(`[data-time="${time}"]`, map).focus({ preventScroll: true }); }, { signal });
    sheet.addEventListener('keydown', (event) => {
        const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        // The last arrow stays on the last screen; only the button closes it.
        if (by && at + by <= last) { event.preventDefault(); step(by); }
    }, { signal });
    show(0);
    next.focus({ preventScroll: true });

    loadWorld(matchId, signal).then((loaded) => {
        if (signal.aborted) return;
        const me = loaded.players?.find((p) => p.accountId === accountId);
        world = loaded.replay && !me ? { missing: 'This player is not in the match record.' } : { ...loaded, me };
        if (world.replay) {
            render(map, html`${mapView(world.players, { label: 'The map', lines: html`<path data-line="them" class="team-${1 - me.team}" d=""/><path data-line="you" d=""/><path data-line="hit" d=""/>`, more: html`<div data-deaths></div>`, tags: true })}
                <p class="scene-key" data-key></p>
                <div class="scene-times" role="group" aria-label="Which time" data-times></div>`);
            // A turned phone, or a window that changes its size.
            const resized = new ResizeObserver(() => { if (!map.hidden) drawMap(); });
            resized.observe(scene);
            signal.addEventListener('abort', () => resized.disconnect(), { once: true });
        }
        drawScene();
    });
}

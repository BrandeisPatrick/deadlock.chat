/** Every hero on the map at the same moment of the match, with playback. */
import { $, $$, heroIcon, html, icon, on, render, segmented } from '../core/ui.js';
import { clock } from '../lib/format.js';
import { buildReplay, placeAt, trailAt } from '../lib/replay.js';
import { joinWords, teamName } from './words.js';

/** From /v1/assets/map: the picture covers this many units on each side of the centre. */
const MAP = 'https://assets-bucket.deadlock-api.com/assets-api-res/images/maps/minimap_midtown_mid.png';
const MAP_RADIUS = 10752;
/** A little more than the map, so that nobody is cut off in the bases. */
const VIEW = 11300;
const SPEEDS = [[5, '5×'], [15, '15×'], [45, '45×']];
const TRAIL_S = 30;
const FEED_S = 30;
const FEED_ROWS = 3;
/** Of the match, before and after a moment that is watched, at the slowest speed. */
const BEFORE_S = 20, AFTER_S = 5;

const percent = (units) => `${((units + VIEW) / (2 * VIEW) * 100).toFixed(2)}%`;

function frame(players, duration, left, picker) {
    const inset = `${((VIEW - MAP_RADIUS) / (2 * VIEW) * 100).toFixed(2)}%`;
    return html`<div class="replay">
        <div class="stack">
            <div class="replay-map" role="img" aria-label="The map with every hero, Team 1 at the bottom and Team 2 at the top">
                <img class="replay-ground" src="${MAP}" alt="" decoding="async" style="inset:${inset}">
                <svg viewBox="${-VIEW} ${-VIEW} ${2 * VIEW} ${2 * VIEW}" aria-hidden="true"><path data-replay-trail d=""/></svg>
                <b class="replay-side team-1">Team 2</b><b class="replay-side team-0">Team 1</b><b class="replay-side replay-name only-narrow" data-replay-name hidden></b>
                ${players.map((p) => html`<span class="replay-hero team-${p.team}" data-replay-hero="${p.slot}" title="${p.hero}" hidden>${heroIcon(p.heroId, 'xs')}</span>`)}
            </div>
            <div class="replay-bar">
                <button class="icon-btn" type="button" data-replay-play></button>
                <input type="range" aria-label="Match time" data-replay-time min="0" max="${Math.floor(duration)}" step="1" value="0">
                <span class="replay-clock" data-replay-clock></span>
            </div>
        </div>
        <div class="stack replay-side-panel">
            <div class="replay-jump">
                <button class="btn" type="button" data-replay-death="-1" aria-label="Previous death">${icon('back')}<span class="only-wide">Previous death</span><span class="only-narrow">Death</span></button>
                <button class="btn" type="button" data-replay-death="1" aria-label="Next death"><span class="only-wide">Next death</span><span class="only-narrow">Death</span>${icon('chevron')}</button>
            </div>
            <ol class="replay-feed small" data-replay-feed aria-label="Deaths in the last ${FEED_S} seconds"></ol>
            <div class="field replay-speed"><span>Speed</span><div data-replay-speed></div></div>
            ${picker ? html`<label class="field">Follow a hero<select class="select" data-replay-follow>
                <option value="">Nobody</option>${players.map((p) => html`<option value="${p.slot}">${p.hero} · ${teamName(p.team)}</option>`)}
            </select></label>` : ''}
            <p class="small muted">Recorded about once a second. Most positions are within 10 metres.${
                left.length ? ` No usable positions for ${joinWords(left.map((p) => p.hero))}.` : ''}</p>
        </div>
    </div>`;
}

function feedRow({ at, slot, by }, players) {
    const name = (id) => {
        const p = players.find((q) => q.slot === id);
        return html`<strong class="team-${p.team}">${p.hero}</strong>`;
    };
    return html`<li><span class="muted">${clock(at)}</span> ${by === null ? html`${name(slot)} died` : html`${name(by)} killed ${name(slot)}`}</li>`;
}

/**
 * readInfo: returns the match_info of the full record, or null. Reading it and lining up the paths takes a moment,
 * so inside a closed section it waits until that is opened. picker: false when the page has its own way to choose a hero.
 * Returns { follow(slot or null), seek(at), watch(at) }. watch plays what led to a moment, and stops shortly after it.
 */
export function mountReplay(root, dossier, { signal, readInfo, picker = true }) {
    const { players } = dossier;
    const section = root.closest('details');
    let followed = players.find((p) => p.accountId && p.accountId === dossier.focusId)?.slot ?? null;
    let replay, at = 0, speed = SPEEDS[1][0], frameId = 0, previous = 0, stopAt = Infinity, shownFeed;

    const playing = () => frameId !== 0;

    function draw() {
        for (const el of $$('[data-replay-hero]', root)) {
            const slot = Number(el.dataset.replayHero);
            const place = placeAt(replay, slot, at);
            el.hidden = !place;
            if (!place) continue;
            el.style.left = percent(place.x);
            el.style.top = percent(-place.y);
            el.classList.toggle('is-down', place.down);
            el.classList.toggle('is-followed', slot === followed);
        }
        // On a phone the list with the names is out of sight, or has no names.
        const who = players.find((p) => p.slot === followed), name = $('[data-replay-name]', root);
        name.hidden = !who;
        name.textContent = who?.hero ?? '';
        name.classList.toggle('team-0', who?.team === 0);
        name.classList.toggle('team-1', who?.team === 1);
        const trail = followed === null ? [] : trailAt(replay, followed, at, TRAIL_S);
        $('[data-replay-trail]', root).setAttribute('d', trail.map((p, i) => `${i ? 'L' : 'M'}${Math.round(p.x)} ${Math.round(-p.y)}`).join(''));
        const slider = $('[data-replay-time]', root);
        slider.value = Math.floor(at);
        slider.setAttribute('aria-valuetext', clock(at));
        $('[data-replay-clock]', root).textContent = `${clock(at)} / ${clock(replay.duration)}`;
        const recent = replay.deaths.filter((d) => d.at <= at && d.at > at - FEED_S).slice(-FEED_ROWS).reverse();
        const key = recent.map((d) => `${d.at}:${d.slot}`).join();
        if (key !== shownFeed) {
            shownFeed = key;
            render($('[data-replay-feed]', root), recent.length ? recent.map((d) => feedRow(d, players)) : html`<li class="muted">No deaths in the last ${FEED_S} seconds.</li>`);
        }
        $('[data-replay-death="-1"]', root).disabled = !replay.deaths.some((d) => d.at < Math.floor(at));
        $('[data-replay-death="1"]', root).disabled = !replay.deaths.some((d) => d.at > at);
    }

    function drawPlay() {
        const button = $('[data-replay-play]', root);
        button.setAttribute('aria-label', playing() ? 'Pause' : 'Play');
        render(button, icon(playing() ? 'pause' : 'play'));
    }

    function pause() {
        if (!playing()) return;
        cancelAnimationFrame(frameId);
        frameId = 0;
        stopAt = Infinity;
        drawPlay();
    }

    function step(now) {
        // A tab in the background gets no frames. It goes on where it stopped.
        at = Math.min(replay.duration, at + Math.min(now - previous, 100) / 1000 * speed);
        previous = now;
        frameId = requestAnimationFrame(step);
        draw();
        if (at >= Math.min(replay.duration, stopAt)) pause();
    }

    function play() {
        if (at >= replay.duration) at = 0;
        previous = performance.now();
        frameId = requestAnimationFrame(step);
        drawPlay();
    }

    const drawSpeed = () => render($('[data-replay-speed]', root), segmented('replay-speed', SPEEDS, speed, 'Speed'));

    function showFollowed() {
        const select = $('[data-replay-follow]', root);
        if (select) select.value = followed ?? '';
    }

    function open() {
        if (replay !== undefined) return;
        replay = buildReplay(readInfo());
        if (!replay) {
            render(root, html`<p class="muted small" data-replay-missing>This match record has no positions.</p>`);
            return;
        }
        render(root, frame(players, replay.duration, players.filter((p) => !replay.tracks.has(p.slot)), picker));
        at = Math.min(at, replay.duration);
        showFollowed();
        drawSpeed();
        drawPlay();
        draw();
    }

    on(root, 'click', '[data-replay-play]', () => (playing() ? pause() : play()), { signal });
    on(root, 'input', '[data-replay-time]', (_, slider) => { at = Number(slider.value); stopAt = Infinity; draw(); }, { signal });
    on(root, 'click', '[data-replay-death]', (_, button) => {
        pause();
        const next = button.dataset.replayDeath === '1' ? replay.deaths.find((d) => d.at > at) : replay.deaths.findLast((d) => d.at < Math.floor(at));
        if (next) at = next.at;
        draw();
    }, { signal });
    on(root, 'click', '[data-seg="replay-speed"]', (_, button) => {
        speed = Number(button.dataset.value);
        drawSpeed();
        $(`[data-seg="replay-speed"][data-value="${speed}"]`, root).focus();
    }, { signal });
    on(root, 'change', '[data-replay-follow]', (_, select) => { followed = select.value === '' ? null : Number(select.value); draw(); }, { signal });
    section?.addEventListener('toggle', () => (section.open ? open() : pause()), { signal });
    signal.addEventListener('abort', pause, { once: true });
    if (!section || section.open) open();

    const seek = (to) => {
        pause();
        at = Math.max(0, to);
        if (!replay) return;
        at = Math.min(at, replay.duration);
        draw();
    };
    return {
        follow(slot) {
            followed = slot;
            if (!replay) return;
            showFollowed();
            draw();
        },
        seek,
        watch(moment) {
            seek(moment - BEFORE_S);
            if (!replay) return;
            [[speed]] = SPEEDS;
            drawSpeed();
            play();
            stopAt = moment + AFTER_S;
        }
    };
}

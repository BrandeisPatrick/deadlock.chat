/** Home: find a player, see how saved players are doing, and which heroes win this week. */
import { getHeroStats } from '../core/deadlock.js';
import { ensureHeroes, hero } from '../core/assets.js';
import { dismissStranded, LIMIT, missingOldPlayers, moveOldPlayers, onPlayers, refreshProfiles, removePlayer, savedPlayers, savePlayer, strandedOldPlayers, syncPlayer } from '../core/players.js';
import { mountSearch, shownName } from '../core/search.js';
import { store } from '../core/store.js';
import { avatar, heroIcon, html, icon, loadStyles, on, render, resultWord, skeleton, toast, $, $$ } from '../core/ui.js';
import { num, pct, plural, timeAgo } from '../lib/format.js';

export const title = '';

const FORM_LENGTH = 10;
const RANKED = 4;
const TOP_HEROES = 5;
const TOP_HERO_MATCHES = 1000;
const LOAD_AT_ONCE = 3;

export async function mount(root, { signal }) {
    await loadStyles('home');
    if (signal.aborted) return;
    render(root, html`<div class="home">
        <section class="section home-search"><h1>Find a player</h1><div data-search></div></section>
        <section class="section home-saved" data-saved></section>
        <aside class="section home-heroes" data-heroes>
            <div class="section-head"><h2>Winning heroes this week</h2></div>${skeleton(TOP_HEROES)}
        </aside>
    </div>`);
    const search = mountSearch($('[data-search]', root), { signal, autofocus: true });
    const stopSaved = mountSaved($('[data-saved]', root), { signal, search });
    showTopHeroes($('[data-heroes]', root), signal);
    return stopSaved;
}

/* ---------- Saved players ---------- */

/** Last ten ranked results as marks, oldest on the left. Wins stand on the line and losses hang below it, so colour is not needed to read them. */
function formMarks(matches) {
    const recent = matches.filter((m) => m.matchMode === RANKED && !m.notScored).slice(0, FORM_LENGTH);
    if (!recent.length) return html`<span class="saved-form">No ranked</span>`;
    const wins = recent.filter((m) => m.win).length;
    const losses = recent.length - wins;
    return html`<span class="saved-form">
        <span class="form-marks" aria-hidden="true">${[...recent].reverse().map((m) => html`<i class="${m.win ? 'win' : 'loss'}"></i>`)}</span>
        <span aria-hidden="true">Ranked <span class="mono">${wins}–${losses}</span></span>
        <span class="sr-only">Last ${plural(recent.length, 'ranked match', 'ranked matches')}: ${plural(wins, 'win')}, ${plural(losses, 'loss', 'losses')}</span>
    </span>`;
}

function lastMatch(history) {
    if (!history) return html`<span class="saved-last"><span class="skeleton saved-wait"></span></span>`;
    if (history.error) return html`<span class="saved-last meta">Matches did not load</span>`;
    const last = history.matches[0];
    if (!last) return html`<span class="saved-last meta">No matches on record</span>`;
    return html`<span class="saved-last">${heroIcon(last.heroId, 'xs')}<span class="meta truncate saved-hero">${hero(last.heroId).name}</span>
        ${resultWord(last)}<span class="meta" data-ago="${last.startMs}">${timeAgo(last.startMs)}</span></span>`;
}

function savedRow({ accountId, label, avatar: picture, sample }, history, editing) {
    const name = shownName(label, accountId);
    return html`<a class="list-row saved-link" href="#/player/${accountId}" data-key="open-${accountId}">
            ${avatar(picture, name)}<span class="saved-label"><strong class="saved-name truncate">${name}</strong>${sample ? html`<span class="saved-example">Example</span>` : ''}</span>
            ${lastMatch(history)}${history?.matches?.length && !editing ? formMarks(history.matches) : ''}
        </a>${editing ? html`<button class="btn" type="button" data-remove="${accountId}" data-key="remove-${accountId}" aria-label="Remove ${name}">Remove</button>` : ''}`;
}

/** Runs a redraw of element and gives focus back to the same control. */
function keepFocus(element, redraw) {
    const key = element.contains(document.activeElement) ? document.activeElement.dataset.key : '';
    redraw();
    if (key) $(`[data-key="${key}"]`, element)?.focus({ preventScroll: true });
}

function mountSaved(section, { signal, search }) {
    const histories = new Map();
    // Players removed in this edit session: { player, index } with the index in the list on screen.
    let removed = [];
    let editing = false;
    let queued = false;

    render(section, html`<div class="section-head"><h2>Saved players</h2><button class="btn btn-quiet" type="button" data-edit aria-pressed="false">Edit</button></div>
        <div data-list></div><p class="sr-only" role="status" data-live></p>`);
    const list = $('[data-list]', section);
    const edit = $('[data-edit]', section);

    const rowOf = (accountId) => $(`li[data-id="${accountId}"]`, list);

    function entries() {
        const saved = savedPlayers();
        removed = removed.filter(({ player }) => !saved.some((p) => p.accountId === player.accountId));
        const all = saved.map((player) => ({ player }));
        removed.sort((a, b) => a.index - b.index).forEach((entry) => all.splice(entry.index, 0, { player: entry.player, gone: true }));
        return all;
    }

    function draw() {
        const all = entries();
        const personal = all.some(({ player }) => !player.sample);
        $('h2', section).textContent = all.length && !personal ? 'Example players' : 'Saved players';
        list.toggleAttribute('data-personal', personal);
        edit.hidden = !all.length;
        edit.textContent = editing ? 'Done' : 'Edit';
        edit.setAttribute('aria-pressed', String(editing));
        const missing = missingOldPlayers();
        const missingLine = missing ? html`<div class="row saved-failed"><p class="small muted">${plural(missing, 'player')} saved on the old version of this site ${missing === 1 ? 'is' : 'are'} not in this list yet.</p><button class="btn" type="button" data-migrate>Add</button></div>` : '';
        const stranded = strandedOldPlayers();
        const strandedLine = stranded.length ? html`<div class="notice" data-stranded><strong>${plural(stranded.length, 'player')} could not be moved</strong><p>${stranded.length === 1 ? 'This player was' : 'These players were'} saved on the old site with a custom Steam link, which this version cannot look up: ${stranded.join(', ')}. Search for the Steam name to save them again.</p><div class="row"><button class="btn" type="button" data-find>${icon('search')}Search</button><button class="btn btn-quiet" type="button" data-dismiss>Dismiss</button></div></div>` : '';
        if (!all.length) {
            render(list, missing ? missingLine : stranded.length ? strandedLine : html`<div class="notice"><strong>No saved players</strong><p>Search for a Steam name, open the profile and save it. Their latest matches then show up here.</p><button class="btn" type="button" data-find>${icon('search')}Search</button></div>`);
            return;
        }
        const failed = [...histories.values()].some((history) => history.error);
        keepFocus(list, () => render(list, html`<ul class="list">${all.map(({ player, gone }) => html`<li class="saved-row" data-id="${player.accountId}">${gone
            ? html`<span class="grow truncate muted">${shownName(player.label, player.accountId)} removed</span><button class="btn" type="button" data-undo="${player.accountId}" data-key="undo-${player.accountId}" aria-label="Undo removing ${shownName(player.label, player.accountId)}">Undo</button>`
            : savedRow(player, histories.get(player.accountId), editing)}</li>`)}</ul>
            ${failed ? html`<div class="row saved-failed"><p class="small muted">Some matches did not load.</p><button class="btn" type="button" data-retry>Try again</button></div>` : ''}${missingLine}${strandedLine}`));
    }

    // Several changes can arrive together; one redraw covers them all.
    function drawSoon() {
        if (queued) return;
        queued = true;
        queueMicrotask(() => { queued = false; if (!signal.aborted) draw(); });
    }

    function drawRow(accountId) {
        const row = rowOf(accountId);
        const player = savedPlayers().find((p) => p.accountId === accountId);
        if (!row || !player) return;
        keepFocus(row, () => render(row, savedRow(player, histories.get(accountId), editing)));
    }

    async function setHistory(accountId, matches) {
        const failed = histories.get(accountId)?.error;
        histories.set(accountId, { matches });
        // The line about failed players is below the list, so it needs more than the row.
        if (failed) draw(); else drawRow(accountId);
        const lastHero = matches[0]?.heroId;
        if (!lastHero || !hero(lastHero).unknown) return;
        await ensureHeroes([lastHero]);
        if (!signal.aborted) drawRow(accountId);
    }

    /** Shows what is stored, then fetches players who have nothing stored. The background sync covers the rest. */
    async function fill() {
        const waiting = [];
        await Promise.all(savedPlayers().filter((p) => !histories.get(p.accountId)?.matches).map(async (player) => {
            const saved = await store.get(`history:${player.accountId}`);
            if (signal.aborted) return;
            if (saved) setHistory(player.accountId, saved.data); else waiting.push(player);
        }));
        const worker = async () => {
            while (waiting.length && !signal.aborted) {
                const player = waiting.shift();
                try {
                    const { data } = await syncPlayer(player);
                    if (!signal.aborted) setHistory(player.accountId, data);
                } catch (error) {
                    if (signal.aborted) return;
                    histories.set(player.accountId, { error });
                    draw();
                }
            }
        };
        await Promise.all(Array.from({ length: LOAD_AT_ONCE }, worker));
    }

    const say = (text) => { $('[data-live]', section).textContent = text; };

    on(section, 'click', '[data-edit]', () => {
        editing = !editing;
        removed = [];
        draw();
    });
    on(section, 'click', '[data-find]', () => search.focus());
    on(section, 'click', '[data-retry]', () => {
        histories.forEach((history, accountId) => { if (history.error) histories.delete(accountId); });
        draw();
        fill();
    });
    on(section, 'click', '[data-dismiss]', () => { dismissStranded(); draw(); edit.focus({ preventScroll: true }); });
    on(section, 'click', '[data-migrate]', async (event, button) => {
        button.disabled = true;
        await moveOldPlayers();
        if (signal.aborted) return;
        draw();
        $('[data-migrate]', section)?.focus({ preventScroll: true });
        if (missingOldPlayers()) toast(savedPlayers().length >= LIMIT ? `Your list is full. It holds ${LIMIT} players, so remove one first.` : 'Steam did not answer. Try again in a moment.');
    });
    on(section, 'click', '[data-remove]', (event, button) => {
        const accountId = Number(button.dataset.remove);
        const all = entries();
        const index = all.findIndex(({ player }) => player.accountId === accountId);
        if (index < 0) return;
        const { player } = all[index];
        removed.push({ player, index });
        removePlayer(accountId);
        draw();
        $('[data-undo]', rowOf(accountId)).focus({ preventScroll: true });
        say(`${shownName(player.label, accountId)} removed`);
    });
    on(section, 'click', '[data-undo]', (event, button) => {
        const accountId = Number(button.dataset.undo);
        const all = entries();
        const index = all.findIndex(({ player }) => player.accountId === accountId);
        if (index < 0) return;
        const { player } = all[index];
        savePlayer(player, all.slice(0, index).filter(({ gone }) => !gone).length);
        // Steam may have answered while this player was off the list. Reuse the cached profiles.
        if (!player.avatar) refreshProfiles().catch(() => { /* keep the initials */ });
        draw();
        $('[data-remove]', rowOf(accountId))?.focus({ preventScroll: true });
        say(`${shownName(player.label, accountId)} is back on the list`);
    });

    const stop = onPlayers((event) => {
        if (event.type === 'changed') { drawSoon(); fill(); return; }
        const { accountId } = event.player;
        store.get(`history:${accountId}`).then((record) => { if (record && !signal.aborted) setHistory(accountId, record.data); });
    });
    const clock = setInterval(() => $$('[data-ago]', list).forEach((element) => { element.textContent = timeAgo(Number(element.dataset.ago)); }), 60_000);

    draw();
    fill();
    return () => { stop(); clearInterval(clock); };
}

/* ---------- Heroes ---------- */

async function showTopHeroes(section, signal) {
    const draw = ({ data }) => {
        const top = data
            .filter((row) => row.matches >= TOP_HERO_MATCHES && !hero(row.hero_id).unknown)
            .map((row) => ({ heroId: row.hero_id, matches: row.matches, rate: row.wins / row.matches }))
            .sort((a, b) => b.rate - a.rate)
            .slice(0, TOP_HEROES);
        section.hidden = !top.length;
        render(section, html`<div class="section-head"><h2>Winning heroes this week</h2></div>
            <ul class="list">${top.map(({ heroId, matches, rate }) => html`<li><a class="list-row" href="#/matchups/${heroId}?days=7">
                ${heroIcon(heroId)}<span class="grow stack-tight"><strong class="truncate">${hero(heroId).name}</strong><span class="meta">${num(matches)} matches</span></span>
                <span class="mono">${pct(rate)}</span>${icon('chevron')}
            </a></li>`)}</ul>
            <p class="small muted">Highest win rates over the last 7 days, all ranks. Open a hero to see its matchups.</p>`);
    };
    try {
        const result = await getHeroStats({ days: 7 }, { signal, onUpdate: draw });
        if (!signal.aborted) draw(result);
    } catch {
        if (!signal.aborted) section.hidden = true;
    }
}

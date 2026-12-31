/** One match: the result, the AI review, both teams, and how the match went. */
import { $, download, emptyBox, errorBox, fold, html, loadStyles, on, render, skeleton, toast } from '../core/ui.js';
import { ensureHeroes, ensureItems, hero, item, rank } from '../core/assets.js';
import { getMatch } from '../core/deadlock.js';
import { readMetadata } from '../core/match-record.js';
import { gatherMatch, GATHER_STEPS } from '../core/gather.js';
import { savedPlayers } from '../core/players.js';
import { go, keptHeight, replaceQuery, updateState } from '../core/router.js';
import { headline, isBrawl, withFocus } from '../match/words.js';
import { patch } from '../match/patch.js';
import { isGraded, loadPast } from '../match/grades.js';
import { mountLeadChart } from '../match/lead-chart.js';
import { mountMovement } from '../match/movement.js';
import { mountReplay } from '../match/replay.js';
import { resultView } from '../match/result.js';
import { isSortKey, scoreboardView, teamOrder } from '../match/scoreboard.js';
import { beforeView, dataView, failedView, killsView, lanesView, timelineView } from '../match/story.js';

const EXAMPLE_ID = '159225071';
/** After this long the page says why it is still loading. */
const SLOW_MS = 4000;

const lookup = { hero, item, rank };
const wideScreen = matchMedia('(min-width: 860px)');

function parseMatchId(text) {
    const digits = String(text ?? '').trim();
    return /^\d{1,15}$/.test(digits) && Number(digits) > 0 ? Number(digits) : null;
}

export const title = ({ params }) => (parseMatchId(params[0]) ? `Match ${params[0]}` : 'Match');

export async function mount(root, { params, query, signal }) {
    await Promise.all([loadStyles('match'), loadStyles('movement')]);
    if (signal.aborted) return undefined;
    bindIdForm(root);
    const matchId = parseMatchId(params[0]);
    if (matchId) return showMatch(root, matchId, query, signal);
    render(root, html`<div class="page-head"><h1>Match breakdown</h1>
            <p>Enter a match ID to see who won and why: both teams, lanes, souls over time, objectives and who killed whom.</p></div>
        ${params[0] ? emptyBox('That is not a match ID', 'A match ID is a number, for example 159225071.') : ''}
        ${idForm()}`);
    return undefined;
}

/* ---------- Match ID form ---------- */

function idForm() {
    return html`<form class="match-form" novalidate>
        <label class="field" for="match-id">Match ID<input class="input mono" id="match-id" name="id" inputmode="numeric" autocomplete="off" maxlength="15" placeholder="${EXAMPLE_ID}" aria-describedby="match-id-help"></label>
        <button class="btn btn-primary" type="submit">Open match</button>
        <p class="small muted" id="match-id-help" role="status">You can also open a match from a player's page.</p>
    </form>`;
}

function bindIdForm(root) {
    on(root, 'submit', '.match-form', (event, form) => {
        event.preventDefault();
        const input = $('#match-id', form);
        const id = parseMatchId(input.value);
        if (id) { go(`/match/${id}`); return; }
        input.setAttribute('aria-invalid', 'true');
        $('#match-id-help', form).textContent = `A match ID is a number, for example ${EXAMPLE_ID}.`;
        input.focus();
    });
}

/* ---------- Match ---------- */

function showMatch(root, matchId, query, signal) {
    const saved = new Map(savedPlayers().filter((p) => !p.sample).map((p) => [p.accountId, p.label]));
    // Kept for the way back from a player or a matchup.
    const { open, folds, team = null, killers = null } = history.state ?? {};
    const state = {
        match: null, metadata: null, dossier: null, own: null, steps: {}, focusId: Number(query.get('focus')) || null,
        open: new Set(open), folds: new Set(folds), team, killers, sort: { key: 'souls', dir: 'descending' }
    };
    let review;
    let focusMovement;
    let replay;
    // A link can ask for the review: it opens, and the page goes to it.
    let wanted = query.get('review') === '1';
    let left = null;

    /** Everything the section renderers read. */
    function view() {
        // Until Steam names arrive, a saved player is shown under the name saved on this device.
        const named = state.steps.profiles === 'done' ? state.dossier
            : { ...state.dossier, players: state.dossier.players.map((p) => ({ ...p, name: saved.get(p.accountId) ?? p.name })) };
        const dossier = withFocus(named, state.focusId);
        const focus = dossier.players.find((p) => p.focus) ?? null;
        return { ...state, dossier, focus, saved, wide: wideScreen.matches, team: state.team ?? teamOrder({ dossier, focus })[0] };
    }

    const sections = { result: resultView, scoreboard: scoreboardView, lanes: lanesView, timeline: timelineView, kills: killsView, before: beforeView, failed: failedView, data: dataView };

    const drawn = () => Boolean($('[data-part]', root));

    function frame() {
        const brawl = isBrawl(state.dossier);
        if (brawl) state.sort.key = 'damage';
        const more = [
            ...(brawl ? [] : [['lanes', 'Lanes'], ['chart', 'Soul lead']]),
            ['timeline', 'Timeline'], ['kills', 'Who killed whom'], ['replay', 'Map replay'], ['movement', 'Movement and deaths'],
            ['before', 'Before the match'], ['data', 'Export data']
        ];
        render(root, html`<section class="section" data-part="result" data-keep-height="result"></section>
            <div class="match-review"></div>
            <section class="section" data-part="scoreboard"></section>
            <section data-part="failed"></section>
            <div class="folds">${more.map(([name, label]) => fold(name, label, html`<section class="section" data-part="${name}"></section>`, { open: state.folds.has(name) }))}</div>`);
        // The letters arrive later. Their space is kept free, so what is below does not jump.
        const result = $('[data-part="result"]', root), height = keptHeight('result');
        if (height) result.style.minHeight = `${height}px`;
        draw();
        if (!brawl) mountLeadChart($('[data-part="chart"]', root), state.dossier, { signal });
        focusMovement = mountMovement($('[data-part="movement"]', root), state.dossier, {
            signal, matchPaths: state.metadata?.matchPaths ?? null
        });
        replay = mountReplay($('[data-part="replay"]', root), state.dossier, {
            signal, readInfo: () => state.metadata && JSON.parse(state.metadata.text).match_info
        });
        mountReview();
        loadOwn().finally(() => { result.style.minHeight = ''; if (!signal.aborted) seekReview(); });
    }

    function draw() {
        if (!drawn()) return;
        const current = view();
        // Also the name under which the page is shared.
        document.title = `${headline(current.dossier, current.focus)} · Deadlock Stats`;
        for (const [name, section] of Object.entries(sections)) {
            const part = $(`[data-part="${name}"]`, root);
            if (part) patch(part, section(current));
        }
    }

    /** The focus player's earlier matches on this hero, which the letters compare with. */
    async function loadOwn() {
        const { dossier, focus } = view();
        if (!focus || !isGraded(dossier)) { state.own = null; return; }
        if (state.own?.accountId === focus.accountId && !state.own.failed) return;
        const own = { accountId: focus.accountId, hero: focus.hero };
        state.own = own;
        const show = (past) => { own.past = past; if (!signal.aborted && state.own === own) draw(); };
        try { show(await loadPast(dossier.match, focus, { signal, onPartial: show })); } catch {
            own.failed = true;
            if (!signal.aborted && state.own === own) draw();
        }
    }

    async function mountReview() {
        review?.abort();
        const mine = new AbortController();
        review = mine;
        const old = $('.match-review', root);
        const asked = wanted;
        wanted = false;
        const expanded = asked || Boolean($('details[open]', old));
        const container = document.createElement('div');
        // Space for the panel is kept free while it is built, so what is below does not jump.
        container.className = 'match-review is-loading';
        container.dataset.keepHeight = 'review';
        const height = old.offsetHeight || keptHeight('review');
        if (height) container.style.minHeight = `${height}px`;
        old.replaceWith(container);
        const accountId = view().dossier.focusId;
        try {
            const { mountAiPanel } = await import('../ai/panel.js');
            if (mine.signal.aborted) return;
            await mountAiPanel(container, {
                matchId, accountId, expanded, signal: mine.signal,
                players: state.dossier.players.filter((p) => p.accountId)
            });
        } catch (error) {
            console.error(error);
            if (!mine.signal.aborted) render(container, emptyBox('The AI review did not load', 'Reload the page to try again.'));
        }
        container.classList.remove('is-loading');
        container.style.minHeight = '';
        // Whoever comes back to this page returns to the place they left.
        if (asked && !height && !mine.signal.aborted) { left = Math.round(scrollY); seekReview(); }
    }

    /** Brings the review of a link into sight. What is above it grows later, so this runs again then, unless the reader has moved on. */
    function seekReview() {
        if (left === null || Math.abs(scrollY - left) > 2) return;
        $('.match-review', root).scrollIntoView({ block: 'start' });
        left = Math.round(scrollY);
    }
    signal.addEventListener('abort', () => review?.abort(), { once: true });

    async function gather(match) {
        for (const [step] of GATHER_STEPS) if (state.steps[step] !== 'done') state.steps[step] = 'pending';
        await ensureHeroes(match.players.map((p) => p.heroId));
        const news = unknownItems(match);
        state.steps.items = news.length ? 'pending' : undefined;
        const learning = ensureItems(news);
        const options = {
            match, lookup, signal, focusId: state.focusId,
            onStep: (step, result) => { state.steps[step] = result; if (!signal.aborted) draw(); },
            onPartial: (partial) => {
                state.dossier = partial;
                if (drawn()) draw(); else frame();
            }
        };
        state.dossier = (await gatherMatch(matchId, options)).dossier;
        await learning;
        // The dossier leaves out items it cannot name, so it is built again once they are known.
        if (news.some((id) => item(id))) state.dossier = (await gatherMatch(matchId, options)).dossier;
        if (news.length) {
            state.steps.items = 'done';
            if (!signal.aborted) draw();
        }
        return state.dossier;
    }

    async function start() {
        render(root, html`<div class="page-head"><h1>Match ${matchId}</h1><p data-progress role="status">Loading the match record.</p></div>
            ${skeleton(1, 'card')}${skeleton(7)}`);
        const slow = setTimeout(() => {
            const progress = $('[data-progress]', root);
            if (progress) progress.textContent = 'Still loading. Match records are large, and looking up a match that is not collected yet can take a minute.';
        }, SLOW_MS);
        signal.addEventListener('abort', () => clearTimeout(slow), { once: true });
        try {
            state.match = (await getMatch(matchId, { signal })).data;
            if (!signal.aborted) state.metadata = await readMetadata(state.match.archive);
        } catch (error) {
            if (!signal.aborted) showFailure(error);
            return;
        } finally { clearTimeout(slow); }
        if (signal.aborted) return;
        gatherRest();
    }

    function gatherRest() {
        gather(state.match).catch((error) => {
            if (signal.aborted) return;
            console.error(error);
            showFailure(error);
        });
    }

    function showFailure(error) {
        const again = html`<button class="btn" type="button" data-reload>Try again</button>`;
        // Only the match request says something about the match. A record without players counts as missing.
        const kind = state.match ? 'ours' : error.name === 'ApiError' ? error.kind : 'missing';
        let notice = errorBox(error, { title: 'The match did not load' });
        if (kind === 'limited') {
            // Stored matches are practically unlimited. Others are fetched from Steam under an hourly limit shared by all API users.
            notice = emptyBox('This match cannot be looked up right now', 'It is not collected yet, and the Deadlock API can only fetch a limited number of new matches per hour. Try again later.', again);
        } else if (kind === 'missing' || (!state.match && error.status === 503)) {
            // The API answers 503 as well as 404 for matches it does not have.
            notice = emptyBox('There is no record of this match', 'It may be too old, or not collected yet. Check the number, or try again later if the match just ended.', again);
        }
        render(root, html`<div class="page-head"><h1>Match ${matchId}</h1></div>${notice}${idForm()}`);
    }

    async function setFocus(accountId, fromReview = false) {
        if ($('.match-review[data-generating]', root)) {
            toast('Wait for the review to finish before changing players.');
            return;
        }
        state.focusId = accountId;
        state.team = null;
        state.killers = null;
        replaceQuery({ focus: accountId });
        change();
        loadOwn();
        focusMovement?.(accountId);
        replay?.follow(state.dossier.players.find((p) => accountId && p.accountId === accountId)?.slot ?? null);
        const ready = mountReview();
        if (fromReview) {
            await ready;
            if (!signal.aborted && state.focusId === accountId) $('.match-review [data-review-focus]', root)?.focus();
            return;
        }
        window.scrollTo(0, 0);
        $('h1', root).focus({ preventScroll: true });
    }

    function change() {
        updateState({ open: [...state.open], folds: [...state.folds], team: state.team, killers: state.killers });
        draw();
    }
    const toggle = (slot) => { if (!state.open.delete(slot)) state.open.add(slot); change(); };

    on(root, 'click', '[data-focus]', (event, button) => setFocus(Number(button.dataset.focus) || null));
    on(root, 'change', '[data-review-focus]', (_, select) => setFocus(Number(select.value) || null, true), { signal });
    on(root, 'click', '[data-open]', (event, row) => toggle(Number(row.dataset.open)));
    on(root, 'click', '[data-seg="team"]', (event, button) => { state.team = Number(button.dataset.value); change(); });
    on(root, 'click', '[data-seg="killers"]', (event, button) => { state.killers = Number(button.dataset.value); change(); });
    on(root, 'click', '[data-sort]', (event, button) => {
        const { sort: key } = button.dataset;
        if (!isSortKey(key)) return;
        const [first, second] = key === 'player' ? ['ascending', 'descending'] : ['descending', 'ascending'];
        state.sort = { key, dir: state.sort.key === key && state.sort.dir === first ? second : first };
        draw();
    });
    on(root, 'click', '[data-export]', () => download(`deadlock-match-${matchId}.json`, JSON.stringify(withFocus(state.dossier, state.focusId), null, 2)));
    on(root, 'click', '[data-export-raw]', () => {
        if (state.metadata) download(`deadlock-match-${matchId}-metadata.json`, state.metadata.text);
    });
    on(root, 'click', '[data-reload], [data-retry]', () => {
        if (!drawn()) { start(); return; }
        gatherRest();
        draw();
    });
    wideScreen.addEventListener('change', draw, { signal });

    // toggle does not bubble, so it is caught on the way down.
    root.addEventListener('toggle', ({ target }) => {
        const { fold: name } = target.dataset;
        if (!name) return;
        if (target.open) state.folds.add(name); else state.folds.delete(name);
        updateState({ folds: [...state.folds] });
    }, { capture: true, signal });

    start();
}

/** Purchases that are neither in the item snapshot nor abilities of the hero. */
function unknownItems(match) {
    return [...new Set(match.players.flatMap((p) => {
        const abilities = new Set((hero(p.heroId).abilities ?? []).map((a) => a.id));
        return p.purchases.map((i) => i.id).filter((id) => !abilities.has(id) && !item(id));
    }))];
}

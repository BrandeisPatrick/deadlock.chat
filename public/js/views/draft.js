/**
 * #/draft?a=1,2,3&b=4,5,6 : a is the user's team, b the enemy team (hero ids).
 * Other screens may link here with both teams, days and rank set.
 */
import { $, errorBox, html, loadStyles, on, openSheet, pickHero, render, shareLinkOrCopy, skeleton, toast } from '../core/ui.js';
import { ensureHeroes, hero, heroList } from '../core/assets.js';
import { getCounters, getHeroStats, getMatch, getSynergy } from '../core/deadlock.js';
import { savedPlayers } from '../core/players.js';
import { replaceQuery } from '../core/router.js';
import { pct } from '../lib/format.js';
import { createDataSet, drawStatus, followStatus } from '../matchups/dataset.js';
import { redraw } from '../matchups/dom.js';
import { TEAM_SIZE, estimate, matchupGrid, partFailed, thinNotice, suggestions, teamSlots, threatList } from '../matchups/draft-parts.js';
import { filterSelects, linkTo, onFilters, readFilters } from '../matchups/filters.js';
import { THIN_SAMPLE, typicalSample } from '../matchups/insight.js';
import { createDraftModel } from '../lib/stats.js';

export const title = 'Draft';

const SOURCES = ['heroStats', 'counters', 'synergy'];

/** Hero ids in ?a= and ?b=. A hero can be picked once per match, so repeats are dropped. */
function teamsIn(query) {
    const taken = new Set();
    const [a, b] = ['a', 'b'].map((side) => (query.get(side) ?? '').split(',').map(Number)
        .filter((id) => Number.isSafeInteger(id) && id > 0 && !taken.has(id) && taken.add(id))
        .slice(0, TEAM_SIZE));
    return { a, b };
}

export async function mount(root, { query, signal }) {
    const wanted = teamsIn(query);
    await Promise.all([loadStyles('matchups'), loadStyles('draft'), ensureHeroes([...wanted.a, ...wanted.b])]);
    if (signal.aborted) return undefined;

    const known = (id) => !hero(id).unknown;
    let teams = { a: wanted.a.filter(known), b: wanted.b.filter(known) };
    let filters = readFilters(query);
    // Which team "Next pick" is for. null: yours, until it is full.
    let side = null;
    const isFull = (team) => teams[team].length >= TEAM_SIZE;
    const sideNow = () => side ?? (isFull('a') && !isFull('b') ? 'b' : 'a');

    render(root, html`
        <div class="draft-board">
            <h1 class="sr-only">Draft</h1>
            <div class="draft-teams" data-teams></div>
            <div class="draft-tools"><div class="draft-actions">
                <button class="btn" type="button" data-swap>Swap</button>
                <button class="btn" type="button" data-clear>Clear</button>
                <button class="btn" type="button" data-share>Share</button>
                <button class="btn" type="button" data-load>Load match</button>
            </div><div class="mu-controls">${filterSelects(filters)}</div></div>
            <p class="mu-status" data-status></p>
        </div>
        <p class="sr-only" role="status" data-announce></p>
        <div class="mu-body draft-body" data-body>
            <section class="section" data-estimate></section>
            <section class="section draft-suggestions" data-suggestions></section>
            <section class="section" data-threats></section>
            <section class="section draft-matchups" data-grid></section>
        </div>`);

    const part = (selector) => $(selector, root);
    const set = createDataSet({ heroStats: getHeroStats, counters: getCounters, synergy: getSynergy }, { signal, onChange: draw });

    let modelInputs = [];
    let model = null;
    /** Rebuilt only when a data set changes, not on every pick. */
    function currentModel() {
        const inputs = SOURCES.map((name) => set.data(name));
        const [heroStats, counters, synergy] = inputs;
        // Waiting for the matchups keeps the suggestions from changing places under the user's finger.
        if (!heroStats || !(counters || set.error('counters'))) { modelInputs = []; model = null; return null; }
        if (inputs.some((input, i) => input !== modelInputs[i])) {
            modelInputs = inputs;
            model = createDraftModel({ heroStats, counters, synergy });
        }
        return model;
    }

    function draw() {
        const error = set.error('heroStats');
        drawStatus(part('[data-status]'), set);
        part('[data-body]').classList.toggle('is-old', set.busy);
        part('[data-body]').setAttribute('aria-busy', String(set.busy));
        redraw(part('[data-teams]'), html`${teamSlots('a', 'Your team', teams.a)}${teamSlots('b', 'Enemy team', teams.b)}`);
        const empty = !teams.a.length && !teams.b.length;
        part('[data-clear]').disabled = part('[data-swap]').disabled = part('[data-share]').disabled = empty;
        if (error) {
            redraw(part('[data-estimate]'), errorBox(error, { title: 'Hero numbers did not load' }));
            ['[data-threats]', '[data-suggestions]', '[data-grid]'].forEach((selector) => render(part(selector), ''));
            return;
        }
        const now = currentModel();
        const view = { model: now, yours: teams.a, enemies: teams.b, playable: heroList().map((h) => h.id), side: sideNow() };
        const sample = typicalSample(set.data('counters'));
        redraw(part('[data-estimate]'), now || empty
            ? html`${estimate({
                ...view,
                missing: SOURCES.filter((name) => set.error(name)),
                pending: SOURCES.filter((name) => !set.data(name) && !set.error(name)),
                unrated: now ? [...teams.a, ...teams.b].filter((id) => !now.rates.has(id)) : []
            })}${set.error('counters') ? partFailed('Matchup') : ''}${set.error('synergy') ? partFailed('Teamwork') : ''}${sample && sample < THIN_SAMPLE ? thinNotice(sample) : ''}`
            : html`<h2>Your chance to win</h2>${skeleton(3)}`);
        redraw(part('[data-threats]'), threatList(view));
        redraw(part('[data-suggestions]'), teams.a.length + teams.b.length < TEAM_SIZE * 2 ? suggestions(view) : '');
        redraw(part('[data-grid]'), matchupGrid({ ...view, linkTo: (path) => linkTo(path, set.filters) }));
    }

    const teamQuery = () => ({ a: teams.a.join(','), b: teams.b.join(',') });

    function setTeams(next) {
        teams = next;
        if (side && isFull(side)) side = null;
        replaceQuery(teamQuery());
        draw();
        if (model) part('[data-announce]').textContent = `Your chance to win is ${pct(model.predict(teams.a, teams.b).chance)}.`;
    }

    async function pickFor(button) {
        const team = button.dataset.slot;
        const current = Number(button.dataset.hero) || null;
        const id = await pickHero({
            title: current ? `Change ${hero(current).name}` : `Add to ${team === 'a' ? 'your team' : 'the enemy team'}`,
            exclude: [...teams.a, ...teams.b],
            allowNone: current ? 'Remove' : ''
        });
        if (id === null || signal.aborted) return;
        const list = current
            ? teams[team].flatMap((other) => (other !== current ? [other] : id ? [id] : []))
            : [...teams[team], id];
        setTeams({ ...teams, [team]: list });
    }

    function loadFromMatch() {
        // The heroes go into the address, so they wait until the sheet has left it.
        let loaded = () => {};
        const { body, close } = openSheet('Load from a match', html`<form class="section" data-match>
            <label class="field">Match id<input class="input" name="match" inputmode="numeric" autocomplete="off" placeholder="159225071" required></label>
            <p class="muted small">If one of your saved players was in the match, their team becomes your side. Otherwise Team 1 does.</p>
            <p class="draft-error" role="alert" data-error></p>
            <button class="btn btn-primary btn-block" type="submit">Load heroes</button></form>`, { onClose: () => { if (!signal.aborted) loaded(); } });
        on(body, 'submit', '[data-match]', async (event, form) => {
            event.preventDefault();
            const matchId = form.elements.match.value.match(/\d+/)?.[0];
            const submit = $('[type="submit"]', form);
            const fail = (message) => { $('[data-error]', form).textContent = message; submit.disabled = false; submit.textContent = 'Load heroes'; };
            if (!matchId) { fail('Enter the number of the match, for example 159225071.'); return; }
            submit.disabled = true;
            submit.textContent = 'Loading';
            try {
                const { data: match } = await getMatch(matchId, { signal });
                await ensureHeroes(match.players.map((p) => p.heroId));
                if (signal.aborted) return;
                const saved = new Map(savedPlayers().map((p) => [p.accountId, p.label]));
                const you = match.players.find((p) => saved.has(p.accountId));
                const mine = you?.team ?? 0;
                const heroesOf = (team) => match.players.filter((p) => p.team === team).map((p) => p.heroId).slice(0, TEAM_SIZE);
                loaded = () => {
                    setTeams({ a: heroesOf(mine), b: heroesOf(1 - mine) });
                    toast(`${you ? `${saved.get(you.accountId)}'s team` : 'Team 1'} is your side.${match.gameMode === 1 ? '' : ' The numbers are for standard matches.'}`);
                };
                close();
            } catch (error) {
                if (!signal.aborted) fail(error?.kind === 'missing' ? 'There is no match with that id.' : error?.name === 'ApiError' ? error.message : 'This match has no player data.');
            }
        });
    }

    const load = () => set.show(filters, SOURCES);

    onFilters(root, (next) => { filters = next; load(); });
    on(root, 'click', '[data-slot]', (event, button) => pickFor(button));
    on(root, 'click', '[data-add]', (event, button) => setTeams({ ...teams, [sideNow()]: [...teams[sideNow()], Number(button.dataset.add)] }));
    on(root, 'click', '[data-seg="side"]', (event, button) => { side = button.dataset.value; draw(); });
    on(root, 'click', '[data-retry]', () => set.retry());
    on(root, 'click', '[data-swap]', () => setTeams({ a: teams.b, b: teams.a }));
    on(root, 'click', '[data-clear]', () => {
        const undo = linkTo('/draft', filters, teamQuery());
        setTeams({ a: [], b: [] });
        toast('Draft cleared', { href: undo, label: 'Undo' });
    });
    on(root, 'click', '[data-share]', () => shareLinkOrCopy('Deadlock draft', `${location.origin}${location.pathname}${linkTo('/draft', filters, teamQuery())}`));
    on(root, 'click', '[data-load]', loadFromMatch);

    load();
    return followStatus(part('[data-status]'), set);
}

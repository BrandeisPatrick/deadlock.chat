/**
 * Player search: one box for Steam names, profile links, SteamIDs and match IDs.
 *
 * An ARIA 1.2 combobox. Focus stays in the input; the arrow keys move
 * aria-activedescendant through the options. The list is in page flow on phones, so
 * the page scrolls it past the on-screen keyboard, and floats under the box on wide
 * screens. Its styles are in styles/views/home.css.
 */
import { getProfiles, getRanks, searchPlayers } from './deadlock.js';
import { canResolveVanity, resolveVanity } from './players.js';
import { go, updateState } from './router.js';
import { avatar, debounce, html, icon, loadStyles, on, rankTag, render, $, $$ } from './ui.js';
import { parseQuery, toSteamId64 } from '../lib/steam-id.js';
import { plural } from '../lib/format.js';

const RECENT_KEY = 'deadlock_recent_searches';
const RECENT_LIMIT = 6;
const WAIT_MS = 250;
const MAX_ACCOUNT_ID = 0xffffffff;
const RESULTS = 10;
const ID_CHOICE = 'Choose a match or a Steam account.';

/** A Steam name, or "Player 123" when the name is missing or has only invisible characters. */
export function shownName(name, accountId) {
    const text = String(name ?? '');
    return /[^\s\p{Cc}\p{Cf}\u115f\u1160\u2800\u3164\uffa0]/u.test(text) ? text : `Player ${accountId}`;
}

function recentPlayers() {
    try {
        const rows = JSON.parse(localStorage.getItem(RECENT_KEY));
        return (Array.isArray(rows) ? rows : []).filter((row) => Number.isInteger(row?.accountId) && row.accountId > 0).slice(0, RECENT_LIMIT);
    } catch { return []; }
}

function writeRecent(rows) {
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(rows.slice(0, RECENT_LIMIT))); } catch { /* storage full or blocked */ }
}

function forgetRecent(accountId) {
    writeRecent(recentPlayers().filter((row) => row.accountId !== accountId));
}

function rememberRecent({ accountId, name, avatar: picture }) {
    writeRecent([{ accountId, name: shownName(name, accountId).slice(0, 60), avatar: picture ?? '' }, ...recentPlayers().filter((row) => row.accountId !== accountId)]);
}

/** Brings the saved name and picture of a recent search up to date. Does nothing for other players. */
export function refreshRecent({ accountId, name, avatar: picture }) {
    const rows = recentPlayers();
    if (!rows.some((row) => row.accountId === accountId)) return;
    writeRecent(rows.map((row) => (row.accountId === accountId ? { accountId, name: shownName(name, accountId).slice(0, 60), avatar: picture ?? '' } : row)));
}

const regions = new Intl.DisplayNames(['en'], { type: 'region' });
function countryName(code) {
    try { return code ? regions.of(code) : ''; } catch { return ''; }
}

export function activity({ matches30d, country }) {
    const played = matches30d === null || matches30d === undefined ? '' : matches30d ? `${plural(matches30d, 'match', 'matches')} in 30 days` : 'No matches in 30 days';
    return [played, countryName(country)].filter(Boolean).join(' · ');
}

const playerOption = (player, meta = activity(player)) => ({ type: 'player', href: `#/player/${player.accountId}`, player, meta });
const matchOption = (matchId) => ({ type: 'match', href: `#/match/${matchId}`, matchId });

function optionRow(option, id) {
    const { player } = option;
    return html`<a class="search-option" role="option" id="${id}" href="${option.href}" tabindex="-1" aria-selected="false">
        ${player ? avatar(player.avatar, shownName(player.name, player.accountId)) : html`<span class="avatar">${icon('match')}</span>`}
        <span class="search-text">
            <span class="search-name"><strong class="truncate">${player ? shownName(player.name, player.accountId) : `Match ${option.matchId}`}</strong>${player ? html`<span data-rank="${player.accountId}"></span>` : ''}</span>
            ${player ? html`<span class="search-meta truncate">${option.meta}</span>
                <span class="search-steam-id">SteamID64 ${toSteamId64(player.accountId)}</span>` : html`<span class="search-meta">Open the match breakdown</span>`}
        </span>
    </a>`;
}

const tooShort = (name) => [...name].length < 2 && /^[\u0000-\u024f]*$/.test(name);

let mounted = 0;

/**
 * Renders the search box into container.
 *   signal     AbortSignal of the view
 *   autofocus  focus the box, only on devices with a mouse, so no keyboard pops up on a phone
 * Returns { focus }.
 */
export function mountSearch(container, { signal, autofocus = false } = {}) {
    loadStyles('home');
    mounted += 1;
    const listId = `search-list-${mounted}`;
    const optionId = (index) => `${listId}-${index}`;

    render(container, html`<form class="search" role="search" autocomplete="off">
        <div class="search-box">
            ${icon('search', 22)}
            <input class="input" type="search" role="combobox" aria-label="Steam name, profile link or match ID" placeholder="Steam name or match ID"
                aria-autocomplete="list" aria-expanded="false" aria-controls="${listId}" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
            <button class="icon-btn" type="button" data-clear aria-label="Clear search" hidden>${icon('close')}</button>
        </div>
        <div class="search-panel" hidden>
            <p class="search-status" data-status></p>
            <div class="search-results">
                <div class="search-list" id="${listId}" role="listbox" aria-label="Results"></div>
                <div class="search-forget" data-forget-list></div>
            </div>
            <div data-note></div>
        </div>
        <p class="small muted" data-recent-hint hidden>Open the search box for recent players.</p>
        <p class="sr-only" role="status" data-live></p>
    </form>`);

    const form = $('form', container);
    const input = $('input', form);
    const clear = $('[data-clear]', form);
    const panel = $('.search-panel', form);
    const list = $('[role="listbox"]', form);
    const hint = $('[data-recent-hint]', form);
    hint.hidden = !autofocus || !recentPlayers().length;

    // kind: 'recent' | 'fixed' (offered without a request) | 'names' (from the name search)
    let shown = { kind: 'recent', options: [] };
    let active = -1;
    let turn = 0;
    let searching = false;
    let queued = false;
    let openFirst = false;
    let returning = false;
    let dismissed = false;

    function setOpen(open) {
        panel.hidden = !open;
        hint.hidden = !autofocus || open || Boolean(input.value) || !recentPlayers().length;
        input.setAttribute('aria-expanded', String(open && shown.options.length > 0));
        if (!open) setActive(-1);
    }

    function setActive(index) {
        active = index;
        $$('[role="option"]', list).forEach((element, i) => element.setAttribute('aria-selected', String(i === index)));
        if (index < 0) input.removeAttribute('aria-activedescendant');
        else {
            input.setAttribute('aria-activedescendant', optionId(index));
            list.children[index].scrollIntoView({ block: 'nearest' });
        }
    }

    function show({ kind = 'fixed', options = [], status = '', note = '' }) {
        const chosen = shown.options[active]?.href;
        shown = { kind, options };
        list.classList.toggle('search-ambiguous', kind === 'names' && hasNamesakes(options));
        render($('[data-status]', form), status);
        render(list, options.map((option, index) => optionRow(option, optionId(index))));
        list.hidden = !options.length;
        render($('[data-forget-list]', form), kind === 'recent'
            ? options.map(({ player }) => html`<button class="icon-btn" type="button" data-forget="${player.accountId}" aria-label="Remove ${shownName(player.name, player.accountId)} from recent searches">${icon('close')}</button>`)
            : '');
        render($('[data-note]', form), note);
        $('[data-live]', form).textContent = kind === 'recent' ? '' : status;
        // A list that was closed while its request was running stays closed.
        setOpen(!dismissed && Boolean(options.length || status || note));
        setActive(panel.hidden ? -1 : options.findIndex((option) => option.href === chosen));
    }

    function dismiss() {
        dismissed = true;
        setOpen(false);
    }

    function showRecent() {
        const options = recentPlayers().map((player) => playerOption(player, ''));
        show({ kind: 'recent', options, status: options.length ? 'Recent searches' : '' });
    }

    const noteBox = (title, text) => html`<div class="search-note"><strong>${title}</strong>${text ? html`<p>${text}</p>` : ''}</div>`;
    const failure = (error, options = []) => ({
        options,
        status: '',
        note: html`<div class="search-note" role="alert"><strong>The search did not work</strong><p>${error?.name === 'ApiError' ? error.message : navigator.onLine ? 'Something went wrong. Try again in a moment.' : 'You are offline.'}</p><button class="btn" type="button" data-again>Try again</button></div>`
    });

    function hasNamesakes(options) {
        if (parseQuery(input.value).type !== 'name') return false;
        const name = input.value.trim().toLowerCase();
        return options.filter(({ player }) => player?.name?.trim().toLowerCase() === name).length > 1;
    }

    function foundText(options, fixed) {
        if (fixed.length > 1) return ID_CHOICE;
        if (hasNamesakes(options)) return 'Several players use this name. Their SteamID64 tells them apart.';
        const found = options.length - fixed.length;
        return found >= RESULTS ? `First ${found} players. Type more to narrow it down.` : found ? `${plural(found, 'player')} found` : '';
    }

    // Enter may submit while the response is still pending. Never guess between namesakes.
    function submitFirst() {
        const unclear = (shown.options.some((o) => o.type === 'match') && shown.options.some((o) => o.type === 'player')) || (shown.kind === 'names' && hasNamesakes(shown.options));
        if (!unclear) { choose(0); return; }
        reveal();
        // On a phone the list is behind the keyboard.
        if (matchMedia('(pointer: coarse)').matches) input.blur();
    }

    /** Replaces the stand-in ranks with the players' own. The list works without them. */
    async function fillRanks(options, current) {
        const ids = options.filter((option) => option.player).map((option) => option.player.accountId);
        if (!ids.length) return;
        const fill = ({ data }) => {
            if (!current()) return;
            data.forEach(({ accountId, badge }) => {
                const slot = $(`[data-rank="${accountId}"]`, list);
                if (slot) render(slot, rankTag(badge));
            });
        };
        fill(await getRanks(ids, { signal, onUpdate: fill }));
    }

    /**
     * Brings names on screen up to date. Rows keep their places and their elements, because a finger may be
     * on its way to one; players who were not in the list yet go to the end.
     */
    function updateNames(data, fixed, current) {
        const before = shown.options.length;
        const offered = new Set(fixed.map((option) => option.player?.accountId));
        for (const player of data) {
            if (offered.has(player.accountId)) continue;
            const option = playerOption(player);
            const index = shown.options.findIndex((o) => o.player?.accountId === player.accountId);
            if (index >= 0) {
                shown.options[index] = option;
                const row = list.children[index];
                $('.search-name strong', row).textContent = shownName(player.name, player.accountId);
                const meta = $('.search-meta', row);
                if (meta) meta.textContent = option.meta;
            } else {
                const holder = document.createElement('div');
                render(holder, optionRow(option, optionId(shown.options.length)));
                shown.options.push(option);
                list.append(holder.firstElementChild);
            }
        }
        list.classList.toggle('search-ambiguous', hasNamesakes(shown.options));
        const status = foundText(shown.options, fixed);
        render($('[data-status]', form), status);
        $('[data-live]', form).textContent = status;
        if (shown.options.length === before) return;
        fillRanks(shown.options, current).catch(() => { /* the stand-in ranks stay */ });
    }

    async function findNames(name, fixed, current) {
        const draw = ({ data }) => {
            if (!current()) return;
            const offered = new Set(fixed.map((option) => option.player?.accountId));
            const options = [...fixed, ...data.filter((player) => !offered.has(player.accountId)).map((player) => playerOption(player))];
            const status = foundText(options, fixed);
            if (options.length) show({ kind: 'names', options, status });
            else show({ note: noteBox(html`No player found for <bdi>${name}</bdi>`, 'Check the spelling, or paste a link to the Steam profile instead.') });
            fillRanks(options, current).catch(() => { /* the stand-in ranks stay */ });
        };
        draw(await searchPlayers(name, { limit: RESULTS, signal, onUpdate: ({ data }) => { if (current() && shown.kind === 'names') updateNames(data, fixed, current); } }));
    }

    /** Offers one account at once and adds its name and picture when they arrive. */
    async function offerAccount(accountId, alternatives, current) {
        const draw = (profile, meta) => {
            const options = [playerOption({ accountId, ...profile }, meta), ...alternatives];
            show({ options, status: alternatives.length ? ID_CHOICE : '' });
            return options;
        };
        let options = draw({}, 'Looking up the name');
        const name = ({ data: [profile] }) => {
            if (!current()) return;
            options = draw(profile ?? {}, profile ? `Account ID ${accountId}` : 'No Steam profile on record for this ID');
            fillRanks(options, current).catch(() => {});
        };
        try {
            // Not updated later when more results follow: they are on screen by then.
            name(await getProfiles([accountId], { signal, onUpdate: alternatives.length ? undefined : name }));
        } catch {
            if (current()) options = draw({}, `Account ID ${accountId}`);
        }
        return options;
    }

    async function run() {
        later.cancel();
        queued = false;
        const parsed = parseQuery(input.value);
        const mine = (turn += 1);
        const current = () => mine === turn && !signal?.aborted;
        let fixed = [];
        searching = true;
        try {
            if (parsed.type === 'account') await offerAccount(parsed.accountId, [], current);
            else if (parsed.type === 'vanity') {
                if (!canResolveVanity) {
                    show({ note: noteBox('Custom Steam links need a lookup server', 'Search by Steam name or paste a numeric Steam profile link instead.') });
                    return;
                }
                const accountId = await resolveVanity(parsed.vanity);
                if (!current()) return;
                if (accountId) await offerAccount(accountId, [], current);
                else show({ note: noteBox('No Steam profile uses that link', 'Check the address, or search for the Steam name.') });
            } else if (parsed.type === 'number') {
                fixed = [matchOption(parsed.number)];
                if (parsed.number <= MAX_ACCOUNT_ID) fixed = await offerAccount(parsed.number, fixed, current);
                if (current()) await findNames(String(parsed.number), fixed, current);
            } else await findNames(parsed.name, [], current);
        } catch (error) {
            if (current()) show(failure(error, fixed));
        } finally {
            if (current()) {
                searching = false;
                if (openFirst) submitFirst();
                openFirst = false;
            }
        }
    }
    const later = debounce(run, WAIT_MS);

    function onInput() {
        later.cancel();
        turn += 1;
        searching = false;
        queued = false;
        openFirst = false;
        dismissed = false;
        active = -1;
        clear.hidden = !input.value;
        const parsed = parseQuery(input.value);
        if (parsed.type === 'empty') return showRecent();
        if (parsed.type === 'name' && tooShort(parsed.name)) return show({ status: 'Type at least 2 characters' });
        if (parsed.type === 'account') return void run();
        searching = true;
        queued = true;
        if (parsed.type === 'number') {
            const options = [matchOption(parsed.number)];
            if (parsed.number <= MAX_ACCOUNT_ID) options.unshift(playerOption({ accountId: parsed.number }, `Account ID ${parsed.number}`));
            show({ options, status: options.length > 1 ? ID_CHOICE : '' });
        } else {
            // The previous results stay up while the next ones load, so the list does not flash.
            const keep = shown.kind === 'names' ? shown.options : [];
            if (keep.length && !panel.hidden) render($('[data-status]', form), 'Searching');
            else show({ kind: 'names', options: keep, status: 'Searching' });
            render($('[data-note]', form), '');
        }
        later();
    }

    /** Back from the wrong player finds the search as it was. */
    function remember(option) {
        if (option?.player) rememberRecent(option.player);
        updateState({ search: input.value });
    }

    function choose(index) {
        const option = shown.options[index];
        if (!option) return;
        remember(option);
        finish();
        go(option.href);
    }

    /** Resets the box, for screens that stay open after a choice. */
    function finish() {
        turn += 1;
        later.cancel();
        input.value = '';
        clear.hidden = true;
        shown = { kind: 'recent', options: [] };
        setOpen(false);
    }

    function reveal() {
        if (!panel.hidden) return;
        dismissed = false;
        if (!input.value.trim()) showRecent();
        else if (shown.options.length || panel.textContent.trim()) setOpen(true);
        else onInput();
    }

    input.addEventListener('input', onInput);
    input.addEventListener('click', reveal);
    input.addEventListener('focus', () => { if (returning) returning = false; else reveal(); });
    // Coming back to the browser tab focuses the box again; that should not pop the list open.
    input.addEventListener('blur', () => { returning = document.activeElement === input; });
    input.addEventListener('keydown', (event) => {
        if (event.isComposing) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            if (panel.hidden && input.value) { input.value = ''; onInput(); }
            dismiss();
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            reveal();
            const { length } = shown.options;
            if (!length) return;
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setActive(active < 0 ? (step > 0 ? 0 : length - 1) : (active + step + length) % length);
        }
    });
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (active >= 0) choose(active);
        else if (!input.value.trim()) return;
        else if (searching && shown.kind !== 'fixed') {
            openFirst = true;
            if (queued) run();
        } else if (shown.options.length) submitFirst();
        else onInput();
    });

    // Keeps focus, and with it the phone keyboard, in the input while the list is used.
    panel.addEventListener('mousedown', (event) => event.preventDefault());
    on(list, 'click', '[role="option"]', (event, target) => {
        const option = shown.options[[...list.children].indexOf(target)];
        remember(option);
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey) finish();
    });
    on(form, 'click', '[data-forget]', (event, button) => {
        const focused = document.activeElement === button;
        forgetRecent(Number(button.dataset.forget));
        showRecent();
        if (focused) input.focus({ preventScroll: true });
    });
    on(form, 'click', '[data-again]', (event, button) => {
        if (document.activeElement === button) input.focus({ preventScroll: true });
        show({ kind: 'names', status: 'Searching' });
        run();
    });
    clear.addEventListener('click', () => { input.value = ''; onInput(); input.focus({ preventScroll: true }); });

    const inFlow = () => getComputedStyle(panel).position === 'static';
    document.addEventListener('click', (event) => {
        // composedPath, because a click on a button in the list may already have removed that button.
        if (panel.hidden || event.composedPath().includes(form)) return;
        // On a phone, results stay up while the user scrolls with the keyboard closed.
        if (inFlow() && input.value.trim()) return;
        dismiss();
    }, { signal });
    document.addEventListener('keyup', (event) => {
        if (event.key === 'Tab' && !form.contains(document.activeElement)) dismiss();
    }, { signal });
    signal?.addEventListener('abort', () => later.cancel(), { once: true });

    const before = history.state?.search;
    if (before) {
        updateState({ search: '' });
        input.value = before;
        onInput();
    }
    if (autofocus && matchMedia('(hover: hover) and (pointer: fine)').matches) {
        returning = true;
        input.focus({ preventScroll: true });
    }
    return { focus: () => input.focus() };
}

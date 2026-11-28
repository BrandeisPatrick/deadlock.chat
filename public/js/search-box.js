// Player search box with live Steam-name suggestions.
// Accepts Steam names, steamcommunity.com links (/profiles/ and /id/), SteamID64, SteamID3 and account ids.

import { searchPlayers, resolveVanity, getSaved, getRecent, removeSaved, resolveToAccount, rememberResolved } from './players.js';
import { parsePlayerQuery, debounce, esc, img, fmtInt } from './util.js';
import { toast } from './ui.js';

let uid = 0;

const SEARCH_ICON =
    '<svg class="search-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M20 20l-3.5-3.5" stroke="currentColor" stroke-width="2.5" stroke-linecap="square"/></svg>';

export function searchBoxHTML({ placeholder = 'Steam name, link or ID' } = {}) {
    const id = `player-search-${++uid}`;
    return `
        <form class="player-search" role="search" novalidate data-player-search>
            <label class="sr-only" for="${id}">Search players by Steam name, profile link or ID</label>
            <div class="search-field">
                ${SEARCH_ICON}
                <input id="${id}" name="q" type="search" placeholder="${esc(placeholder)}"
                    autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search"
                    role="combobox" aria-expanded="false" aria-controls="${id}-list" aria-autocomplete="list">
                <button type="submit" class="btn">Search</button>
            </div>
            <div class="suggestions" id="${id}-list" role="listbox" aria-label="Matching players" hidden></div>
            <p class="search-status" aria-live="polite"></p>
        </form>`;
}

function optionHTML(p, index, listId) {
    const meta = [
        p.recentMatches ? `${fmtInt(p.recentMatches)} matches / 30d` : 'No recent matches',
        `ID ${p.accountId}`,
    ].join(' · ');
    return `
        <div class="suggestion" role="option" id="${listId}-opt-${index}" data-index="${index}" aria-selected="false">
            <span class="avatar">${img(p.avatar, { alt: '', size: 40, eager: true })}</span>
            <span class="suggestion-text">
                <span class="suggestion-name">${esc(p.name)}</span>
                <span class="suggestion-meta">${esc(meta)}</span>
            </span>
        </div>`;
}

/**
 * Wire up a search form rendered by searchBoxHTML().
 * onSelect({ accountId, name?, avatar? }) is called when the user picks a player.
 */
export function bindSearchBox(form, { onSelect }) {
    const input = form.querySelector('input');
    const list = form.querySelector('.suggestions');
    const status = form.querySelector('.search-status');
    const listId = list.id;

    let results = [];
    let resultsFor = '';
    let active = -1;
    let token = 0;

    const setStatus = (text, tone = '') => {
        status.textContent = text;
        status.dataset.tone = tone;
    };

    const close = () => {
        list.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        active = -1;
    };

    const setActive = (index) => {
        const options = list.querySelectorAll('[role="option"]');
        if (!options.length) return;
        active = (index + options.length) % options.length;
        options.forEach((el, i) => el.setAttribute('aria-selected', String(i === active)));
        const current = options[active];
        input.setAttribute('aria-activedescendant', current.id);
        current.scrollIntoView({ block: 'nearest' });
    };

    const render = (players, query, heading = '') => {
        results = players;
        resultsFor = query;
        active = -1;
        if (!players.length) {
            list.innerHTML = `<p class="suggestion-empty">No Deadlock players found for “${esc(query)}”.</p>`;
        } else {
            list.innerHTML =
                (heading ? `<p class="suggestion-heading">${esc(heading)}</p>` : '') +
                players.map((p, i) => optionHTML(p, i, listId)).join('');
        }
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
    };

    const select = (player) => {
        close();
        setStatus('');
        token++; // ignore any suggestion request still in flight
        onSelect(player);
    };

    const suggest = debounce(async (query) => {
        const mine = ++token;
        try {
            const players = await searchPlayers(query, { limit: 8 });
            if (mine !== token || input.value.trim() !== query) return;
            render(players, query);
        } catch (error) {
            if (mine !== token) return;
            close();
            setStatus(error.message, 'error');
        }
    }, 250);

    input.addEventListener('input', () => {
        setStatus('');
        const value = input.value.trim();
        const parsed = parsePlayerQuery(value);
        if (parsed.kind === 'name' && value.length >= 2) {
            suggest(value);
        } else {
            suggest.cancel();
            token++;
            close();
        }
    });

    input.addEventListener('keydown', (event) => {
        const open = !list.hidden && results.length > 0;
        if (event.key === 'ArrowDown' && open) {
            event.preventDefault();
            setActive(active + 1);
        } else if (event.key === 'ArrowUp' && open) {
            event.preventDefault();
            setActive(active - 1);
        } else if (event.key === 'Enter' && open && active >= 0) {
            event.preventDefault();
            select(results[active]);
        } else if (event.key === 'Escape') {
            close();
        }
    });

    input.addEventListener('focus', () => {
        if (results.length && resultsFor === input.value.trim()) {
            list.hidden = false;
            input.setAttribute('aria-expanded', 'true');
        }
    });

    // Keep focus in the input while tapping/clicking a suggestion.
    list.addEventListener('mousedown', (event) => event.preventDefault());
    list.addEventListener('click', (event) => {
        const option = event.target.closest('[role="option"]');
        if (option) select(results[Number(option.dataset.index)]);
    });

    document.addEventListener('click', (event) => {
        if (!form.contains(event.target)) close();
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        suggest.cancel();
        const value = input.value.trim();
        const parsed = parsePlayerQuery(value);

        if (parsed.kind === 'empty') {
            setStatus('Type a Steam name, a steamcommunity.com link, or an account ID.', 'error');
            input.focus();
            return;
        }
        if (parsed.kind === 'account') {
            select({ accountId: parsed.accountId });
            return;
        }

        const mine = ++token;
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
            if (parsed.kind === 'vanity') {
                setStatus('Looking up that Steam custom URL…');
                const accountId = await resolveVanity(parsed.vanity);
                if (mine === token) select({ accountId });
                return;
            }

            setStatus('Searching Steam names…');
            const players = await searchPlayers(value, { limit: 20 });
            if (mine !== token) return;
            setStatus('');
            if (players.length === 1) {
                select(players[0]);
                return;
            }
            render(players, value, players.length ? `${players.length} players found. Pick one:` : '');
            input.blur(); // drop the on-screen keyboard so the results are visible
        } catch (error) {
            if (mine === token) setStatus(error.message, 'error');
        } finally {
            button.disabled = false;
        }
    });

    return {
        setValue(value) {
            input.value = value;
            close();
            setStatus('');
        },
        focus() {
            input.focus();
        },
    };
}

// ---------------------------------------------------------------- quick access chips (saved + recent)

function initials(name) {
    return esc(
        String(name || '?')
            .split(/\s+/)
            .map((w) => w[0] || '')
            .join('')
            .slice(0, 2)
            .toUpperCase()
    );
}

function chipHTML(p, kind) {
    const avatar = p.avatar ? img(p.avatar, { alt: '', size: 28 }) : `<span class="chip-initials">${initials(p.name)}</span>`;
    return `
        <button type="button" class="chip" data-kind="${kind}" data-id="${esc(p.id || '')}"
            data-account="${p.accountId || ''}" data-query="${esc(p.query || '')}">
            <span class="chip-avatar">${avatar}</span>
            <span class="chip-name">${esc(p.name)}</span>
            ${kind === 'saved' ? '<span class="chip-x" aria-hidden="true">×</span>' : ''}
        </button>`;
}

export function quickAccessHTML() {
    const saved = getSaved();
    const recent = getRecent().filter((r) => !saved.some((s) => s.accountId === r.accountId));
    if (!saved.length && !recent.length) return '';
    return `
        <div class="quick-access">
            ${
                saved.length
                    ? `<div class="chip-group">
                        <div class="chip-label"><span>Saved</span><button type="button" class="link-btn" data-manage aria-pressed="false">Edit</button></div>
                        <div class="chips">${saved.map((p) => chipHTML(p, 'saved')).join('')}</div>
                      </div>`
                    : ''
            }
            ${
                recent.length
                    ? `<div class="chip-group">
                        <div class="chip-label"><span>Recent</span></div>
                        <div class="chips">${recent.map((p) => chipHTML(p, 'recent')).join('')}</div>
                      </div>`
                    : ''
            }
        </div>`;
}

/**
 * Wire the chips rendered by quickAccessHTML() inside `root`.
 * onPick(accountId) when a chip is chosen; onChange() after a saved profile is removed.
 */
export function bindQuickAccess(root, { onPick, onChange }) {
    root.addEventListener('click', async (event) => {
        const manage = event.target.closest('[data-manage]');
        if (manage) {
            const box = manage.closest('.quick-access');
            const editing = box.classList.toggle('editing');
            manage.textContent = editing ? 'Done' : 'Edit';
            manage.setAttribute('aria-pressed', String(editing));
            return;
        }

        const chip = event.target.closest('.chip');
        if (!chip || chip.disabled) return;

        if (chip.dataset.kind === 'saved' && chip.closest('.quick-access.editing')) {
            removeSaved(chip.dataset.id);
            toast('Removed from saved');
            onChange?.();
            return;
        }

        const accountId = Number(chip.dataset.account);
        if (accountId) {
            onPick(accountId);
            return;
        }

        // Older saved entries may be a steamcommunity.com/id/<name> link that still needs resolving.
        chip.disabled = true;
        chip.classList.add('is-loading');
        try {
            const resolved = await resolveToAccount(chip.dataset.query);
            if (!resolved) throw new Error('That saved profile link is not valid.');
            rememberResolved(chip.dataset.id, resolved);
            onPick(resolved);
        } catch (error) {
            toast(error.message);
        } finally {
            chip.disabled = false;
            chip.classList.remove('is-loading');
        }
    });
}

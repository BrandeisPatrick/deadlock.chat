// Players: search (by Steam name, link or id), profile, stats and match history.
// Route: #player-search            -> search page
//        #player-search/<accountId> -> that player's profile (shareable)

import { searchBoxHTML, bindSearchBox, quickAccessHTML, bindQuickAccess } from '../search-box.js';
import { getProfile, getMatchHistory, getRanks, addRecent, isSaved, saveProfile, getSaved, removeSaved } from '../players.js';
import { loadHeroes, loadRanks, hero, rankInfo } from '../assets.js';
import { esc, img, fmtInt, fmtPct, fmtDec, fmtCompact, fmtDuration, timeAgo, kda, wrClass, accountIdToSteam64, PLACEHOLDER_AVATAR } from '../util.js';
import { loadingHTML, showError, emptyHTML, heroIcon, rankPill, segmented, bindSegmented, navigate, href, toast, shareLink } from '../ui.js';

const PAGE_SIZE = 20;
const MODE_LABELS = { 1: 'Unranked', 2: 'Private', 3: 'Bots', 4: 'Ranked', 7: 'Hero Labs', 8: 'Placement' };

let root;
let resultEl;
let quickEl;
let searchBox;
let token = 0;
let state = null; // { accountId, profile, matches, badge }
const prefs = { window: '20', mode: 'all', shown: PAGE_SIZE };

function isWin(m) {
    return Number(m.player_team) === Number(m.match_result);
}

function modeLabel(m) {
    if (Number(m.game_mode) === 4) return 'Street Brawl';
    return MODE_LABELS[Number(m.match_mode)] || '';
}

function filtered() {
    let list = state.matches;
    if (prefs.mode === 'ranked') list = list.filter((m) => Number(m.match_mode) === 4);
    if (prefs.mode === 'unranked') list = list.filter((m) => Number(m.match_mode) === 1);
    return prefs.window === 'all' ? list : list.slice(0, Number(prefs.window));
}

function summarize(matches) {
    const s = { n: matches.length, wins: 0, k: 0, d: 0, a: 0, nw: 0, minutes: 0, heroes: new Map() };
    for (const m of matches) {
        const win = isWin(m);
        s.wins += win ? 1 : 0;
        s.k += m.player_kills || 0;
        s.d += m.player_deaths || 0;
        s.a += m.player_assists || 0;
        s.nw += m.net_worth || 0;
        s.minutes += (m.match_duration_s || 0) / 60;
        const h = s.heroes.get(m.hero_id) || { id: m.hero_id, n: 0, wins: 0, k: 0, d: 0, a: 0 };
        h.n++;
        h.wins += win ? 1 : 0;
        h.k += m.player_kills || 0;
        h.d += m.player_deaths || 0;
        h.a += m.player_assists || 0;
        s.heroes.set(m.hero_id, h);
    }
    return s;
}

// ---------------------------------------------------------------- markup

function headerHTML() {
    const { profile, accountId, badge } = state;
    const saved = isSaved(accountId);
    const r = rankInfo(badge);
    const steamUrl = profile?.profileUrl || `https://steamcommunity.com/profiles/${accountIdToSteam64(accountId)}/`;
    return `
        <div class="profile-head card">
            <img class="profile-avatar" src="${esc(profile?.avatarFull || PLACEHOLDER_AVATAR)}" alt="" width="72" height="72" onerror="this.onerror=null;this.src='${PLACEHOLDER_AVATAR}'">
            <div class="profile-main">
                <h2 class="profile-name">${esc(profile?.name || `Player ${accountId}`)}</h2>
                <div class="profile-meta">
                    ${r ? rankPill(badge, { withImage: true }) : '<span class="rank-pill rank-none">Unranked</span>'}
                    <span class="muted mono">ID ${accountId}</span>
                </div>
                <div class="profile-actions">
                    <button type="button" class="btn btn-small ${saved ? 'btn-accent' : 'btn-ghost'}" data-action="save" aria-pressed="${saved}">${saved ? '★ Saved' : '☆ Save'}</button>
                    <button type="button" class="btn btn-small btn-ghost" data-action="share">Share</button>
                    <a class="btn btn-small btn-ghost" href="${esc(steamUrl)}" target="_blank" rel="noopener">Steam ↗</a>
                </div>
            </div>
        </div>`;
}

function statsHTML(list) {
    if (!list.length) return emptyHTML('No matches for this filter', 'Try a different mode or a bigger window.');
    const s = summarize(list);
    const wr = (s.wins / s.n) * 100;
    const ratio = kda(s.k, s.d, s.a);
    const spm = s.minutes > 0 ? s.nw / s.minutes : NaN;
    const form = list
        .slice(0, 10)
        .map((m) => `<span class="form-dot ${isWin(m) ? 'w' : 'l'}" title="${isWin(m) ? 'Win' : 'Loss'}">${isWin(m) ? 'W' : 'L'}</span>`)
        .join('');

    const top = [...s.heroes.values()].sort((a, b) => b.n - a.n || b.wins / b.n - a.wins / a.n).slice(0, 6);

    return `
        <div class="stat-grid">
            <div class="stat"><span class="stat-value ${wrClass(wr)}">${fmtPct(wr, 0)}</span><span class="stat-label">Win rate · ${s.wins}W ${s.n - s.wins}L</span></div>
            <div class="stat"><span class="stat-value">${fmtDec(ratio)}</span><span class="stat-label">KDA</span></div>
            <div class="stat"><span class="stat-value">${fmtDec(s.k / s.n, 1)}/${fmtDec(s.d / s.n, 1)}/${fmtDec(s.a / s.n, 1)}</span><span class="stat-label">Avg K / D / A</span></div>
            <div class="stat"><span class="stat-value">${fmtInt(spm)}</span><span class="stat-label">Souls / min</span></div>
        </div>
        <div class="form-row"><span class="label">Last ${Math.min(10, list.length)}</span><div class="form-dots">${form}</div></div>
        <h3 class="subhead">Most played</h3>
        <div class="hero-strip">
            ${top
                .map((h) => {
                    const hwr = (h.wins / h.n) * 100;
                    return `
                    <div class="hero-chip">
                        ${heroIcon(h.id, { size: 44 })}
                        <span class="hero-chip-name">${esc(hero(h.id).name)}</span>
                        <span class="hero-chip-stats"><b class="${wrClass(hwr)}">${fmtPct(hwr, 0)}</b> · ${h.n} ${h.n === 1 ? 'game' : 'games'}</span>
                        <span class="hero-chip-stats">${fmtDec(kda(h.k, h.d, h.a))} KDA</span>
                    </div>`;
                })
                .join('')}
        </div>`;
}

function matchRowHTML(m) {
    const win = isWin(m);
    const h = hero(m.hero_id);
    const ratio = kda(m.player_kills || 0, m.player_deaths || 0, m.player_assists || 0);
    const meta = [modeLabel(m), fmtDuration(m.match_duration_s), timeAgo(m.start_time)].filter(Boolean).join(' · ');
    const left = m.abandoned_time_s > 0 ? '<span class="tag tag-warn">Left</span>' : '';
    return `
        <a class="match-row ${win ? 'is-win' : 'is-loss'}" href="${href('match-search', m.match_id)}">
            ${heroIcon(m.hero_id, { size: 40 })}
            <span class="mr-main">
                <span class="mr-title">${esc(h.name)} ${left}</span>
                <span class="mr-sub">${esc(meta)}</span>
            </span>
            <span class="mr-kda"><b>${m.player_kills}/${m.player_deaths}/${m.player_assists}</b><small>${fmtDec(ratio)} KDA</small></span>
            <span class="mr-nw"><b>${fmtCompact(m.net_worth)}</b><small>souls</small></span>
            <span class="mr-result" aria-label="${win ? 'Win' : 'Loss'}">${win ? 'W' : 'L'}</span>
        </a>`;
}

function matchListHTML(list) {
    if (!list.length) return '';
    const visible = list.slice(0, prefs.shown);
    return `
        <div class="match-list">${visible.map(matchRowHTML).join('')}</div>
        ${
            list.length > visible.length
                ? `<button type="button" class="btn btn-ghost btn-block" data-action="more">Show more (${list.length - visible.length} left)</button>`
                : ''
        }`;
}

function renderBody() {
    const list = filtered();
    const body = resultEl.querySelector('[data-body]');
    const matchesEl = resultEl.querySelector('[data-matches]');
    body.innerHTML = statsHTML(list);
    matchesEl.innerHTML = matchListHTML(list);
    resultEl.querySelector('[data-count]').textContent = list.length ? `${list.length} shown of ${fmtInt(state.matches.length)} total` : '';
}

function renderPlayer() {
    const total = state.matches.length;
    resultEl.innerHTML = `
        ${headerHTML()}
        ${
            total
                ? `<div class="toolbar">
                    ${segmented('window', [
                        { value: '20', label: 'Last 20' },
                        { value: '50', label: '50' },
                        { value: '100', label: '100' },
                        { value: 'all', label: 'All' },
                    ], prefs.window, 'Matches to include')}
                    ${segmented('mode', [
                        { value: 'all', label: 'All modes' },
                        { value: 'ranked', label: 'Ranked' },
                        { value: 'unranked', label: 'Unranked' },
                    ], prefs.mode, 'Match mode')}
                  </div>
                  <div class="card" data-body></div>
                  <div class="section-head"><h3 class="subhead">Matches</h3><span class="muted small" data-count></span></div>
                  <div data-matches></div>`
                : emptyHTML(
                      'No matches on record',
                      "This player has no Deadlock matches the API knows about yet. Matches show up after they've been played and processed."
                  )
        }`;

    if (total) {
        bindSegmented(resultEl, (name, value) => {
            prefs[name] = value;
            prefs.shown = PAGE_SIZE;
            renderBody();
        });
        renderBody();
    }
}

// ---------------------------------------------------------------- loading

async function loadPlayer(accountId) {
    const mine = ++token;
    prefs.shown = PAGE_SIZE;
    state = null;
    resultEl.innerHTML = loadingHTML('Loading player…');

    const [profileRes, historyRes, rankRes] = await Promise.allSettled([
        getProfile(accountId),
        getMatchHistory(accountId),
        getRanks([accountId]),
        loadHeroes(),
        loadRanks(),
    ]);
    if (mine !== token) return;

    if (historyRes.status === 'rejected') {
        const error = historyRes.reason;
        const notFound = error?.status === 404 || error?.status === 400;
        showError(
            resultEl,
            notFound ? new Error(`No Deadlock player found with account ID ${accountId}.`) : error,
            notFound ? null : () => loadPlayer(accountId),
            notFound ? 'Player not found' : "Couldn't load match history"
        );
        return;
    }

    const matches = (Array.isArray(historyRes.value) ? historyRes.value : [])
        .filter((m) => m && m.match_id)
        .sort((a, b) => (b.start_time || 0) - (a.start_time || 0));

    const profile = profileRes.status === 'fulfilled' ? profileRes.value : null;
    let badge = rankRes.status === 'fulfilled' ? rankRes.value.get(Number(accountId)) || 0 : 0;
    if (!badge) badge = matches.find((m) => Number(m.ranked_display_badge) > 0)?.ranked_display_badge || 0;

    state = { accountId: Number(accountId), profile, matches, badge };
    document.title = `${profile?.name || `Player ${accountId}`} · Deadlock Stats`;
    addRecent({ accountId: state.accountId, name: profile?.name || `Player ${accountId}`, avatar: profile?.avatar });
    renderQuick();
    renderPlayer();
}

function renderQuick() {
    quickEl.innerHTML = quickAccessHTML();
}

// ---------------------------------------------------------------- view lifecycle

function mount(el) {
    root = el;
    root.innerHTML = `
        <div class="page-head">
            <h1 class="page-title">Players</h1>
            <p class="page-sub">Search by Steam name, paste a Steam profile link, or enter a SteamID / account ID.</p>
        </div>
        ${searchBoxHTML()}
        <div data-quick></div>
        <div class="player-result" data-result aria-live="polite"></div>`;

    resultEl = root.querySelector('[data-result]');
    quickEl = root.querySelector('[data-quick]');
    searchBox = bindSearchBox(root.querySelector('[data-player-search]'), {
        onSelect: (p) => navigate('player-search', p.accountId),
    });
    bindQuickAccess(quickEl, { onPick: (id) => navigate('player-search', id), onChange: renderQuick });

    resultEl.addEventListener('click', (event) => {
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (!action || !state) return;
        if (action === 'more') {
            prefs.shown += PAGE_SIZE;
            resultEl.querySelector('[data-matches]').innerHTML = matchListHTML(filtered());
        } else if (action === 'save') {
            if (isSaved(state.accountId)) {
                const entry = getSaved().find((p) => p.accountId === state.accountId);
                if (entry) removeSaved(entry.id);
                toast('Removed from saved');
            } else {
                saveProfile({ accountId: state.accountId, name: state.profile?.name || `Player ${state.accountId}`, avatar: state.profile?.avatar });
                toast('Saved for quick access');
            }
            resultEl.querySelector('.profile-head').outerHTML = headerHTML();
            renderQuick();
        } else if (action === 'share') {
            shareLink(state.profile?.name || 'Deadlock player', `${location.origin}${location.pathname}${href('player-search', state.accountId)}`);
        }
    });
}

function show(arg) {
    renderQuick();
    const accountId = Number(arg);
    if (accountId > 0) {
        if (state?.accountId === accountId && resultEl.children.length) return; // already showing
        loadPlayer(accountId);
    } else {
        token++;
        state = null;
        resultEl.innerHTML = '';
    }
}

export default { mount, show };

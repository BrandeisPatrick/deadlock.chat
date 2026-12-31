/**
 * Saved players: who the user follows, kept in step across tabs and refreshed
 * while the app is open.
 *
 * Events (subscribe with onPlayers): { type: 'changed' } when the list changes,
 * { type: 'matches', player, fresh } when a sync finds new matches, and
 * { type: 'synced', player } when a player's matches are saved for the first time.
 */
import { getHistory, getProfiles } from './deadlock.js';
import { store } from './store.js';
import { ApiError } from './http.js';
import { load, minutes, noteSync, onReconnect } from './sync.js';
import { parseOldQuery, toAccountId } from '../lib/steam-id.js';

const KEY = 'deadlock_players_v2';
const LEGACY_KEY = 'deadlock_saved_profiles';
const MIGRATED_KEY = 'deadlock_players_migrated';
export const LIMIT = 24;
const REFRESH_MS = minutes(5);
/** Custom /id/ links need a server. Static hosts support numeric profile links and name search. */
export const canResolveVanity = !globalThis.document?.documentElement?.hasAttribute('data-static');

// Shown to first-time visitors, as before. Vanity URLs are stored as resolved ids.
// sample: nobody chose these, so they make room when a share link brings more players than fit.
// The old site saved them under these ids in every visitor's browser.
const OLD_SAMPLE_IDS = /^profile_(m_vestappen|anthony_bourdain|frog|garbage|pepto|bat)$/;
const DEFAULTS = [
    ['76561198148166542', 'M Vestappen'],
    ['76561198116037140', 'Anthony Bourdain Swag'],
    ['76561198152972921', 'Quandale'],
    ['76561198061739639', 'Landers'],
    ['76561198106577838', 'mykey']
].map(([id, label]) => ({ accountId: toAccountId(id), label, avatar: '', sample: true }));
/** Examples that were shown before, by account id, and the example that took the place of each. */
const REPLACED = new Map([['76561199836706201', 'Quandale'], ['76561199866750761', 'mykey'], ['76561198043706926', 'Landers']]
    .map(([id, label]) => [toAccountId(id), DEFAULTS.find((p) => p.label === label)]));
const LEGACY_VANITY = { thedolanizor: '76561198116037140', fisting_300_bucks: '76561198043706926' };

const events = new EventTarget();
const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('deadlock-players') : null;

function emit(detail, broadcast = false) {
    events.dispatchEvent(new CustomEvent('players', { detail }));
    if (broadcast) channel?.postMessage(detail);
}

export function onPlayers(listener) {
    const handler = (event) => listener(event.detail);
    events.addEventListener('players', handler);
    return () => events.removeEventListener('players', handler);
}

function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

/** Account id behind a Steam custom URL (steamcommunity.com/id/...), or null when nobody uses it. */
export async function resolveVanity(vanity) {
    if (!canResolveVanity) return null;
    const { data } = await load(`vanity:${vanity.toLowerCase()}`, async () => {
        const response = await fetch(`/api/steam-user?vanityurl=${encodeURIComponent(vanity)}`);
        if (response.status === 404 || response.status === 400) return null;
        if (!response.ok) throw new ApiError('server', response.status);
        return Number((await response.json()).deadlockAccountId) || null;
    }, { ttl: minutes(24 * 60) });
    return data;
}

/** The old site's list: [{ label, accountId }], or { label, vanity } for a custom URL that has to be looked up. */
function oldPlayers() {
    const legacy = read(LEGACY_KEY);
    return (Array.isArray(legacy) ? legacy : []).map((profile) => {
        const { accountId, vanity } = parseOldQuery(profile?.query);
        const known = LEGACY_VANITY[vanity?.toLowerCase()];
        const id = known ? toAccountId(known) : accountId;
        const sample = OLD_SAMPLE_IDS.test(profile?.id) && (REPLACED.has(id) || DEFAULTS.some((p) => p.accountId === id));
        return { label: String(profile?.name ?? '').slice(0, 60), accountId: id, vanity: known ? null : vanity, sample };
    }).filter((p) => p.accountId || p.vanity);
}

/** Moves the old name + URL list over to account ids. Old data is left in place. */
function migrate() {
    const old = oldPlayers();
    if (!old.length) return DEFAULTS;
    const ids = new Set();
    return old.filter((p) => p.accountId && !ids.has(p.accountId) && ids.add(p.accountId))
        .map(({ accountId, label, sample }) => ({ accountId, label, avatar: '', ...(sample ? { sample } : {}) }));
}

/** Custom names in the old list that are not dealt with yet. MIGRATED_KEY holds the finished ones, then 1. */
function oldNames() {
    const state = read(MIGRATED_KEY);
    return state === 1 ? [] : oldPlayers().filter((p) => p.vanity && !(Array.isArray(state) && state.includes(p.vanity)));
}

/**
 * Static hosts cannot look up custom Steam links, so these players of the old site stay behind.
 * Their names, for the home page to say so. The old site's own samples are nobody's loss.
 */
export function strandedOldPlayers() {
    if (canResolveVanity) return [];
    const legacy = read(LEGACY_KEY);
    const samples = new Set((Array.isArray(legacy) ? legacy : []).filter((p) => OLD_SAMPLE_IDS.test(p?.id)).map((p) => parseOldQuery(p.query).vanity));
    return oldNames().filter((p) => !samples.has(p.vanity)).map((p) => p.label || p.vanity);
}

/** The visitor has read which players stayed behind. */
export function dismissStranded() {
    try { localStorage.setItem(MIGRATED_KEY, '1'); } catch { /* storage full or blocked */ }
}

let moving = null;
/** The first try is quiet; only what is left after it is worth a line on the home page. */
let tried = false;

/** How many players of the old site are not in the list yet, because the lookup failed or the list was full. */
export const missingOldPlayers = () => (tried ? oldNames().length : 0);

/** Custom URLs in the old list need the server to look them up. Done in the background, and again until each had an answer. */
export function moveOldPlayers() {
    if (!canResolveVanity) return Promise.resolve();
    moving ??= (async () => {
        const waiting = oldNames();
        if (!waiting.length) return;
        const first = read(MIGRATED_KEY) === null;
        const finished = [];
        let found = 0;
        for (const { vanity, label } of waiting) {
            if (savedPlayers().length >= LIMIT) break;
            try {
                const accountId = await resolveVanity(vanity);
                if (accountId && !isSaved(accountId)) { savePlayer({ accountId, label }, LIMIT); found += 1; }
                finished.push(vanity);
            } catch { /* stays on the list of names to look up */ }
        }
        // Another tab may have finished some of them in the meantime.
        const left = oldNames().filter((p) => !finished.includes(p.vanity));
        const done = oldPlayers().filter((p) => p.vanity && !left.some((other) => other.vanity === p.vanity)).map((p) => p.vanity);
        try { localStorage.setItem(MIGRATED_KEY, JSON.stringify(left.length ? done : 1)); } catch { /* storage full or blocked */ }
        // None of the old entries led to a player, so this is like a first visit.
        if (first && !left.length && !savedPlayers().length) write(DEFAULTS);
        tried = true;
        emit({ type: 'changed' }, true);
        if (found) refreshProfiles().catch(() => { /* names and pictures stay as they are */ });
    })().finally(() => { moving = null; });
    return moving;
}

/** Saved players: [{ accountId, label, avatar }], most recently added first. */
export function savedPlayers() {
    const saved = read(KEY);
    if (Array.isArray(saved)) {
        const players = saved.filter((p) => Number.isInteger(p?.accountId));
        const current = currentSamples(players);
        if (current !== players) write(current);
        return current;
    }
    const initial = currentSamples(migrate());
    write(initial);
    return initial;
}

/** Swaps replaced examples for the new ones. A player the visitor saved stays, whoever it is. */
function currentSamples(players) {
    const replaced = (p) => p.sample && REPLACED.has(p.accountId);
    if (!players.some(replaced)) return players;
    const swapped = players.map((p) => (replaced(p) ? REPLACED.get(p.accountId) : p));
    return swapped.filter((p, i) => p === players[i] || !players.some((other) => other.accountId === p.accountId));
}

function write(players) {
    try { localStorage.setItem(KEY, JSON.stringify(players.slice(0, LIMIT))); } catch { /* storage full or blocked */ }
}

/** Examples sync like saved profiles, but the visitor can still choose to save one. */
export const isSaved = (accountId) => savedPlayers().some((p) => !p.sample && p.accountId === Number(accountId));

/**
 * Adds a player, at the top unless index says otherwise.
 * Returns the player who fell off the end of a full list, or null.
 */
export function savePlayer({ accountId, label, avatar = '', sample }, index = 0) {
    const id = Number(accountId);
    const next = savedPlayers().filter((p) => p.accountId !== id);
    next.splice(index, 0, { accountId: id, label: String(label || `Player ${id}`).slice(0, 60), avatar, ...(sample ? { sample } : {}) });
    write(next);
    emit({ type: 'changed' }, true);
    return next[LIMIT] ?? null;
}

export function removePlayer(accountId) {
    write(savedPlayers().filter((p) => p.accountId !== Number(accountId)));
    emit({ type: 'changed' }, true);
}

const OWN_KEY = 'deadlock_me';

/** The account of whoever uses this device, once they have said which one it is; null before. */
export function ownAccount() {
    const id = read(OWN_KEY);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function setOwnAccount(accountId) {
    try { if (accountId) localStorage.setItem(OWN_KEY, JSON.stringify(accountId)); else localStorage.removeItem(OWN_KEY); } catch { /* storage full or blocked: asked again next time */ }
}

/** Link that adds this device's saved players to another device. Holds public account ids only. */
export function shareLink() {
    const ids = savedPlayers().map((p) => p.accountId.toString(36)).join('.');
    return `${location.origin}${location.pathname}#/import?p=${ids}`;
}

/**
 * Reads a share link's code.
 * Returns { ids, fresh: ids not saved here yet, room: how many of those fit }. Players the visitor
 * saved keep their places; only sample players that are not in the link make room.
 */
export function playersInCode(code) {
    const ids = [...new Set(String(code ?? '').split('.').filter((part) => /^[0-9a-z]{1,7}$/.test(part)).map((part) => parseInt(part, 36)))]
        .filter((id) => id > 0 && id <= 0xffffffff)
        .slice(0, LIMIT);
    const saved = savedPlayers();
    const fresh = ids.filter((id) => !saved.some((p) => p.accountId === id));
    const free = Math.max(0, LIMIT - saved.filter((p) => !p.sample || ids.includes(p.accountId)).length);
    return { ids, fresh, room: Math.min(fresh.length, free) };
}

/** Adds the players in a share link, as many as fit. Returns { added, left }: how many were added and left out. */
export async function importPlayers(code) {
    let profiles = [];
    try { profiles = (await getProfiles(playersInCode(code).fresh)).data; } catch { /* names fill in later */ }
    // Read after the request, because the list can have changed in the meantime.
    const { ids, fresh, room } = playersInCode(code);
    const added = fresh.slice(0, room).map((accountId) => {
        const profile = profiles.find((p) => p.accountId === accountId);
        return { accountId, label: profile?.name ?? `Player ${accountId}`, avatar: profile?.avatar ?? '' };
    });
    // Somebody chose the players in the link, so they are not samples any more.
    const saved = savedPlayers().map(({ sample, ...p }) => (sample && !ids.includes(p.accountId) ? { ...p, sample } : p));
    let excess = saved.length + added.length - LIMIT;
    const kept = saved.toReversed().filter((p) => !(p.sample && excess-- > 0)).toReversed();
    if (added.length) {
        write([...added, ...kept]);
        emit({ type: 'changed' }, true);
    }
    return { added: added.length, left: fresh.length - added.length };
}

/** Syncs one player's history and reports matches that were not saved before. */
export async function syncPlayer(player, { force = false } = {}) {
    const before = (await store.get(`history:${player.accountId}`))?.data;
    // A minute less than the interval: data saved just after the last round would otherwise still count as fresh.
    const result = await getHistory(player.accountId, { force, ttl: force ? 0 : REFRESH_MS - minutes(1), onUpdate: (next) => compare(player, before, next.data) });
    if (!result.stale) {
        noteSync(result.at);
        if (before) compare(player, before, result.data); else emit({ type: 'synced', player });
    }
    return result;
}

function compare(player, before, after) {
    if (!before?.length || !after?.length || before[0].matchId === after[0].matchId) return;
    const known = new Set(before.map((m) => m.matchId));
    const fresh = after.filter((m) => !known.has(m.matchId));
    if (fresh.length) emit({ type: 'matches', player, fresh });
}

/** Refreshes avatars and default names of saved players from Steam. */
export async function refreshProfiles(options = {}) {
    const players = savedPlayers();
    if (!players.length) return;
    const apply = ({ data }) => {
        let changed = false;
        const next = savedPlayers().map((p) => {
            const profile = data.find((row) => row.accountId === p.accountId);
            if (!profile || (profile.avatar === p.avatar && !/^Player \d+$/.test(p.label))) return p;
            changed = true;
            return { ...p, avatar: profile.avatar, label: /^Player \d+$/.test(p.label) ? profile.name : p.label };
        });
        if (changed) { write(next); emit({ type: 'changed' }); }
    };
    apply(await getProfiles(players.map((p) => p.accountId), { ...options, onUpdate: apply }));
}

/** Syncs every saved player, two at a time. Returns { synced, failed, error }: how many worked, and why the others did not. */
export async function syncAll({ force = false } = {}) {
    const queue = [...savedPlayers()];
    const result = { synced: 0, failed: 0, error: null };
    const worker = async () => {
        while (queue.length) {
            let error;
            // With saved data to fall back on, a failed sync resolves and carries the error.
            try { ({ error } = await syncPlayer(queue.shift(), { force })); } catch (problem) { error = problem; }
            if (error) { result.failed += 1; result.error = error; } else result.synced += 1;
        }
    };
    await Promise.all([worker(), worker()]);
    return result;
}

/**
 * Starts background sync: now, every five minutes while the page is visible,
 * and when the user comes back to the tab or back online.
 */
export function startBackgroundSync() {
    let last = 0;
    const tick = () => {
        if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
        if (Date.now() - last < REFRESH_MS - 1000) return;
        last = Date.now();
        syncAll();
        if (missingOldPlayers()) moveOldPlayers();
    };
    channel?.addEventListener('message', ({ data }) => { if (data?.type === 'changed') emit(data); });
    window.addEventListener('storage', (event) => { if (event.key === KEY && !channel) emit({ type: 'changed' }); });
    document.addEventListener('visibilitychange', tick);
    onReconnect(() => { last = 0; tick(); });
    setInterval(tick, 60_000);
    moveOldPlayers().then(() => refreshProfiles()).catch(() => { /* names and pictures stay as they are */ });
    tick();
}

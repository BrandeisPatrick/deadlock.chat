/**
 * Saved players: who the user follows, kept in step across tabs and refreshed
 * while the app is open.
 *
 * Events (subscribe with onPlayers): { type: 'changed' } when the list changes,
 * { type: 'matches', player, fresh } when a sync finds new matches.
 */
import { getHistory, getProfiles } from './deadlock.js';
import { store } from './store.js';
import { ApiError } from './http.js';
import { load, minutes } from './sync.js';
import { parseQuery, toAccountId } from '../lib/steam-id.js';

const KEY = 'deadlock_players_v2';
const LEGACY_KEY = 'deadlock_saved_profiles';
const MIGRATED_KEY = 'deadlock_players_migrated';
export const LIMIT = 24;
const REFRESH_MS = minutes(5);

// Shown to first-time visitors, as before. Vanity URLs are stored as resolved ids.
const DEFAULTS = [
    ['76561198148166542', 'M Vestappen'],
    ['76561198116037140', 'Anthony Bourdain Swag'],
    ['76561199836706201', 'Frog'],
    ['76561198043706926', 'Pepto-Bismol'],
    ['76561199866750761', 'Bat']
].map(([id, label]) => ({ accountId: toAccountId(id), label, avatar: '' }));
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
    const { data } = await load(`vanity:${vanity.toLowerCase()}`, async () => {
        const response = await fetch(`/api/steam-user?vanityurl=${encodeURIComponent(vanity)}`);
        if (response.status === 404 || response.status === 400) return null;
        if (!response.ok) throw new ApiError('server', response.status);
        return Number((await response.json()).deadlockAccountId) || null;
    }, { ttl: minutes(24 * 60) });
    return data;
}

/** Moves the old name + URL list over to account ids. Old data is left in place. */
function migrate() {
    const legacy = read(LEGACY_KEY);
    if (!Array.isArray(legacy) || !legacy.length) return DEFAULTS;
    const players = [];
    for (const profile of legacy) {
        const parsed = parseQuery(profile?.query);
        const resolved = parsed.type === 'vanity' ? LEGACY_VANITY[parsed.vanity.toLowerCase()] : null;
        const accountId = parsed.accountId ?? (resolved ? toAccountId(resolved) : null);
        if (accountId && !players.some((p) => p.accountId === accountId)) {
            players.push({ accountId, label: String(profile.name ?? '').slice(0, 60), avatar: '' });
        }
    }
    return players.length ? players : DEFAULTS;
}

/** Custom URLs in the old list need the server to look them up; done once, in the background. */
async function migrateVanityUrls() {
    if (localStorage.getItem(MIGRATED_KEY)) return;
    const legacy = read(LEGACY_KEY);
    for (const profile of Array.isArray(legacy) ? legacy : []) {
        const parsed = parseQuery(profile?.query);
        if (parsed.type !== 'vanity' || LEGACY_VANITY[parsed.vanity.toLowerCase()]) continue;
        const accountId = await resolveVanity(parsed.vanity);
        if (accountId && !isSaved(accountId)) savePlayer({ accountId, label: profile.name });
    }
    localStorage.setItem(MIGRATED_KEY, '1');
}

/** Saved players: [{ accountId, label, avatar }], most recently added first. */
export function savedPlayers() {
    const saved = read(KEY);
    if (Array.isArray(saved)) return saved.filter((p) => Number.isInteger(p?.accountId));
    const initial = migrate();
    write(initial);
    return initial;
}

function write(players) {
    try { localStorage.setItem(KEY, JSON.stringify(players.slice(0, LIMIT))); } catch { /* storage full or blocked */ }
}

export const isSaved = (accountId) => savedPlayers().some((p) => p.accountId === Number(accountId));

/**
 * Adds a player, at the top unless index says otherwise.
 * Returns the player who fell off the end of a full list, or null.
 */
export function savePlayer({ accountId, label, avatar = '' }, index = 0) {
    const id = Number(accountId);
    const next = savedPlayers().filter((p) => p.accountId !== id);
    next.splice(index, 0, { accountId: id, label: String(label || `Player ${id}`).slice(0, 60), avatar });
    write(next);
    emit({ type: 'changed' }, true);
    return next[LIMIT] ?? null;
}

export function removePlayer(accountId) {
    write(savedPlayers().filter((p) => p.accountId !== Number(accountId)));
    emit({ type: 'changed' }, true);
}

/** Link that adds this device's saved players to another device. Holds public account ids only. */
export function shareLink() {
    const ids = savedPlayers().map((p) => p.accountId.toString(36)).join('.');
    return `${location.origin}${location.pathname}#/import?p=${ids}`;
}

/** Reads a share link's code: { total, fresh: ids not saved here yet }. */
export function playersInCode(code) {
    const ids = [...new Set(String(code ?? '').split('.').filter((part) => /^[0-9a-z]{1,7}$/.test(part)).map((part) => parseInt(part, 36)))]
        .filter((id) => id > 0 && id <= 0xffffffff)
        .slice(0, LIMIT);
    return { total: ids.length, fresh: ids.filter((id) => !isSaved(id)) };
}

/** Adds the players in a share link. Returns how many were new. */
export async function importPlayers(code) {
    const ids = playersInCode(code).fresh;
    if (!ids.length) return 0;
    let profiles = [];
    try { profiles = (await getProfiles(ids)).data; } catch { /* names fill in later */ }
    const added = ids.map((accountId) => {
        const profile = profiles.find((p) => p.accountId === accountId);
        return { accountId, label: profile?.name ?? `Player ${accountId}`, avatar: profile?.avatar ?? '' };
    });
    write([...added, ...savedPlayers()]);
    emit({ type: 'changed' }, true);
    return added.length;
}

/** Syncs one player's history and reports matches that were not saved before. */
export async function syncPlayer(player, { force = false } = {}) {
    const before = (await store.get(`history:${player.accountId}`))?.data;
    const result = await getHistory(player.accountId, { force, ttl: force ? 0 : REFRESH_MS, onUpdate: (next) => compare(player, before, next.data) });
    if (!result.stale) compare(player, before, result.data);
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

/** Syncs every saved player, two at a time. */
export async function syncAll({ force = false } = {}) {
    const queue = [...savedPlayers()];
    const worker = async () => {
        while (queue.length) {
            try { await syncPlayer(queue.shift(), { force }); } catch { /* the status pill reports it */ }
        }
    };
    await Promise.all([worker(), worker()]);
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
    };
    channel?.addEventListener('message', ({ data }) => { if (data?.type === 'changed') emit(data); });
    window.addEventListener('storage', (event) => { if (event.key === KEY && !channel) emit({ type: 'changed' }); });
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('online', () => { last = 0; tick(); });
    setInterval(tick, 60_000);
    migrateVanityUrls().catch(() => { /* tried again on the next visit */ }).then(() => refreshProfiles()).catch(() => {});
    tick();
}

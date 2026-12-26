import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { getAnswer } from '../../public/js/core/http.js';
import { store } from '../../public/js/core/store.js';
import { load, minutes } from '../../public/js/core/sync.js';
import { getHistory } from '../../public/js/core/deadlock.js';

const saved = new Map();
globalThis.localStorage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: (key) => saved.delete(key) };
// An open channel would keep the test process alive.
delete globalThis.BroadcastChannel;
const { importPlayers, LIMIT, moveOldPlayers, missingOldPlayers, playersInCode, removePlayer, savedPlayers, savePlayer } = await import('../../public/js/core/players.js');

const json = (body, headers = {}) => new Response(JSON.stringify(body), { headers });
const code = (from, count) => Array.from({ length: count }, (_, i) => (from + i).toString(36)).join('.');
const saveOwn = (count) => saved.set('deadlock_players_v2', JSON.stringify(Array.from({ length: count }, (_, i) => ({ accountId: 100 + i, label: `Mine ${i}`, avatar: '' }))));

beforeEach(async () => {
    saved.clear();
    await store.clear();
    globalThis.fetch = async () => json([]);
});

test('a share link adds what fits and never removes a player the visitor saved', async () => {
    for (const [own, shared, added] of [[20, 24, 4], [15, 15, 9], [24, 3, 0]]) {
        saveOwn(own);
        const link = code(5000, shared);
        assert.equal(playersInCode(link).room, added);
        assert.deepEqual(await importPlayers(link), { added, left: shared - added });
        assert.equal(savedPlayers().length, own + added);
        assert.equal(savedPlayers().filter((p) => p.label.startsWith('Mine')).length, own);
    }
});

test('the sample players of a first visit make room for a share link, but only as many as needed', async () => {
    assert.equal(savedPlayers().length, 5);
    assert.deepEqual(await importPlayers(code(5000, 21)), { added: 21, left: 0 });
    assert.equal(savedPlayers().length, LIMIT);
    assert.equal(savedPlayers().filter((p) => p.sample).length, 3);
    saved.clear();
    assert.deepEqual(await importPlayers(code(5000, 24)), { added: 24, left: 0 });
    assert.equal(savedPlayers().filter((p) => p.sample).length, 0);
});

test('undoing a sample removal still leaves room to import a full list', async () => {
    const before = savedPlayers();
    removePlayer(before[2].accountId);
    savePlayer(before[2], 2);
    assert.deepEqual(savedPlayers(), before);
    assert.deepEqual(await importPlayers(code(5000, LIMIT)), { added: LIMIT, left: 0 });
});

test('samples that are in the link stay, and are no longer samples', async () => {
    const sample = savedPlayers().at(-1).accountId;
    const link = `${code(5000, 23)}.${sample.toString(36)}`;
    assert.equal(playersInCode(link).room, 23);
    assert.deepEqual(await importPlayers(link), { added: 23, left: 0 });
    assert.deepEqual(savedPlayers().filter((p) => p.accountId < 5000 || p.accountId > 5022).map((p) => [p.accountId, p.sample]), [[sample, undefined]]);
});

test('the default players of the old site count as samples, unless somebody saved them', () => {
    const entry = (id) => ({ id, name: 'M Vestappen', query: 'https://steamcommunity.com/profiles/76561198148166542/' });
    for (const [id, sample] of [['profile_m_vestappen', true], ['profile_1766730000000', undefined]]) {
        saved.clear();
        saved.set('deadlock_saved_profiles', JSON.stringify([entry(id)]));
        assert.deepEqual(savedPlayers().map((p) => [p.accountId, p.sample]), [[187900814, sample]]);
    }
});

test('a failed lookup of an old custom name does not stop the others, and is tried again', async () => {
    saved.set('deadlock_saved_profiles', JSON.stringify(['down', 'works'].map((name) => ({ id: name, name, query: `https://steamcommunity.com/id/${name}` }))));
    let up = false;
    const asked = [];
    globalThis.fetch = async (url) => {
        asked.push(url.split('=')[1]);
        return url.includes('works') || up ? json({ deadlockAccountId: url.includes('works') ? 71 : 72 }) : new Response('', { status: 502 });
    };
    assert.deepEqual(savedPlayers(), []);
    await moveOldPlayers();
    assert.deepEqual([savedPlayers().map((p) => p.accountId), missingOldPlayers()], [[71], 1]);
    removePlayer(71);
    up = true;
    await moveOldPlayers();
    assert.deepEqual([savedPlayers().map((p) => p.accountId), missingOldPlayers()], [[72], 0], 'a removed player does not come back');
    asked.length = 0;
    await moveOldPlayers();
    assert.deepEqual(asked, []);
});

test('an old player who does not fit is kept for later, and a retry never brings the samples', async () => {
    const start = (names) => { saved.clear(); saved.set('deadlock_saved_profiles', JSON.stringify(names.map((name) => ({ id: name, name, query: `https://steamcommunity.com/id/${name}` })))); };
    let answer = () => new Response('', { status: 502 });
    globalThis.fetch = async (url) => (url.includes('steam-user') ? answer() : json([]));
    start(['late']);
    await moveOldPlayers();
    assert.equal(missingOldPlayers(), 1);
    saved.set('deadlock_players_v2', JSON.stringify(Array.from({ length: LIMIT }, (_, i) => ({ accountId: 900 + i, label: 'x', avatar: '' }))));
    answer = () => json({ deadlockAccountId: 73 });
    await moveOldPlayers();
    assert.deepEqual([missingOldPlayers(), savedPlayers().some((p) => p.accountId === 73)], [1, false]);
    removePlayer(900);
    await moveOldPlayers();
    assert.deepEqual([missingOldPlayers(), savedPlayers().at(-1).accountId], [0, 73]);

    start(['nobody']);
    answer = () => new Response('', { status: 502 });
    await moveOldPlayers();
    answer = () => new Response('', { status: 404 });
    await moveOldPlayers();
    assert.deepEqual([missingOldPlayers(), savedPlayers()], [0, []]);

    start(['unknown']);
    await moveOldPlayers();
    assert.equal(savedPlayers().length, 5, 'on a first visit they do come');
});

test('players of the old site move over, and only an empty old list shows the samples', () => {
    const old = (queries) => { saved.clear(); saved.set('deadlock_saved_profiles', JSON.stringify(queries.map((query, i) => ({ id: i, name: `Old ${i}`, query })))); return savedPlayers(); };
    assert.deepEqual(old(['155771412', 'https://steamcommunity.com/id/TheDolanizor', '76561198148166542']).map((p) => [p.label, p.accountId]), [['Old 0', 155771412], ['Old 1', 155771412], ['Old 2', 187900814]].filter((_, i) => i !== 1));
    assert.deepEqual(old(['somebody', 'https://steamcommunity.com/id/unknown/']), [], 'these wait for the server');
    assert.equal(old([]).length, 5);
});

test('at most six requests run at once, and slow statistics leave room for others', async () => {
    let now = 0;
    const most = { all: 0, slow: 0 };
    const running = { all: 0, slow: 0 };
    const order = [];
    globalThis.fetch = async (url) => {
        const slow = url.includes('/analytics/');
        order.push(url);
        running.all += 1;
        if (slow) running.slow += 1;
        most.all = Math.max(most.all, running.all);
        most.slow = Math.max(most.slow, running.slow);
        now += 1;
        await new Promise((resolve) => setTimeout(resolve, slow ? 20 : 2));
        running.all -= 1;
        if (slow) running.slow -= 1;
        return json(now);
    };
    const urls = [...Array.from({ length: 9 }, (_, i) => `https://x/analytics/${i}`), ...Array.from({ length: 9 }, (_, i) => `https://x/players/${i}`)];
    await Promise.all(urls.map((url) => getAnswer(url)));
    assert.deepEqual(most, { all: 6, slow: 4 });
    assert.equal(order.length, 18);
    assert.ok(order.indexOf('https://x/players/8') < order.indexOf('https://x/analytics/8'));
    assert.deepEqual(running, { all: 0, slow: 0 });
});

test('a forced sync waits for a running one, asks again, and says whether Steam was asked', async () => {
    const seen = [];
    globalThis.fetch = async (url, options) => {
        seen.push([new URL(url).search.replace(/\b([tw])=\d+/, '$1=N'), options.cache]);
        await new Promise((resolve) => setTimeout(resolve, 5));
        return json([], { age: '120', 'called-steam': String(url.includes('force_refetch')) });
    };
    const [first, forced] = await Promise.all([getHistory(7), getHistory(7, { force: true })]);
    assert.deepEqual(seen, [['?w=N', 'no-store'], ['?force_refetch=true&t=N', 'no-store']]);
    assert.equal(first.refetched, undefined);
    assert.equal(forced.refetched, true);
    assert.ok(Math.abs(Date.now() - 120_000 - forced.at) < 2000, 'the age of the copy counts');

    globalThis.fetch = async (url) => (url.includes('force_refetch') ? new Response('', { status: 429 }) : json([]));
    assert.equal((await getHistory(7, { force: true })).refetched, false);
});

test('an older copy from the CDN never replaces newer data', async () => {
    const row = (id) => ({ match_id: id, start_time: id });
    globalThis.fetch = async (url) => (url.includes('force_refetch') ? json([row(2), row(1)]) : json([row(1)], { age: '290' }));
    await getHistory(8, { force: true });
    const { at } = await store.get('history:8');
    const later = await getHistory(8, { ttl: 0, onUpdate: () => {} });
    assert.equal(later.data.length, 2);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const kept = await store.get('history:8');
    assert.deepEqual([kept.data.length, kept.at], [2, at]);
});

test('old data that cannot be trusted is fetched again before it is shown', async () => {
    await store.set('names', [], Date.now() - minutes(90));
    const options = { ttl: minutes(60), trust: (rows) => rows.length > 0 };
    assert.deepEqual((await load('names', async () => ['found'], options)).data, ['found']);
    await store.set('names', [], Date.now() - minutes(90));
    await assert.rejects(load('names', async () => { throw new Error('down'); }, options), /down/);
    await store.set('names', ['old'], Date.now() - minutes(90));
    assert.deepEqual((await load('names', async () => ['new'], options)).data, ['old']);
});

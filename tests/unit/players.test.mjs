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
const { importPlayers, LIMIT, playersInCode, savedPlayers } = await import('../../public/js/core/players.js');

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
        seen.push([new URL(url).search.replace(/t=\d+/, 't=N'), options.cache]);
        await new Promise((resolve) => setTimeout(resolve, 5));
        return json([], { age: '120', 'called-steam': String(url.includes('force_refetch')) });
    };
    const [first, forced] = await Promise.all([getHistory(7), getHistory(7, { force: true })]);
    assert.deepEqual(seen, [['', 'no-store'], ['?force_refetch=true&t=N', 'no-store']]);
    assert.equal(first.refetched, undefined);
    assert.equal(forced.refetched, true);
    assert.ok(Math.abs(Date.now() - 120_000 - forced.at) < 2000, 'the age of the copy counts');

    globalThis.fetch = async (url) => (url.includes('force_refetch') ? new Response('', { status: 429 }) : json([]));
    assert.equal((await getHistory(7, { force: true })).refetched, false);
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

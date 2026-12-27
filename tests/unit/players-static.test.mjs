// The Pages build has no lookup server. A separate file, because players.js reads data-static once on import.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const saved = new Map();
globalThis.localStorage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: (key) => saved.delete(key) };
globalThis.document = { documentElement: { hasAttribute: (name) => name === 'data-static' } };
delete globalThis.BroadcastChannel;
const { dismissStranded, savedPlayers, strandedOldPlayers } = await import('../../public/js/core/players.js');

const old = (...entries) => saved.set('deadlock_saved_profiles', JSON.stringify(entries.map(([id, name, query]) => ({ id, name, query }))));
beforeEach(() => saved.clear());

test('players saved with a custom Steam link are named, and the rest move over', () => {
    old(['profile_1', 'Custom Friend', 'https://steamcommunity.com/id/someone'], ['profile_2', '', 'justaword'],
        ['profile_3', 'Numeric Friend', 'https://steamcommunity.com/profiles/76561198116037141']);
    assert.deepEqual(savedPlayers().map((p) => p.label), ['Numeric Friend']);
    assert.deepEqual(strandedOldPlayers(), ['Custom Friend', 'justaword']);
    dismissStranded();
    assert.deepEqual(strandedOldPlayers(), []);
    assert.equal(savedPlayers().length, 1);
});

test('new visitors and the old samples get no notice', () => {
    assert.deepEqual(strandedOldPlayers(), []);
    old(['profile_anthony_bourdain', 'Anthony Bourdain Swag', 'https://steamcommunity.com/id/TheDolanizor'], ['profile_pepto', 'Pepto-Bismol', 'https://steamcommunity.com/id/fisting_300_bucks'],
        ['profile_garbage', 'Garbage', 'https://steamcommunity.com/id/some_sample']);
    assert.deepEqual(strandedOldPlayers(), []);
});

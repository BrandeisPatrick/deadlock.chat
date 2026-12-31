import test from 'node:test';
import assert from 'node:assert/strict';
import { readMatchAsk } from '../../public/js/lib/match-ask.js';

const PLAYERS = [{ accountId: 11, name: 'Quandale' }, { accountId: 12, name: 'Anthony Bourdain Swag' }, { accountId: 13, name: 'a' }, { accountId: 14, name: 'James' }];
const ask = (text) => readMatchAsk(text, PLAYERS);
const own = (last, look) => ({ matchId: null, mine: true, accountId: null, last, look });

test('a match is asked for in plain words', () => {
    for (const text of ['analyze my last match', 'Analyse my last game please', 'Review my latest ranked match!', 'can you go through my last match?', 'What went wrong in my last game?', 'my last match', 'Look at my most recent match', 'why did we lose my last game', 'How did I do in my last match?']) assert.deepEqual(ask(text), own(true, false), text);
    for (const text of ['show me my last match', 'Pull up my last game', 'open my latest match', 'replay my last match', 'let me see my last game']) assert.deepEqual(ask(text), own(true, true), text);
    for (const text of ['analyze one of my matches', 'review my match', 'go through my recent games', 'look at my last matches']) assert.deepEqual(ask(text), own(false, false), text);
    assert.deepEqual(ask('pull up one of my matches'), own(false, true));
    assert.deepEqual(ask('analyze a match'), { matchId: null, mine: false, accountId: null, last: false, look: false });
});

test('a review is asked for when the words say both', () => {
    assert.equal(ask('pull up my last match and analyze it').look, false);
    assert.equal(ask('show me what went wrong in my last match').look, false);
});

test('a saved player can be called by name', () => {
    assert.deepEqual(ask("analyze Quandale's last match"), { matchId: null, mine: false, accountId: 11, last: true, look: false });
    assert.deepEqual(ask('show me anthony bourdain swag’s matches'), { matchId: null, mine: false, accountId: 12, last: false, look: true });
    assert.deepEqual(ask("review James' last game"), { matchId: null, mine: false, accountId: 14, last: true, look: false });
    assert.equal(ask("analyze Somebody's last match"), null, 'the coach asks whose');
});

test('a number or a link names the match', () => {
    assert.deepEqual(ask('analyze match 159225071'), { matchId: 159225071, accountId: null, mine: false, last: false, look: false });
    assert.deepEqual(ask('159225071'), { matchId: 159225071, accountId: null, mine: false, last: false, look: false });
    for (const text of ['open match #159225071', 'Show match ID: 159225071', '#159225071']) assert.equal(ask(text)?.matchId, 159225071, text);
    assert.deepEqual(ask('show me match 159225071'), { matchId: 159225071, accountId: null, mine: false, last: false, look: true });
    assert.deepEqual(ask('look at https://brandeispatrick.github.io/deadlock.chat/#/match/159225071?focus=187900814'), { matchId: 159225071, accountId: 187900814, mine: false, last: false, look: false });
    assert.equal(ask('how does player 187900814 play'), null);
    assert.equal(ask('match 159225071 or 159225072'), null);
});

test('everything else is for the coach', () => {
    for (const text of ['How do I beat Haze?', 'how do I win more games', 'What should I buy in my next match?', 'who is good this patch', 'My last match was rough', 'I lost my last game', 'analyze my last match against Haze', 'what items did I miss in my last match', 'show me a hero', 'is this a good match for Seven', 'I get 5000000 souls a game', '',
        'In my last match I was Haze, my lane was fine, then everybody ran into the enemy base and I looked at it from afar.']) assert.equal(ask(text), null, text);
});

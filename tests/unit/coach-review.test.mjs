import assert from 'node:assert/strict';
import test from 'node:test';
import { problem, reviewFacts } from '../../worker/review.mjs';

const player = (slot, team, hero, more = {}) => ({ slot, team, hero, heroId: slot, won: team === 0, kills: 0, deaths: 0, assists: 0, souls: 30_000, killParticipation: 0.1, items: [], abilities: [], samples: [], deathLog: [], ...more });
const died = (...log) => ({ deaths: log.length, deathLog: log.map(([at, by, back = at + 40]) => ({ at, by, back })) });
/** A 30 minute match of six players. The focus is slot 1 on team 0. */
function facts({ me = {}, foe = {}, other = {}, mates = {}, match = {}, own = null, ...rest } = {}) {
    const players = [player(1, 0, 'Vindicta', { focus: true, ...me }), player(2, 0, 'Haze', mates), player(3, 0, 'Seven', mates), player(4, 0, 'Dynamo', mates), player(5, 1, 'Abrams', foe), player(6, 1, 'Lash', other)];
    return reviewFacts({ match: { durationS: 1800, gameMode: 'Standard', deathLogComplete: true, objectivesKnown: true, ...match }, players, lanes: [], objectives: [], ...rest }, { own, abilities: new Map() });
}
const found = (options, title) => facts(options).moments.find((m) => m.title === title);

test('a death is costly only when an objective falls while the player is away, and the fight was not lost already', () => {
    const me = died([1000, 5]);
    assert.match(found({ me, objectives: [{ team: 1, at: 1030, kind: 'walker' }] }, 'A costly death').detail, /^Walker fell within 30 seconds of your death to Abrams\.$/);
    for (const objective of [{ team: 1, at: 1003 }, { team: 1, at: 1060 }, { team: 1, at: 990 }, { team: 0, at: 1030 }]) {
        assert.equal(found({ me, objectives: [{ kind: 'walker', ...objective }] }, 'A costly death'), undefined);
    }
    const objectives = [{ team: 1, at: 1030, kind: 'walker' }];
    assert.equal(found({ me: died([1000, 5, 1020]), objectives }, 'A costly death'), undefined);
    assert.equal(found({ me: died([1000, 5, 1032]), objectives }, 'A costly death'), undefined);
    assert.equal(found({ me, mates: died([1020, 5]), objectives }, 'A costly death'), undefined);
    assert.equal(found({ me, match: { objectivesKnown: false }, objectives: [{ team: 1, at: 1030, kind: 'walker' }] }, 'A costly death'), undefined);
});

test('a won fight without an objective is a missed chance only while the enemies stay down and the player is alive', () => {
    // Abrams falls twice only to make a fight of three deaths.
    const foes = (back) => ({ foe: died([900, 2, 901], [905, 2, back]), other: died([918, 2, back]) });
    const open = (more) => found({ ...foes(960), ...more }, 'An open map');
    assert.equal(open().kind, 'missed');
    assert.equal(open(foes(930)), undefined);
    assert.equal(open({ me: died([910, 5]) }), undefined);
    assert.equal(open({ objectives: [{ team: 0, at: 1005, kind: 'midboss' }] }), undefined);
    assert.equal(open({ match: { durationS: 960 } }), undefined);
});

test('kills in a won fight, deaths to one hero, a late item and a hard lane are told with their numbers', () => {
    const won = { foe: died([905, 1], [915, 1]), other: died([930, 2]) };
    assert.equal(found(won, 'A fight your team won').big, '2 kills');
    // Not when the player fell in it, an own objective went down meanwhile, or the same fight was lost a moment before.
    assert.equal(found({ ...won, me: died([910, 5]) }, 'A fight your team won'), undefined);
    assert.equal(found({ ...won, objectives: [{ team: 1, at: 912, kind: 'walker' }] }, 'A fight your team won'), undefined);
    assert.equal(found({ ...won, mates: died([888, 5]) }, 'A fight your team won'), undefined);
    // An objective lost soon after the fight is told too, and a trade that was not a gain is no win.
    const trade = (...own) => found({ ...won, objectives: [{ team: 0, at: 950, kind: 'walker' }, { team: 0, at: 960, kind: 'shrine' }, ...own.map((kind) => ({ team: 1, at: 980, kind }))] }, 'A fight your team won');
    assert.match(trade('guardian').detail, /Walker and Shrine followed\. The enemy team took Guardian\.$/);
    assert.equal(trade('guardian', 'walker'), undefined);
    assert.equal(trade('patron-shield'), undefined);
    const abrams = found({ me: died([300, 5], [600, 5], [1200, 5], [1500, 6]) }, 'Abrams had your number');
    assert.equal(abrams.detail, '3 of your 4 deaths were to Abrams: 5:00, 10:00, 20:00.');
    assert.equal(abrams.goal, 'Die to Abrams at most once.');
    const item = (at) => ({ items: [{ id: 9, name: 'Boundless Spirit', tier: 4, at }] });
    assert.equal(found({ me: item(1500), mates: item(900) }, 'A late big item').goal, 'First tier 4 item by 15:00.');
    assert.equal(found({ me: item(800), mates: item(900) }, 'First to a big item').kind, 'good');
    const lanes = [{ name: 'York', at: 540, lead: -2000, slots: [[1, 2], [5, 6]] }];
    assert.equal(found({ lanes }, 'A hard lane').detail, 'Your side of York, with Haze, was behind Abrams and Lash at 9:00.');
    assert.equal(found({ lanes: [{ ...lanes[0], lead: 2000 }] }, 'You won your lane').big, '+2,000 souls');
});

test('there is always one card that went well, in time order, with at most seven', () => {
    const bad = facts({ me: { ...died([200, 5], [260, 5], [320, 5], [700, 6], [1000, 5], [1400, 5], [1700, 6]), killParticipation: 0 }, objectives: [230, 1030, 1430, 1730].map((at) => ({ team: 1, at, kind: 'walker' })) });
    assert.ok(bad.moments.some((m) => m.kind === 'good'));
    assert.ok(bad.moments.length <= 7);
    assert.deepEqual(bad.moments.map((m) => m.at), bad.moments.map((m) => m.at).sort((a, b) => a - b));
    assert.equal(facts({ match: { deathLogComplete: false } }), null);
});

test('a line may hold no number, no unknown name, no markup and nothing the data cannot show', () => {
    const names = ['Mystic Shot', 'Haze', 'Shot'];
    const check = (line) => problem(line, 'Haze Mystic Shot', names);
    for (const line of ['Haze kept finding you.', 'No one could stop that.', 'Mystic Shot helped you here.', 'Ping an objective and go.']) assert.equal(check(line), null, line);
    assert.equal(problem('Ahead of Seven.', 'Seven', ['Seven']), null);
    assert.equal(problem('Haze again.', 'Abrams', names), 'name Haze');
    for (const line of ['You died 3 times.', 'Three deaths hurt.', 'Twice as good.']) assert.equal(check(line), 'number', line);
    for (const line of ['', ' ', '# Title', '<i>x</i>', 'See https://x.example', 'a\nb', 'x'.repeat(151), null, 5]) assert.equal(check(line), 'form', String(line));
    assert.equal(check('Use wards and voice.'), 'not in the match');
});

test('a slow stretch counts only time alive, and a low letter gets a card of its own', () => {
    const samples = [[180, 1800], [360, 3600], [540, 5400], [720, 6000], [900, 8000]];
    assert.equal(found({ me: { samples } }, 'Your souls slowed down').detail, 'From 9:00 to 12:00. Until then you made 600.');
    assert.equal(found({ me: { samples, ...died([560, 5, 620]) } }, 'Your souls slowed down'), undefined);
    const past = Array.from({ length: 10 }, () => ({ kills: 5, deaths: 5, assists: 5, souls: 60_000, durationS: 1800 }));
    const low = facts({ own: { past, grades: { souls: { tier: 'D' } } } }).moments.find((m) => m.title === 'Below your usual');
    assert.equal(low.detail, 'Souls a minute. Your usual on Vindicta is 2,000.');
});

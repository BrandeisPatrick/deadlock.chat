import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getMatch } from '../../public/js/core/deadlock.js';
import { gatherMatch } from '../../public/js/core/gather.js';
import { packMetadata, readMetadata } from '../../public/js/core/match-record.js';
import { store } from '../../public/js/core/store.js';
import { normalizeMeta } from '../../public/js/lib/match.js';
import { heroDamageBreakdown } from '../../public/js/lib/damage.js';
import { buildDossier } from '../../public/js/lib/dossier.js';
import { buildAnalysisPrompt } from '../../public/js/ai/prompt.js';
import { fightEvidence, movementEvidence } from '../../public/js/ai/movement.js';

const realFetch = globalThis.fetch;
afterEach(async () => { globalThis.fetch = realFetch; await store.clear(); });
const lookup = { hero: (id) => ({ id, name: id === 4 ? 'Lady Geist' : 'Infernus', abilities: [] }), item: () => null, rank: () => null };
const accountId = 912345678;

/** Minimal synthetic record with a sensitive-looking, unknown API field for the export boundary. */
function record() {
    const stats = [{ time_stamp_s: 180, net_worth: 800, player_damage: 120 }, { time_stamp_s: 360, net_worth: 2000, player_damage: 165 }];
    const source = (i, damage, slot = 2) => ({ source_details_index: i, damage_to_players: [{ target_player_slot: slot, damage }] });
    return {
        match_info: {
            match_id: 1234, duration_s: 360, winning_team: 0, game_mode: 1, start_time: 1700000000,
            players: [
                { account_id: accountId, player_slot: 1, hero_id: 4, team: 0, assigned_lane: 1, stats, deaths: 1,
                    death_details: [{ game_time_s: 240, killer_player_slot: 2, death_pos: { x: 5432.78, y: -789.1 } }] },
                { account_id: accountId + 1, player_slot: 2, hero_id: 1, team: 1, assigned_lane: 1 }
            ],
            match_paths: { version: 1, interval_s: 1, paths: [] },
            damage_matrix: {
                sample_time_s: [180, 360],
                source_details: { source_name: ['Bullet', 'Ability', 'ability_test', 'Bullet', 'UnknownAbility'], stat_type: [0, 0, 0, 1, 0] },
                damage_dealers: [{ dealer_player_slot: 1, damage_sources: [
                    source(0, [120, 120]), source(1, [45]), source(2, [45]), source(3, [5]), source(4, [25]),
                    source(1, [999], 0), source(0, [42], 1)
                ] }]
            }
        },
        extra_field: 'only-in-the-raw-file'
    };
}

test('one request supplies an exact offline file, summary and coach, including a future 64-bit literal', async () => {
    const text = JSON.stringify(record(), null, 2).replace('"only-in-the-raw-file"', '18446744073709551615') + '\n';
    let calls = 0;
    globalThis.fetch = async (url) => {
        if (!url.endsWith('/matches/1234/metadata')) return Response.json([]);
        calls++;
        return new Response(text);
    };
    const [first, other] = await Promise.all([getMatch(1234), getMatch(1234)]);
    assert.equal(first.data, other.data);
    assert.equal((await readMetadata(structuredClone(first.data.archive))).text, text);
    const { dossier } = await gatherMatch(1234, { match: first.data, lookup, focusId: accountId });
    const copy = await getMatch(1234);
    assert.equal((await readMetadata(copy.data.archive)).text, text);
    assert.equal(calls, 1);
    assert.equal(dossier.players[0].trajectory.intervals[0].perMinute, 400);
    assert.equal(dossier.players[0].trajectory.deaths[0].sample, null);
    assert.doesNotMatch(JSON.stringify(dossier), /archive|match_paths|damage_matrix|extra_field/);
    const { user } = buildAnalysisPrompt(dossier);
    assert.match(user, /1200 net souls, 400 net souls\/min/);
    assert.match(user, /Ability 45/);
    assert.match(user, /Infernus 165/);
    assert.match(user, /No reliable movement evidence/);
    assert.doesNotMatch(user, /Movement estimates|91234567[89]|5432\.78|-789\.1|18446744073709551615|undefined|NaN/);
});

test('metadata also round trips without compression, and broken archives do not throw', async () => {
    const original = globalThis.CompressionStream;
    try {
        globalThis.CompressionStream = undefined;
        const text = JSON.stringify(record());
        const packed = await packMetadata(text);
        assert.equal(packed, text);
        assert.deepEqual((await readMetadata(packed)).matchPaths, record().match_info.match_paths);
    } finally { globalThis.CompressionStream = original; }
    for (const archive of [undefined, 'bad', '{}', new ArrayBuffer(4)]) assert.equal(await readMetadata(archive), null);
});

test('a v2 scoreboard remains available on failure and upgrades on the next successful visit', async () => {
    const old = normalizeMeta(record());
    for (const player of old.players) delete player.trajectory;
    await store.set('match:2:1234', old);
    globalThis.fetch = async () => new Response('', { status: 404 });
    const offline = await getMatch(1234);
    assert.equal(offline.stale, true);
    assert.equal(offline.data, old);
    assert.equal(await readMetadata(offline.data.archive), null);
    assert.match(buildAnalysisPrompt(buildDossier({ match: old, lookup })).user, /No reliable movement/);
    globalThis.fetch = async () => Response.json(record());
    const fresh = await getMatch(1234);
    assert.equal(fresh.stale, false);
    assert.ok(await readMetadata(fresh.data.archive));
});

test('an offline v3 archive restores unknowns and original event times without refreshing the cache', async () => {
    const text = JSON.stringify(record());
    const old = normalizeMeta(JSON.parse(text));
    old.archive = await packMetadata(text);
    old.players[0].deathLog = [];
    old.players[1].kills = 0;
    const at = 1700000400000;
    await store.set('match:3:1234', old, at);
    globalThis.fetch = async () => new Response('', { status: 404 });

    const saved = await getMatch(1234);
    assert.equal(saved.stale, true);
    assert.equal(saved.at, at);
    assert.equal(saved.data.startMs, 1700000000000);
    assert.deepEqual(saved.data.players[0].deathLog, [{ at: 240, by: 2 }]);
    assert.equal(saved.data.players[1].kills, null);
    assert.equal((await readMetadata(saved.data.archive)).text, text);
    assert.equal(await store.get('match:4:1234'), undefined);
});

test('a mismatched match ID never enters the cache', async () => {
    globalThis.fetch = async () => Response.json(record());
    await assert.rejects(getMatch(4321), /match number/);
    assert.equal(await store.get('match:4:4321'), undefined);
});

test('missing totals, items and objectives stay distinct from explicit zeroes and empty logs', () => {
    const raw = record();
    const info = raw.match_info;
    Object.assign(info.players[0], { kills: 0, net_worth: 2000, items: [] });
    info.objectives = [{ team_objective_id: 1, team: 1, destroyed_time_s: 210 }];
    const read = () => buildDossier({ match: normalizeMeta(raw), lookup, focusId: accountId + 1 });
    const dossier = read();
    const [known, missing] = dossier.players;
    assert.equal(known.purchasesKnown, true);
    assert.equal(missing.purchasesKnown, false);
    for (const field of ['kills', 'deaths', 'assists', 'killParticipation', 'souls', 'soulsPerMin', 'heroDamage', 'healing', 'income']) {
        assert.equal(missing[field], null, field);
    }
    assert.deepEqual(dossier.teams.map((t) => t.kills), [0, null]);
    assert.deepEqual(dossier.teams.map((t) => t.souls), [2000, null]);
    assert.deepEqual(dossier.teams.map((t) => t.objectives), [null, null]);
    assert.equal(dossier.objectives.length, 1);
    assert.deepEqual(dossier.soulCurve, []);
    assert.deepEqual(dossier.lanes, []);
    const { user } = buildAnalysisPrompt(dossier);
    assert.match(user, /KDA unknown\/unknown\/unknown/);
    assert.match(user, /Items: unavailable/);
    assert.match(user, /Deaths: details unavailable/);
    assert.match(user, /Objective record incomplete/);
    assert.doesNotMatch(user, /KDA 0\/0\/0|Deaths: none|undefined|NaN/);
    info.mid_boss = [];
    assert.deepEqual(read().teams.map((t) => t.objectives), [1, 0]);
});

test('malformed item and income rows leave useful events without invented times or shares', () => {
    const raw = record();
    const p = raw.match_info.players[0];
    p.items = [null, { item_id: 22 }, { game_time_s: 15 }, { item_id: 11, game_time_s: 0 }];
    const stat = p.stats.at(-1);
    stat.gold_sources = [{ source: 2, gold: 10 }, null];
    const read = () => normalizeMeta(raw).players[0];
    const player = read();
    assert.equal(player.purchasesKnown, false);
    assert.deepEqual(player.purchases.map(({ id, at }) => [id, at]), [[11, 0]]);
    assert.equal(player.income, null);
    stat.gold_sources[1] = { source: 2, gold: '20' };
    assert.equal(read().income, null);
    stat.gold_sources[1] = { source: 2, gold_orbs: 20 };
    assert.equal(read().income.lane, 30);
});

test('unattributed objectives never count for a default team or erase valid events', () => {
    const raw = record();
    const m = raw.match_info;
    const guardian = { team_objective_id: 1, destroyed_time_s: 170 };
    const boss = { destroyed_time_s: 110 };
    for (const [key, invalid] of [
        ['objectives', null], ['objectives', guardian], ['objectives', { ...guardian, team: 3 }],
        ['mid_boss', null], ['mid_boss', boss], ['mid_boss', { ...boss, team_claimed: 2 }]
    ]) {
        m.objectives = [{ ...guardian, team: 0 }];
        m.mid_boss = [{ ...boss, team_killed: 1, team_claimed: 0 }];
        m[key].push(invalid);
        const dossier = buildDossier({ match: normalizeMeta(raw), lookup });
        assert.equal(dossier.match.objectivesKnown, false);
        assert.deepEqual(dossier.teams.map((t) => t.objectives), [null, null]);
        assert.deepEqual(dossier.objectives.map((o) => [o.at, o.team]), [[110, 0], [170, 1]]);
    }
});

test('unrecorded match or round winners never produce inferred wins or losses', () => {
    const raw = record();
    const m = raw.match_info;
    m.game_mode = 4;
    m.street_brawl_rounds = [{ winning_team: 0, round_duration_s: 100 }, null];
    for (const winner of [undefined, null, 2]) {
        m.winning_team = winner;
        const dossier = buildDossier({ match: normalizeMeta(raw), lookup });
        assert.equal(dossier.match.winner, null);
        assert.equal(dossier.match.rounds, null);
        assert.ok([...dossier.players, ...dossier.teams].every((p) => p.won === null));
        assert.ok(dossier.teams.every((t) => t.rounds === null));
        const { user } = buildAnalysisPrompt(dossier);
        assert.match(user, /Winner: unknown/);
        assert.doesNotMatch(user, /NaN|undefined|\(won\)|\(lost\)|winning team|losing team/);
    }
});

test('three recorded deaths do not imply a fight result when another death is missing', () => {
    const raw = record();
    const [a, b] = raw.match_info.players;
    Object.assign(b, { deaths: 1, stats: a.stats });
    raw.match_info.players.push(
        { ...a, player_slot: 3, account_id: accountId + 2, death_details: [{ game_time_s: 248, killer_player_slot: 2 }] },
        { ...b, player_slot: 4, account_id: accountId + 3, death_details: [{ game_time_s: 256, killer_player_slot: 1 }] }
    );
    const read = () => buildDossier({ match: normalizeMeta(raw), lookup });
    const partial = read();
    assert.equal(partial.match.deathLogComplete, false);
    assert.deepEqual(partial.fights, []);
    assert.deepEqual(partial.lanes[0].kills, [null, null]);
    assert.match(buildAnalysisPrompt(partial).user, /Incomplete death log/);
    b.deaths = 0;
    const complete = read();
    assert.equal(complete.match.deathLogComplete, true);
    assert.deepEqual(complete.fights, [{ from: 240, to: 256, lost: [2, 1], winner: 1 }]);
    assert.deepEqual(complete.lanes[0].kills, [1, 2]);
});

test('checkpoint conflicts keep the counter and count credited events only in (from, to]', () => {
    const raw = record();
    const [a, b] = raw.match_info.players;
    a.kills = 1;
    a.death_details[0].game_time_s = 360;
    Object.assign(a.stats[0], { kills: 0, deaths: 0 });
    Object.assign(a.stats[1], { kills: 1, deaths: 0 });
    Object.assign(b, { deaths: 1, kills: 1, death_details: [{ game_time_s: 180, killer_player_slot: 1 }] });
    const match = normalizeMeta(raw);
    const read = () => buildDossier({ match, lookup, focusId: accountId });
    const dossier = read();
    const [interval] = dossier.players[0].trajectory.intervals;
    assert.deepEqual([interval.kills, interval.deaths], [1, 0]);
    assert.deepEqual([interval.loggedKills, interval.loggedDeaths], [0, 1]);
    assert.equal(match.players[0].trajectory.intervals[0].loggedKills, undefined);
    const { user } = buildAnalysisPrompt(dossier);
    assert.match(user, /0 credited kills \(checkpoint counter changed by 1\)/);
    assert.match(user, /1 logged deaths \(checkpoint counter changed by 0\)/);
    // When the scoreboard and log disagree, the partial log cannot override an interval.
    Object.assign(match.players[0], { kills: 2, deaths: 2 });
    const [partial] = read().players[0].trajectory.intervals;
    assert.equal(partial.loggedKills, undefined);
    assert.equal(partial.loggedDeaths, undefined);
});

test('alternate abilities stay in purchase order with unlocks and upgrades distinguished', () => {
    const raw = record();
    raw.match_info.players[0].items = [
        { item_id: 22, game_time_s: 204, upgrade_id: 12 },
        { item_id: 11, game_time_s: 15 },
        { item_id: 33, game_time_s: 60 },
        { item_id: 22, game_time_s: 130 }
    ];
    const assets = {
        ...lookup,
        hero: (id) => ({ ...lookup.hero(id), abilities: [{ id: 11, name: 'Primary' }] }),
        item: (id) => id === 22 ? { name: 'Alternate', type: 'ability' } : null
    };
    const dossier = buildDossier({ match: normalizeMeta(raw), lookup: assets, focusId: accountId });
    assert.deepEqual(dossier.players[0].abilities, [
        { id: 11, name: 'Primary', at: 15, upgrade: false },
        { id: 22, name: 'Alternate', at: 130, upgrade: false },
        { id: 22, name: 'Alternate', at: 204, upgrade: true }
    ]);
    assert.deepEqual(dossier.players[0].items, []);
    assert.match(buildAnalysisPrompt(dossier).user, /0:15 Primary unlocked; 2:10 Alternate unlocked; 3:24 Alternate \+/);
});

test('hero damage includes only verified enemy category totals, with no duplicate individual or healing rows', () => {
    const info = record().match_info;
    const p = info.players[0];
    assert.deepEqual(heroDamageBreakdown(info, p), { byType: { Bullet: 120, Ability: 45 }, byTarget: [{ slot: 2, damage: 165 }] });
    const matrix = info.damage_matrix;
    p.stats[1].player_damage++;
    assert.equal(heroDamageBreakdown(info, p), null);
    p.stats[1].player_damage--;
    matrix.sample_time_s.pop();
    assert.equal(heroDamageBreakdown(info, p), null);
    matrix.sample_time_s.push(360);
    matrix.damage_dealers.push(matrix.damage_dealers[0]);
    assert.equal(heroDamageBreakdown(info, p), null);
    info.damage_matrix = null;
    assert.equal(heroDamageBreakdown(info, p), null);
});

test('the coach keeps a death on the game clock and leaves unknown nearby players uncounted', () => {
    const death = {
        at: 2063, sample: 2089, health: 2, combat: 'Player combat', movement: 'Normal',
        travel: 77.6, allies: null, enemies: { near: 1, known: 1, total: 6 }, x: 6543, y: -6543
    };
    const hero = { hero: 'Lady Geist', focus: true, trajectory: { deaths: [death, { ...death, at: 2072, sample: null }] } };
    const text = movementEvidence([hero]).join('\n');
    assert.match(text, /34:23 Lady Geist died, 2% last live health, Player combat, movement Normal/);
    assert.match(text, /enemies within 25 m 1 of 1 tracked \(6 total\)/);
    assert.doesNotMatch(text, /34:49|34:32|6543|allies within|isolated|2089/);
    const team = movementEvidence([{ ...hero, focus: false }]).join('\n');
    assert.match(team, /34:23 Lady Geist/);
});

test('only credited fight events are attributed, in time order', () => {
    const players = [
        { focus: true, hero: 'Lady Geist', slot: 1, team: 0, deathLog: [{ at: 120, by: 2 }] },
        { hero: 'Infernus', slot: 2, team: 1, deathLog: [{ at: 110, by: 1 }, { at: 123, by: null }] }
    ];
    const [text] = fightEvidence([{ from: 110, to: 123, lost: [1, 2] }], players);
    assert.match(text, /1:50 killed Infernus, 2:00 died to Infernus/);
    assert.doesNotMatch(text, /2:03 killed|absent/);
});

test('malformed or missing events stay unknown and Brawl has no farm or objective advice', () => {
    const raw = record();
    const p = raw.match_info.players[0];
    p.stats[0].net_worth = null;
    p.stats.unshift(null);
    p.death_details.push(null, { killer_player_slot: 1 });
    const match = normalizeMeta(raw);
    assert.deepEqual(match.players[0].deathLog, [{ at: 240, by: 2 }]);
    assert.equal(match.players[0].trajectory.intervals[0].souls, null);
    const prompt = () => buildAnalysisPrompt(buildDossier({ match: normalizeMeta(raw), lookup, focusId: accountId })).user;
    assert.doesNotMatch(prompt(), /3:00 0, 6:00|NaN|undefined/);
    raw.match_info.game_mode = 4;
    assert.doesNotMatch(prompt(), /net souls|last hits|objective damage|Souls over time|denies/);
});

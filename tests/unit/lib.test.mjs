import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, compact, esc, html, plural, points, safeUrl, signed, timeAgo } from '../../public/js/lib/format.js';
import { parseOldQuery, parseQuery, toAccountId, toSteamId64 } from '../../public/js/lib/steam-id.js';
import { normalizeHistory, streak, summarize, byHero } from '../../public/js/lib/history.js';
import { counterRows, createDraftModel, expectedAgainst, heroRates, PRIOR_MATCHES, shrink, synergyRows } from '../../public/js/lib/stats.js';
import { abilityText, slimHero, slimItem } from '../../public/js/lib/slim.js';

test('html escapes interpolated values, attributes and nested arrays', () => {
    const name = '<img src=x onerror="alert(1)">`\'';
    const out = String(html`<b title="${name}">${name}</b>${[html`<i>${name}</i>`, name]}`);
    assert.ok(!out.includes('<img'));
    assert.ok(!/title="[^"]*[<>`'][^"]*"/.test(out));
    assert.equal(String(html`${null}${undefined}${false}${true}${0}`), '0');
    assert.equal(esc('&lt;'), '&amp;lt;');
});

test('safeUrl allows https and same-origin only', () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'http://x.test/', '//evil.test/x', ' javascript:x', null]) assert.equal(safeUrl(bad), '');
    for (const good of ['https://x.test/a.png', '/icon.svg', '#/player/1']) assert.equal(safeUrl(good), good);
});

test('numbers', () => {
    assert.equal(points(0.0123), '+1.2');
    assert.equal(points(-0.0123), '−1.2');
    assert.equal(points(-0.0001), '0.0');
    assert.equal(points(NaN), '–');
    assert.equal(compact(999), '999');
    assert.equal(compact(1234), '1.2k');
    assert.equal(compact(-54473), '-54k');
    assert.equal(signed(-1200), '−1,200');
    assert.equal(clock(2149), '35:49');
    assert.equal(clock(59.6), '1:00');
    assert.equal(plural(1, 'match', 'matches'), '1 match');
    assert.equal(timeAgo(1000, 1000 + 3600_000), '1h ago');
});

test('Steam ids round-trip and queries are recognised', () => {
    assert.equal(toAccountId('76561198116037140'), 155771412);
    assert.equal(toSteamId64(155771412), '76561198116037140');
    assert.deepEqual(parseQuery(' 76561198116037140 '), { type: 'account', accountId: 155771412 });
    assert.deepEqual(parseQuery('https://steamcommunity.com/profiles/76561198116037140/?l=x'), { type: 'account', accountId: 155771412 });
    assert.deepEqual(parseQuery('steamcommunity.com/id/TheDolanizor/'), { type: 'vanity', vanity: 'TheDolanizor' });
    assert.deepEqual(parseQuery('[U:1:155771412]'), { type: 'account', accountId: 155771412 });
    assert.deepEqual(parseQuery('159225071'), { type: 'number', number: 159225071 });
    assert.deepEqual(parseQuery('1234'), { type: 'name', name: '1234' });
    assert.deepEqual(parseQuery('🔥 fire'), { type: 'name', name: '🔥 fire' });
    assert.equal(parseQuery('   ').type, 'empty');
    assert.equal(parseQuery('76561190000000000').type, 'name');
    assert.deepEqual(parseQuery('steamcommunity.com/id/%E0%A4%A'), { type: 'vanity', vanity: '%E0%A4%A' });
});

const row = (id, team, result, extra = {}) => ({ match_id: id, hero_id: 1, player_team: team, match_result: result, player_kills: 4, player_deaths: 2, player_assists: 6, net_worth: 30000, last_hits: 120, match_duration_s: 1800, start_time: id, ...extra });

test('history: wins, order, duplicates, summary', () => {
    const matches = normalizeHistory([row(1, 0, 1), row(3, 1, 1), row(2, 0, 0), row(3, 1, 1), null, {}]);
    assert.deepEqual(matches.map((m) => [m.matchId, m.win]), [[3, true], [2, true], [1, false]]);
    assert.equal(streak(matches), 2);
    assert.equal(streak([...matches].reverse()), -1);
    const summary = summarize(matches);
    assert.equal(summary.wins, 2);
    assert.equal(summary.kda, 5);
    assert.equal(summary.soulsPerMin, 1000);
    assert.equal(byHero(matches)[0].matches, 3);
    assert.ok(Number.isNaN(summarize([]).winRate));
    assert.deepEqual(normalizeHistory({ error: 'x' }), []);
});

test('history: a match that was not scored is neither a win nor a loss', () => {
    const matches = normalizeHistory([row(4, 0, 0), row(3, 0, 1, { player_match_outcome: 5, player_deaths: 8 }), row(2, 0, 0), row(1, 0, 1)]);
    const summary = summarize(matches);
    assert.deepEqual([summary.matches, summary.scored, summary.wins, summary.losses, summary.winRate], [4, 3, 2, 1, 2 / 3]);
    assert.equal(summary.streak, 2);
    assert.equal(summary.kda, 40 / 14, 'its kills and deaths still count');
    assert.ok(Number.isNaN(summarize([matches[1]]).winRate));
    assert.equal(streak([matches[1]]), 0);
});

test('searches saved by the old site are read by its own rules', () => {
    assert.deepEqual(parseOldQuery('155771412'), { accountId: 155771412 });
    assert.deepEqual(parseOldQuery(' 76561198116037140 '), { accountId: 155771412 });
    assert.deepEqual(parseOldQuery('https://steamcommunity.com/id/gabe/'), { vanity: 'gabe' });
    assert.deepEqual(parseOldQuery('some_name-1'), { vanity: 'some_name-1' });
    for (const nothing of ['', null, 'two words', '9999999999']) assert.deepEqual(parseOldQuery(nothing), {});
});

const heroStats = [{ hero_id: 1, wins: 55000, matches: 100000 }, { hero_id: 2, wins: 50000, matches: 100000 }, { hero_id: 3, wins: 45000, matches: 100000 }, { hero_id: 9, wins: 3, matches: 5 }];
const versus = (a, b, wins, matches) => ({ hero_id: a, enemy_hero_id: b, wins, matches_played: matches, networth: 0, enemy_networth: 0, kills: 0, deaths: 0, assists: 0, enemy_kills: 0, enemy_deaths: 0, last_hits: 0, enemy_last_hits: 0, denies: 0, enemy_denies: 0 });

test('matchup edge is measured against hero strength, not 50%', () => {
    const rates = heroRates(heroStats);
    assert.ok(!rates.has(9));
    const expected = expectedAgainst(0.55, 0.45);
    assert.ok(Math.abs(expected - 0.599) < 0.001);
    const rows = counterRows([versus(1, 3, 59900, 100000), versus(1, 2, 60000, 100000), versus(1, 9, 5, 5), versus(1, 1, 5, 10)], rates, 1);
    assert.deepEqual(rows.map((r) => r.heroId), [2, 3]);
    assert.ok(Math.abs(rows[1].edge) < 0.001);
    // 5 points above expectation, over 100,000 matches and 15,000 of prior weight
    assert.ok(Math.abs(rows[0].edge - 0.05 * (100 / 115)) < 0.001);
    assert.ok(rows[0].edgeMargin < 0.003);
    assert.equal(shrink(0.1, PRIOR_MATCHES), 0.05);
});

test('synergy rows find the partner on either side', () => {
    const rows = synergyRows([{ hero_id1: 1, hero_id2: 2, wins: 6000, matches_played: 10000 }, { hero_id1: 3, hero_id2: 1, wins: 400, matches_played: 1000 }], heroRates(heroStats), 1);
    assert.deepEqual(rows.map((r) => r.heroId), [2, 3]);
    assert.ok(rows[1].lowSample === false && rows[1].edge < 0);
});

test('draft model is symmetric and ranks suggestions', () => {
    const model = createDraftModel({ heroStats, counters: [versus(1, 2, 58000, 100000), versus(2, 1, 42000, 100000)], synergy: [] });
    assert.equal(model.predict([], []).chance, 0.5);
    const a = model.predict([1], [2]).chance;
    const b = model.predict([2], [1]).chance;
    assert.ok(Math.abs(a + b - 1) < 1e-9);
    assert.ok(a > 0.55);
    assert.equal(model.suggest([], [2])[0].heroId, 1);
    assert.ok(!model.suggest([1], [2]).some((s) => s.heroId === 1 || s.heroId === 2));
});

test('ability text is plain and short', () => {
    assert.equal(abilityText({ description: { desc: '<b>Dash</b> forward,\n\n gaining {s:Speed} speed .' } }), 'Dash forward, gaining speed.');
    assert.ok(abilityText({ description: { desc: 'word '.repeat(100) } }).length <= 201);
    assert.equal(abilityText({}), '');
});

test('a broken picture address is passed over for the next one', () => {
    const at = (name) => `https://assets-bucket.deadlock-api.com/images/${name}`;
    const broken = at('panorama:""');
    assert.equal(slimItem({ id: 1, name: 'Toughness', shop_image_webp: broken, image_webp: at('health.webp') }).icon, at('health.webp'));
    assert.equal(slimItem({ id: 1, name: 'Toughness', shop_image_webp: broken }).icon, '');
    assert.equal(slimHero({ id: 1, name: 'Haze', images: { icon_image_small_webp: broken, minimap_image_webp: at('haze_mm.webp') } }).icon, at('haze_mm.webp'));
});

test('an event item without a name gets a readable one and stays out of the shop list', () => {
    const row = slimItem({ id: 1, name: 'upgrade_ghost_of_christmas_yet_to_come', shopable: true });
    assert.equal(row.name, 'Ghost of Christmas yet to Come');
    assert.equal(row.shopable, false);
    assert.equal(slimItem({ id: 2, name: 'Extra Regen', shopable: true }).name, 'Extra Regen');
});

test('kinds of heroes come from what players make on them', async () => {
    const { heroKinds } = await import('../../public/js/lib/kinds.js');
    const heroes = [...Array.from({ length: 10 }, (_, i) => ({ id: i + 1, playable: true, complexity: (i % 4) + 1 })), { id: 11, playable: false, complexity: 1 }];
    // The later the hero, the more souls and the less damage taken. The last one heals teammates.
    const rows = heroes.map(({ id }) => ({ bucket: id, net_worth_per_min: { avg: 1000 + id }, player_damage_taken_per_min: { avg: 1000 - id }, teammate_healing: { avg: id === 10 ? 5000 : 0 }, teammate_barriering: { avg: 10 } }));
    const kinds = heroKinds(heroes, rows), who = (kind) => [...kinds].filter(([, all]) => all.includes(kind)).map(([id]) => id);
    assert.deepEqual([who('carry'), who('tank'), who('support')], [[7, 8, 9], [1, 2], [10]]);
    assert.deepEqual([who('easy'), who('hard')], [[1, 5, 9], [3, 4, 7, 8]]);
    for (const nothing of [null, undefined, [], [null]]) assert.deepEqual(heroKinds(heroes, nothing).get(1), ['easy']);
    // When the averages do not load, the kinds saved with the heroes stand in. Otherwise the newest numbers count.
    const saved = heroes.map((hero) => ({ ...hero, kinds: ['tank', 'nonsense'] }));
    assert.deepEqual(heroKinds(saved, null).get(1), ['tank', 'easy']);
    assert.deepEqual(heroKinds(saved, rows), kinds);
});

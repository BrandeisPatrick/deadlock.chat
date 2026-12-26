// Run on the local Pages preview with public API data. All Anthropic responses are local.
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { isDeepStrictEqual } = require('node:util');
const { browser, viewport } = require('./engine.cjs');
const { project, preview, focus, openSite, offlineMatch, mockReview, fail } = require('./hosted.cjs');

async function download(page, selector, id) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()]);
  assert(file.suggestedFilename().includes(String(id)) && file.suggestedFilename().endsWith('.json'));
  return JSON.parse(await readFile(await file.path(), 'utf8'));
}

async function noOverflow(page) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Page scrolls sideways');
  const panel = page.locator('[data-part="movement"]');
  assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'Movement scrolls sideways');
  assert(!/NaN|undefined|Infinity/.test(await panel.innerText()), 'Invalid movement figures');
}

function checkDossier(dossier, raw) {
  const info = raw.match_info;
  assert.equal(dossier.match.id, info.match_id);
  assert.equal(dossier.players.length, info.players.length);
  assert(!/match_paths|damage_matrix|x_pos|y_pos/.test(JSON.stringify(dossier)), 'Raw data in coach summary');
  for (const p of dossier.players) {
    const source = info.players.find((row) => row.player_slot === p.slot);
    const path = info.match_paths?.paths.find((row) => row.player_slot === p.slot);
    const { samples, interval, intervals, deaths } = p.trajectory;
    if (p.damageBreakdown) {
      const { byType, byTarget } = p.damageBreakdown;
      assert.equal(Object.values(byType).reduce((total, n) => total + n, 0), p.heroDamage);
      assert.equal(byTarget.reduce((total, row) => total + row.damage, 0), p.heroDamage);
    }
    assert.equal(samples, path?.x_pos.length ?? 0);
    assert.equal(interval, info.match_paths?.interval_s ?? null);
    assert.equal(intervals.length, source.stats.length - 1);
    for (const [i, change] of intervals.entries()) {
      const before = source.stats[i], after = source.stats[i + 1];
      assert.equal(change.from, before.time_stamp_s);
      assert.equal(change.to, after.time_stamp_s);
      assert.equal(change.heroDamage, after.player_damage - before.player_damage);
      assert.equal(change.damageTaken, after.player_damage_taken - before.player_damage_taken);
      if (info.game_mode === 4) {
        for (const field of ['souls', 'perMinute', 'objectiveDamage', 'creeps', 'neutrals']) assert.equal(change[field], null);
      } else {
        assert.equal(change.souls, after.net_worth - before.net_worth);
        assert.equal(change.perMinute, Math.round(change.souls * 60 / (change.to - change.from)));
      }
    }
    assert.equal(deaths.length, source.death_details.length);
    for (const death of deaths) {
      const event = source.death_details.find((d) => d.game_time_s === death.at);
      assert.equal(death.x, event.death_pos.x);
      assert.equal(death.y, event.death_pos.y);
      if (death.sample == null) {
        for (const field of ['health', 'travel', 'allies', 'enemies']) assert.equal(death[field], null);
      } else {
        assert.equal(death.health, path.health[death.sample]);
        assert.equal(path.health[death.sample + 1], 0);
      }
    }
  }
}

async function checkControls(page) {
  const player = page.locator('[data-movement-player]');
  const death = page.locator('[data-movement-death]');
  const slider = page.locator('[data-movement-sample]');
  const interval = page.locator('[data-movement-interval]');
  assert.equal(await player.inputValue(), '6');
  assert.equal(await slider.getAttribute('max'), '2175');
  await death.selectOption('0');
  assert.equal(await interval.inputValue(), '0');
  const stats = await page.locator('[data-movement-stats]').innerText();
  assert.match(stats, /1,341/);
  assert.match(stats, /447/);
  await interval.selectOption('1');
  assert.match(await page.locator('[data-movement-stats]').innerText(), /2,849/);
  await death.selectOption('8');
  assert.match(await player.locator('option:checked').innerText(), /Lady Geist/);
  assert.match(await death.locator('option:checked').innerText(), /34:23/);
  assert.equal(await slider.inputValue(), '2089');
  assert.match(await slider.getAttribute('aria-valuetext'), /2% HP/);
  assert.match(await page.locator('[data-movement-activity]').innerText(), /Normal · Player combat/);
  const panel = await page.locator('[data-part="movement"]').innerText();
  assert.match(panel, /#2,089/);
  assert.match(panel, /drift|not.*match clock/i);
  assert.doesNotMatch(panel, /34:49/);
  await page.getByRole('button', { name: 'Next sample' }).click();
  assert.equal(await slider.inputValue(), '2090');
  assert.equal(await death.inputValue(), '-1');
  assert.match(await slider.getAttribute('aria-valuetext'), /No live position/);
  await slider.press('ArrowLeft');
  assert.equal(await slider.inputValue(), '2089');
  await player.selectOption('11');
  const previous = await slider.inputValue();
  await death.selectOption('2');
  assert.equal(await slider.inputValue(), previous, 'Ambiguous death should leave the slider in place');
  await page.getByText('No reliable match', { exact: false }).waitFor();
  assert.doesNotMatch(await page.locator('[data-movement-note]').innerText(), /nearby|within 25|isolated/i);
  await player.selectOption('10');
  assert.equal(await death.count(), 0);
  await page.getByText('No deaths this match.').waitFor();
  await player.selectOption('6');
}

async function run() {
  const base = project(process.env.BASE || preview);
  const b = await browser.launch();
  try {
    const context = await b.newContext(viewport(390, 844));
    const { page, errors } = await openSite(context, base);
    const requests = [];
    page.on('request', (req) => {
      if (/^https:\/\/api\.deadlock-api\.com\/v1\/matches\/\d+\/metadata/.test(req.url())) requests.push(req.url());
    });
    // Compare the actual downloads with the same response the page received, without a second fetch.
    for (const id of [73741806, 157458131, 160963097, 159225071]) {
      const url = 'https://api.deadlock-api.com/v1/matches/' + id + '/metadata';
      const [response] = await Promise.all([
        page.waitForResponse((r) => r.url() === url && r.ok()),
        page.goto(base.href + (id === 160963097 ? '#/match/160963097' : focus.replace('159225071', String(id))))
      ]);
      const original = await response.json();
      // Wait for the Data panel to finish updating before clicking either export.
      await page.locator('[data-export]:enabled').waitFor();
      const raw = await download(page, '[data-export-raw]', id);
      assert(isDeepStrictEqual(raw, original), 'Full export differs from API for match ' + id);
      assert(raw.match_info.damage_matrix.damage_dealers.length);
      assert(Object.keys(raw.match_info.players[0].stats[0]).length >= 51);
      const dossier = await download(page, '[data-export]', id);
      checkDossier(dossier, raw);
      assert.equal(requests.filter((request) => request.startsWith(url)).length, 1);
      await noOverflow(page);
      if (id === 73741806) {
        await page.locator('[data-movement-missing]').waitFor();
        assert.equal(await page.locator('[data-movement-sample], [data-movement-map]').count(), 0);
        await page.locator('[data-movement-stats] dl').waitFor();
        assert.doesNotMatch(await page.locator('[data-movement-note]').innerText(), /nearby|within 25|isolated/i);
        console.log('ok   no paths, no invented positions, recorded checkpoint totals available');
      } else if (id === 157458131) {
        await page.locator('[data-movement-map]').waitFor();
        assert.equal(await page.locator('[data-movement-player] option').count(), 8);
        const panel = await page.locator('[data-part="movement"]').innerText();
        assert.match(panel, /hero damage/i);
        assert.doesNotMatch(panel, /farm|souls|objective damage|creeps/i);
        console.log('ok   Street Brawl shows combat and movement without farm estimates');
      } else if (id === 160963097) {
        const short = dossier.players.find((p) => p.slot === 12);
        assert.equal(short.trajectory.samples, 1306);
        assert.equal(dossier.match.durationS, 1993);
        await page.locator('[data-movement-player]').selectOption('12');
        const slider = page.locator('[data-movement-sample]');
        assert.equal(await slider.getAttribute('max'), '1305');
        await page.locator('[data-movement-death]').selectOption('2');
        assert.equal(await slider.inputValue(), '1303');
        console.log('ok   shortened track ends at its last sample without stretching to match duration');
      } else {
        const { hero, trajectory, damageBreakdown } = dossier.players.find((p) => p.focus);
        const last = trajectory.deaths.at(-1);
        assert.equal(hero, 'Lady Geist');
        assert.equal(damageBreakdown.byType.Ability, 31813);
        assert.deepEqual([last.combat, last.movement], ['Player combat', 'Normal']);
        assert.deepEqual([trajectory.interval, last.at, last.sample, last.health], [1, 2063, 2089, 2]);
        const info = original.match_info;
        assert.equal(info.players.find((p) => p.player_slot === 6).death_details.at(-1).game_time_s, 2063);
        assert.equal(info.match_paths.paths.find((p) => p.player_slot === 6).health[2089], 2);
        assert.equal(dossier.players.find((p) => p.slot === 11).trajectory.deaths.at(-1).sample, null);
        assert.equal(await page.locator('[data-movement-player] option').count(), 12);
        await checkControls(page);
        await page.setViewportSize({ width: 1280, height: 900 });
        await noOverflow(page);
        await checkControls(page);
        console.log('ok   both widths, 12 heroes, movement controls, gaps, ambiguous deaths and checkpoint changes');
        await offlineMatch(page);
        await checkControls(page);
        const saved = await download(page, '[data-export-raw]', id);
        assert(isDeepStrictEqual(saved, original), 'Offline raw export changed');
        checkDossier(await download(page, '[data-export]', id), saved);
        assert.equal(requests.length, 4, 'Expected only one metadata request per match');
        console.log('ok   full metadata and summary match the original response online and offline');
      }
    }
    assert.deepEqual(errors, []);
    await context.close();
    await mockReview(b, base, { edgeCases: true });
  } finally { await b.close(); }
}

run().catch(fail);

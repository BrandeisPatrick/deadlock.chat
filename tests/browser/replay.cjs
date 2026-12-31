// The map replay against the recorded kills: what is on the screen at the time of each one, and the controls.
const assert = require('node:assert/strict');
const { base, run } = require('./lib.cjs');
const { unfold } = require('./engine.cjs');

const VIEW = 11300, METRE = 39.37;
const seek = (p, at) => p.locator('[data-replay-time]').evaluate((e, value) => { e.value = value; e.dispatchEvent(new Event('input', { bubbles: true })); }, at);
const clock = async (p) => { const [m, s] = (await p.locator('[data-replay-clock]').innerText()).split(' / ')[0].split(':').map(Number); return m * 60 + s; };

async function open(p, id, query = '') {
  const [response] = await Promise.all([p.waitForResponse((r) => r.url().endsWith(`/matches/${id}/metadata`) && r.ok()), p.goto(`${base}#/match/${id}${query}`)]);
  const { match_info: info } = await response.json();
  await unfold(p, 'replay');
  p.setDefaultTimeout(10000);
  return info;
}

/** Metres between the marker of a player and a recorded place. */
const miss = (p, slot, at) => p.locator(`[data-replay-hero="${slot}"]`).evaluate((e, [x, y, view, metre]) => {
  const units = (v) => parseFloat(v) / 100 * 2 * view - view;
  return e.hidden ? Infinity : Math.hypot(units(e.style.left) - x, units(e.style.top) + y) / metre;
}, [at.x, at.y, VIEW, METRE]);

async function layout(p) {
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Page scrolls sideways');
  for (const box of await p.locator('.replay :is(button, input, select)').evaluateAll((all) => all.map((e) => ({ name: e.getAttribute('aria-label') || e.textContent.slice(0, 20), w: e.offsetWidth, h: e.offsetHeight })))) assert(box.w >= 44 && box.h >= 44, `Small tap target: ${JSON.stringify(box)}`);
}

async function standard(p) {
  const info = await open(p, 159225071, '?focus=187900814');
  await p.locator('[data-replay-hero]').first().waitFor({ state: 'attached' });
  assert.equal(await p.locator('[data-replay-hero]:visible').count(), 12);
  await p.waitForFunction(() => document.querySelector('.replay-ground').naturalWidth > 0);
  assert.equal(await p.locator('[data-replay-follow] option:checked').innerText(), 'Lady Geist · Team 1');
  await layout(p);

  const killers = [];
  for (const victim of info.players) for (const d of victim.death_details) {
    await seek(p, d.game_time_s);
    assert(await miss(p, victim.player_slot, d.death_pos) < 0.5, 'A death is not where it was recorded');
    assert(await p.locator(`[data-replay-hero="${victim.player_slot}"]`).evaluate((e) => e.classList.contains('is-down')));
    // Slot 0 is no hero, for example a Guardian.
    if (d.killer_player_slot) killers.push(await miss(p, d.killer_player_slot, d.killer_pos));
  }
  const near = killers.filter((m) => m <= 10).length / killers.length;
  assert(near >= 0.8, `Only ${Math.round(near * 100)}% of the killers are within 10 m`);
  console.log(`ok   every death in place, ${Math.round(near * 100)}% of ${killers.length} killers within 10 m`);

  await seek(p, 2063);
  assert.match(await p.locator('[data-replay-feed]').innerText(), /34:23 .+ killed Lady Geist/);
  await p.locator('[data-replay-death="-1"]').click();
  assert(await clock(p) < 2063);
  await p.locator('[data-replay-death="1"]').click();
  assert.equal(await clock(p), 2063);
  await seek(p, 0);
  assert(await p.locator('[data-replay-death="-1"]').isDisabled());
  await seek(p, info.duration_s);
  assert(await p.locator('[data-replay-death="1"]').isDisabled());

  await seek(p, 600);
  const trail = () => p.locator('[data-replay-trail]').getAttribute('d');
  assert.notEqual(await trail(), '');
  await p.locator('[data-replay-follow]').selectOption('');
  assert.equal(await trail(), '');

  await p.locator('[data-seg="replay-speed"][data-value="45"]').click();
  await p.locator('[data-replay-play]').click();
  await p.waitForTimeout(1000);
  assert(await clock(p) > 620, 'It does not play');
  // A closed section stops, and it is still there when it opens again.
  await p.locator('[data-fold="replay"] > summary').click();
  await unfold(p, 'replay');
  const stopped = await clock(p);
  await p.waitForTimeout(300);
  assert.equal(await clock(p), stopped);
  assert.equal(await p.locator('[data-replay-play]').getAttribute('aria-label'), 'Play');
  await seek(p, info.duration_s - 5);
  await p.locator('[data-replay-play]').click();
  await p.getByRole('button', { name: 'Play', exact: true }).waitFor();
  assert.equal(await clock(p), info.duration_s);
  await p.locator('[data-replay-play]').click();
  await p.waitForTimeout(200);
  assert(await clock(p) < 60, 'Play at the end starts again');
  console.log('ok   time, deaths, follow, speed, play, pause and the end of the match');
}

async function others(p) {
  await open(p, 157458131);
  await p.locator('[data-replay-hero]').first().waitFor({ state: 'attached' });
  assert.equal(await p.locator('[data-replay-hero]').count(), 8);
  await layout(p);
  await open(p, 73741806);
  await p.locator('[data-replay-missing]').waitFor();
  assert.equal(await p.locator('.replay').count(), 0);
  console.log('ok   Street Brawl, and a match without positions says so');
}

(async () => {
  await Promise.all([run(standard), run(standard, { width: 1280, height: 900, mobile: false }), run(others, { width: 360 })]);
})();

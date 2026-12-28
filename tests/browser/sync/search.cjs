const { start } = require('./sim.cjs');
const person = (id, name, n) => ({ account_id: id, personaname: name, avatar: '', avatarmedium: '', avatarfull: '', matches_played_last_30d: n, last_team_avg_badge: 71 });
(async () => {
  let version = 0; let hold = null;
  const lists = [[person(1001, 'frog one', 40), person(1002, 'frog two', 38), person(1003, 'frog three', 5)], [person(1002, 'frog two', 41), person(1001, 'frog one', 40), person(1003, 'frog three', 5)]];
  const s = await start({ other: (u) => (/steam-search/.test(u) ? { body: lists[version] } : /players\/rank/.test(u) ? { body: [1001, 1002, 1003].map((id) => ({ account_id: id, badge: 71, rank: 7, subrank: 1 })) } : null) });
  const { p, c } = s;
  await c.route('**/steam-search*', async (r) => { s.log.push({ at: (s.now - s.T0) / 1000, u: r.request().url().slice(-60) }); if (hold) await hold; r.fallback(); });
  try {
    await p.goto(s.base); await p.waitForSelector('.search input'); await s.step(5);
    const type = async (t) => { await p.fill('.search input', t); await s.step(1, 1); await p.waitForSelector('.search-option'); await s.step(1, 1); };
    const names = () => p.locator('.search-name strong').allInnerTexts();
    await type('frog'); console.log('first', await names()); await p.fill('.search input', '');
    await s.step(62 * 60, 60); version = 1; let release; hold = new Promise((d) => { release = d; });
    await type('frog'); console.log('62 min later, saved list', await names(), (await p.innerText('.search-status')));
    const box = await p.locator('.search-option').first().boundingBox();
    if (process.argv[2] === 'press') {
      await p.mouse.move(box.x + 100, box.y + 20); await p.mouse.down(); release(); hold = null; await new Promise((d) => setTimeout(d, 500)); await s.step(1, 1); console.log('during the press', await names()); await p.mouse.up();
    } else { release(); hold = null; await new Promise((d) => setTimeout(d, 500)); await s.step(1, 1); console.log('list now', await names()); await p.touchscreen.tap(box.x + 100, box.y + 20); }
    await new Promise((d) => setTimeout(d, 500)); await s.step(1, 1);
    console.log('address after tapping the row that said "frog one" (1001):', p.url(), 'panel open', await p.locator('.search-panel').isVisible().catch(() => false)); console.log(s.log.filter((l) => /search/.test(l.u)), s.errs);
  } finally { await s.browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });

// Search names: saved list, then a background refresh that brings more players and other numbers
const { start } = require('./sim.cjs');
const person = (id, name, n) => ({ account_id: id, personaname: name, avatar: '', avatarmedium: '', avatarfull: '', matches_played_last_30d: n, last_team_avg_badge: 71 });
(async () => {
  let version = 0; let hold = null; const rankAsked = [];
  const lists = [[person(1001, 'frog one', 40), person(1002, 'frog two', 38)], [person(1003, 'frog three', 60), person(1002, 'frog two', 41), person(1001, 'frog one', 40), person(1004, 'frog four', 5)]];
  const s = await start({ other: (u) => (/steam-search/.test(u) ? { body: lists[version] } : /players\/rank/.test(u) ? (rankAsked.push(decodeURIComponent(u.split('=')[1])), { body: decodeURIComponent(u.split('=')[1]).split(',').map((id) => ({ account_id: +id, badge: 71, rank: 7, subrank: 1 })) }) : null) });
  const { p, c } = s;
  await c.route('**/steam-search*', async (r) => { if (hold) await hold; r.fallback(); });
  try {
    await p.goto(s.base); await p.waitForSelector('.search input'); await s.step(5);
    const type = async (t) => { await p.fill('.search input', t); await s.step(1, 1); await p.waitForSelector('.search-option'); await s.step(1, 1); };
    const rows = () => p.evaluate(() => [...document.querySelectorAll('.search-option')].map((e) => `${e.id} ${e.getAttribute('aria-selected')} ${e.innerText.replace(/\n+/g, ' / ')} rank:${e.querySelector('[data-rank]')?.innerHTML ? 'yes' : 'NO'}`));
    const status = () => p.evaluate(() => document.querySelector('.search-status').innerText + ' | active ' + document.querySelector('.search input').getAttribute('aria-activedescendant'));
    await type('frog'); console.log('first', await rows(), await status()); await p.fill('.search input', '');
    await s.step(62 * 60, 60); version = 1; let release; hold = new Promise((d) => { release = d; });
    await type('frog'); await p.focus('.search input'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown');
    console.log('62 min later, saved list', await rows(), await status());
    release(); hold = null; await new Promise((d) => setTimeout(d, 500)); await s.step(10, 1); await new Promise((d) => setTimeout(d, 500));
    console.log('refreshed', await rows(), await status()); console.log('rank requests', rankAsked);
    await p.screenshot({ path: __dirname + '/out/names.png' });
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); console.log('down twice', await rows(), await status());
    await p.keyboard.press('Enter'); await new Promise((d) => setTimeout(d, 500)); console.log(p.url(), await p.evaluate(() => localStorage.deadlock_recent_searches), s.errs);
  } finally { await s.browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });

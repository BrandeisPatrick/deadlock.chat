const { start } = require('./sim.cjs');
const person = (id, name, n) => ({ account_id: id, personaname: name, avatar: '', avatarmedium: '', avatarfull: '', matches_played_last_30d: n, last_team_avg_badge: 71 });
(async () => {
  let version = 0;
  const old = Array.from({ length: 10 }, (_, i) => person(1001 + i, 'frog ' + i, 40 - i));
  const lists = [old, [person(2000, 'frog', 90), ...old.slice(0, 9)]];
  const s = await start({ other: (u) => (/steam-search/.test(u) ? { body: lists[version] } : /players\/rank/.test(u) ? { body: decodeURIComponent(u.split('=')[1]).split(',').map((id) => ({ account_id: +id, badge: 71, rank: 7, subrank: 1 })) } : null) });
  const { p } = s;
  try {
    await p.goto(s.base); await p.waitForSelector('.search input'); await s.step(5);
    const type = async (t) => { await p.fill('.search input', t); await s.step(1, 1); await p.waitForSelector('.search-option'); await s.step(5, 1); await new Promise((d) => setTimeout(d, 500)); };
    const rows = () => p.evaluate(() => [...document.querySelectorAll('.search-name strong')].map((e) => e.innerText).join(', ') + ' | ' + document.querySelector('.search-status').innerText);
    await type('frog'); console.log('day 1:', await rows()); await p.fill('.search input', '');
    await s.step(24 * 3600, 3600); version = 1; await type('frog'); console.log('day 2, answer has arrived:', await rows());
    await s.step(30, 5); console.log('30 s later:', await rows());
    await p.fill('.search input', ''); await type('frog'); console.log('typed again:', await rows());
  } finally { await s.browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });

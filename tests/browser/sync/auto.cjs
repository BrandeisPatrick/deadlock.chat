// No clicks: tab 1 fails at start, tab 2 succeeds later, back to tab 1 after 6 minutes
const { start } = require('./sim.cjs');
(async () => {
  const s = await start({ history: () => [] }); const { p, c } = s; let up = false; let asked = 0;
  const real = (ms) => new Promise((d) => setTimeout(d, ms));
  await c.route('**/api/steam-user*', (r) => { asked += 1; return up ? r.fulfill({ status: 200, contentType: 'application/json', body: '{"deadlockAccountId":555}' }) : r.fulfill({ status: 502, body: '{}' }); });
  await c.addInitScript(() => { if (!localStorage.getItem('seed')) { localStorage.setItem('seed', '1'); localStorage.setItem('deadlock_saved_profiles', JSON.stringify([{ id: 1, name: 'Mine', query: '155771412' }, { id: 3, name: 'Gabe', query: 'https://steamcommunity.com/id/somebody' }])); } });
  const text = async (t) => (await t.locator('[data-list]').innerText()).replace(/\n+/g, ' | ');
  try {
    await p.goto(s.base); await p.waitForSelector('[data-migrate]'); console.log('tab 1', await text(p));
    up = true; const q = await c.newPage(); await q.goto(s.base); await q.waitForTimeout(1500); console.log('tab 2 opened later', await text(q)); await q.close();
    const before = asked; await s.step(660, 10); await real(300); console.log('tab 1, 11 minutes later', await text(p), 'lookups', asked - before);
  } finally { await s.browser.close(); }
})();

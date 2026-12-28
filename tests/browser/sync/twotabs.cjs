const { run, base } = require('../lib.cjs');
run(async (p, c) => {
  let up = false; const asked = [];
  await c.route('**/api/steam-user*', (r) => { asked.push(r.request().url().split('=')[1]); return up ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ deadlockAccountId: 187900814 }) }) : r.fulfill({ status: 502, body: '{}' }); });
  await c.route('**/match-history*', (r) => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '[]' }));
  await c.addInitScript(() => { if (!localStorage.getItem('seed')) { localStorage.setItem('seed', '1'); localStorage.setItem('deadlock_saved_profiles', JSON.stringify([{ id: 1, name: 'Mine', query: '155771412' }, { id: 3, name: 'Gabe', query: 'https://steamcommunity.com/id/somebody' }])); } });
  await p.goto(base + '#/'); await p.waitForSelector('[data-migrate]');
  const q = await c.newPage(); await q.goto(base + '#/'); await q.waitForSelector('[data-migrate]');
  const line = async (t) => (await t.locator('[data-list]').innerText()).replace(/\n+/g, ' | ');
  console.log('tab 1', await line(p)); console.log('tab 2', await line(q));
  up = true; const n = asked.length;
  await p.click('[data-migrate]'); await p.waitForTimeout(1500);
  console.log('after Try again in tab 1\n tab 1', await line(p)); console.log(' tab 2', await line(q));
  for (let i = 0; i < 3; i += 1) { await q.click('[data-migrate]'); await q.waitForTimeout(800); }
  console.log('after 3x Try again in tab 2\n tab 2', await line(q)); console.log('storage', await q.evaluate(() => localStorage.deadlock_players_v2 + ' ' + localStorage.deadlock_players_migrated), 'lookups after click', asked.length - n);
  await q.screenshot({ path: __dirname + '/out/twotabs.png' });
});

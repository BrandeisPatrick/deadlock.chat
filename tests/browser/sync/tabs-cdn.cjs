const { start, match } = require('./sim.cjs');
(async () => {
  const NEW = Number(process.argv[2] ?? 330) * 1000; // when the new match appears at the origin
  const s = await start({ history: (i, now) => [...(now >= s.T0 + NEW ? [match(900, s.T0 - 1800e3, 2)] : []), ...Array.from({ length: 5 }, (_, k) => match(800 - k, s.T0 - 86400e3 * (k + 1)))] });
  const { p, c } = s; const at = () => Math.round((s.now - s.T0) / 1000);
  const real = (ms) => new Promise((d) => setTimeout(d, ms));
  try {
    // tab 1 opened at 0
    await p.goto(s.base); await p.evaluate(() => localStorage.setItem('deadlock_players_v2', JSON.stringify([{ accountId: 555, label: 'Friend', avatar: '' }])));
    await p.reload(); await p.waitForSelector('.saved-row'); await s.step(5);
    const hide = (page, v) => page.evaluate((x) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v);
    await hide(p, 'hidden'); await s.step(305);
    // tab 2 opened at 310, in the player page
    const q = await c.newPage(); await q.clock.install({ time: new Date(s.now) }); q.setDefaultTimeout(15000);
    const both = async (sec, by = 5) => { for (let i = 0; i < sec; i += by) { s.now += by * 1000; await p.clock.runFor(by * 1000); await q.clock.runFor(by * 1000); await real(25); } };
    await q.goto(s.base + '#/player/555'); await q.waitForSelector('.match-row'); await both(5);
    const rows = async () => `${await q.locator('.match-row').count()} matches, newest ${await q.locator('.match-row').first().getAttribute('href')} | ${await q.locator('.player-sync').innerText()}`.replace(/\n/g, ' ');
    console.log(at(), 'tab 2 opened     ', await rows());
    await both(50); await q.click('[data-refresh]'); await real(300); await both(5); console.log(at(), 'tab 2 after sync  ', await rows());
    await hide(q, 'hidden'); await both(30); await hide(p, 'visible'); await real(400); await both(5); console.log(at(), 'went to tab 1     ', (await p.locator('.saved-row').innerText()).replace(/\n+/g, ' '));
    await hide(p, 'hidden'); await both(20); await hide(q, 'visible'); await real(200); console.log(at(), 'back in tab 2     ', await rows());
    await q.reload(); await q.waitForSelector('.match-row'); await real(500); await both(5); console.log(at(), 'tab 2 reloaded    ', await rows());
    let last = await rows(); for (let i = 0; i < 80; i += 1) { await both(5); const r = await rows(); if (r.split('|')[0] !== last.split('|')[0]) { console.log(at(), 'changed           ', r); break; } last = r; }
    console.log(s.log.filter((l) => l.id === 555).map((l) => `${l.at}:${l.cache}${l.age}:n${l.n}${/force/.test(l.u) ? ':forced' : ''}`).join(' ')); console.log(s.errs);
  } finally { await s.browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });

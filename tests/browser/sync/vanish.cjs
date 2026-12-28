const { start, match } = require('./sim.cjs');
(async () => {
  const s = await start({ history: (i, now) => [...(now >= s.T0 + 20e3 ? [match(900, s.T0 - 1800e3, 2)] : []), ...Array.from({ length: 5 }, (_, k) => match(800 - k, s.T0 - 86400e3 * (k + 1)))] });
  const { p } = s; const at = () => Math.round((s.now - s.T0) / 1000);
  try {
    await p.goto(s.base); await p.evaluate(() => localStorage.setItem('deadlock_players_v2', JSON.stringify([{ accountId: 555, label: 'Friend', avatar: '' }])));
    s.cdn.clear(); await p.reload(); await p.waitForSelector('.saved-row'); await s.step(40);
    await p.click('#sync'); await p.click('[data-sync]'); await s.step(5); await p.keyboard.press('Escape'); await s.step(5);
    console.log(at(), 'toasts', JSON.stringify(s.toasts));
    await s.step(Number(process.argv[2] ?? 230) - 50);
    await p.goto(s.base + '#/player/555'); await p.waitForSelector('.match-row'); await new Promise((d) => setTimeout(d, 400));
    let last = ''; for (let i = 0; i < 60; i += 1) { const r = await p.evaluate(() => `${document.querySelectorAll('.match-row').length} matches, newest ${document.querySelector('.match-row')?.getAttribute('href')} | ${document.querySelector('.player-sync').innerText}`); if (r !== last) console.log(at(), r); last = r; await s.step(5); }
    console.log(s.log.filter((l) => l.id === 555).map((l) => `${l.at}:${l.cache}${l.age}:n${l.n}${/force/.test(l.u) ? ':forced' : ''}`).join(' ')); console.log(JSON.stringify(s.toasts), s.errs);
  } finally { await s.browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });

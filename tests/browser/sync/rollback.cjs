const { start, match } = require('./sim.cjs');
(async () => {
  const id = 555; let s;
  const newAt = Number(process.argv[2] ?? 20) * 1000; const syncAt = Number(process.argv[3] ?? 40);
  s = await start({ history: (i, now) => [...(now >= s.T0 + newAt ? [match(900, s.T0 - 1800e3, 2)] : []), ...Array.from({ length: 5 }, (_, k) => match(800 - k, s.T0 - 86400e3 * (k + 1)))] });
  const { p } = s;
  try {
    await p.goto(s.base); await p.evaluate(() => { localStorage.setItem('deadlock_players_v2', JSON.stringify([{ accountId: 555, label: 'Friend', avatar: '' }])); });
    // first visit: something is stored already
    await p.reload(); await p.waitForSelector('.saved-row'); await s.step(5);
    const page = process.argv[4] ?? 'player';
    if (page === 'player') { await p.goto(s.base + '#/player/555'); await p.waitForSelector('.match-row'); }
    const rows = () => (page === 'player' ? p.locator('.match-row').count() : p.evaluate(() => document.querySelector('.saved-last').innerText.replace(/\n/g, ' ')));
    const line = () => p.evaluate(() => (document.querySelector('.player-sync')?.innerText ?? '') + ' | pill: ' + document.querySelector('#sync').innerText);
    await s.step(syncAt - 5);
    console.log('before sync', Math.round((s.now - s.T0) / 1000), await rows(), await line());
    if (page === 'player') await p.click('[data-refresh]'); else { await p.click('#sync'); await p.click('[data-sync]'); }
    await s.step(5); console.log('after sync ', Math.round((s.now - s.T0) / 1000), await rows(), await line());
    if (page !== 'player') { await p.keyboard.press('Escape'); await s.step(5); }
    let last = await rows();
    for (let i = 0; i < 70; i += 1) { await s.step(10); const r = await rows(); if (r !== last) { console.log('changed    ', Math.round((s.now - s.T0) / 1000), last, '->', r, await line()); last = r; } }
    console.log(s.log.map((l) => JSON.stringify(l)).join('\n')); console.log('toasts', JSON.stringify(s.toasts)); console.log('errs', s.errs);
  } finally { await s.browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });

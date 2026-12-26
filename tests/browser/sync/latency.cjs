const { start, match } = require('./sim.cjs');
(async () => {
  const newAt = Number(process.argv[2]) * 1000;
  const s = await start({ history: (i, now) => [...(now >= s.T0 + newAt ? [match(900, s.T0 + newAt - 1800e3, 2)] : []), ...Array.from({ length: 5 }, (_, k) => match(800 - k, s.T0 - 86400e3 * (k + 1)))] });
  const { p } = s;
  try {
    await p.goto(s.base); await p.evaluate(() => localStorage.setItem('deadlock_players_v2', JSON.stringify([{ accountId: 555, label: 'Friend', avatar: '' }])));
    s.cdn.clear(); await p.evaluate(() => new Promise((d) => { const r = indexedDB.deleteDatabase('deadlock-chat'); r.onsuccess = r.onerror = r.onblocked = d; }));
    await p.reload(); await p.waitForSelector('.saved-row'); s.log.length = 0; await new Promise((d) => setTimeout(d, 300)); 
    await s.step(21 * 60, 10);
    console.log(process.env.BASE ? 'OLD' : 'NEW', 'match on record at', newAt / 1000, '-> toast at', s.toasts.map((t) => `${t.at}s "${t.t}"`).join(', '), '| requests', s.log.filter((l) => l.id === 555).map((l) => `${l.at}:${l.cache}${l.age}`).join(' '), s.errs.join());
  } finally { await s.browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });

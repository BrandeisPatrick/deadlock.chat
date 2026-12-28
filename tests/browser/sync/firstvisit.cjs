const { start, match } = require('./sim.cjs');
(async () => {
  const age = Number(process.argv[2] ?? 250) * 1000; const mins = Number(process.argv[3] ?? 6);
  const s = await start({ delay: 60, history: (i, now) => Array.from({ length: 5 }, (_, k) => match(i * 10 + k, Date.UTC(2026, 11, 25) - 86400e3 * (k + 1))) });
  const { p } = s;
  // Copies other visitors left at the CDN; every first visit has the same five sample players.
  const API = 'https://api.deadlock-api.com/v1/players/';
  const real = s.cdn.get.bind(s.cdn); const seeded = new Set();
  s.cdn.get = (u) => { if (!/t=/.test(u) && !seeded.has(u)) { seeded.add(u); s.cdn.set(u, { born: s.T0 - age, body: JSON.stringify(s.history ? s.history(Number(u.match(/players\/(\d+)/)[1]), s.now) : []) }); } return real(u); };
  try {
    await p.goto(s.base); await p.waitForSelector('.saved-row'); await new Promise((d) => setTimeout(d, 1500));
    const n0 = s.log.length; console.log('requests in the first moments', n0, 'pill', await p.innerText('#sync'));
    await s.step(mins * 60);
    const per = {}; s.log.forEach((l) => { per[l.at] = (per[l.at] ?? 0) + 1; }); console.log('by second', JSON.stringify(per));
    const ids = {}; s.log.filter((l) => l.at < 5).forEach((l) => { ids[l.id] = (ids[l.id] ?? 0) + 1; }); console.log('per player at start', ids, 'errs', s.errs, 'toasts', s.toasts.length);
  } finally { await s.browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });

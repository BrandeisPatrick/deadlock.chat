const { start, match } = require('./sim.cjs');
(async () => {
  const older = (i, t0) => Array.from({ length: 5 }, (_, k) => match(i * 10 + k, t0 - 86400e3 * (k + 1)));
  const s = await start({ delay: 40, history: (i, now) => [match(i * 10 + 9, Date.UTC(2026, 11, 26, 12) - 2400e3, 2), ...older(i, Date.UTC(2026, 11, 26, 12))] });
  const { p } = s; const real = s.cdn.get.bind(s.cdn); const seeded = new Set(); const age = Number(process.argv[2] ?? 320) * 1000;
  // The CDN copy left by an earlier visitor does not have the newest match yet.
  s.cdn.get = (u) => { if (!/t=/.test(u) && !seeded.has(u)) { seeded.add(u); const i = Number(u.match(/players\/(\d+)/)[1]); s.cdn.set(u, { born: s.T0 - age, body: JSON.stringify(older(i, s.T0)) }); } return real(u); };
  const rows = () => p.evaluate(() => [...document.querySelectorAll('.saved-row')].map((r) => r.querySelector('.saved-name').innerText + ': ' + r.querySelector('.saved-last').innerText.replace(/\n/g, ' ')).slice(0, 2).join(' ; '));
  try {
    await p.goto(s.base); await p.waitForSelector('.saved-row'); await new Promise((d) => setTimeout(d, 1500)); await s.step(5);
    console.log('start:', await rows()); await s.step(16 * 60, 10); console.log('16 min later:', await rows(), '| toasts', s.toasts.length, '| pill', await p.innerText('#sync'));
    const id = 187900814; console.log(s.log.filter((l) => l.id === id).map((l) => `${l.at}:${l.cache}${l.age}:n${l.n}`).join(' '));
    await p.evaluate(() => { location.hash = '#/player/187900814'; }); await p.waitForSelector('.match-row'); console.log('player page newest:', await p.locator('.match-row').first().getAttribute('href'), await p.innerText('.player-facts'));
  } finally { console.log(s.errs); await s.browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });

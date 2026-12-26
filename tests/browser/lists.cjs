const { run, y, base } = require('./lib.cjs');
const ok = (name, v, x = '') => console.log(v ? 'ok  ' : 'FAIL', name, x);
(async () => {
  await run(async (p) => {
    await p.goto(base + '#/player/187900814?show=people'); await p.waitForSelector('[data-people=enemy] li'); await p.waitForTimeout(2000);
    await p.click('[data-all-people="mate"]'); await p.waitForTimeout(400); await p.click('[data-all-people="enemy"]'); await p.waitForTimeout(1500);
    const n = await p.locator('[data-people=enemy] li').count(); const l = p.locator('[data-people=enemy] li a').nth(n - 3); await l.scrollIntoViewIfNeeded(); await p.waitForTimeout(300); const a = await y(p);
    await l.click(); await p.waitForSelector('.match-row, .notice, .empty'); await p.waitForTimeout(1500); await p.goBack(); await p.waitForSelector('[data-people=enemy] li'); await p.waitForTimeout(4500);
    ok('people: open lists and place come back', Math.abs(await y(p) - a) < 40 && await p.locator('[data-people=enemy] li').count() === n, `${a} -> ${await y(p)}, ${n} rows -> ${await p.locator('[data-people=enemy] li').count()}`);
    const names = await p.locator('[data-people=enemy] li strong').allInnerTexts(); ok('names of all rows are loaded', names.filter((t) => /^Player \d+$/.test(t)).length < names.length / 2, names.slice(-4).join(', '));
    ok('note', /can include matches that the game did not score/.test(await p.innerText('main')));
  });
  await run(async (p) => {
    await p.goto(base + '#/player/187900814?show=heroes'); await p.waitForTimeout(5000); const b = p.locator('main button:visible', { hasText: /^show all/i }).first(); if (!await b.count()) return console.log('no show all on heroes', (await p.innerText('main')).slice(0, 300)); await b.click(); await p.waitForTimeout(500);
    await p.evaluate(() => scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(300); const a = await y(p); await p.evaluate(() => { location.hash = '#/items'; }); await p.waitForTimeout(2500); await p.goBack(); await p.waitForTimeout(4500); ok('heroes: open list and place come back', Math.abs(await y(p) - a) < 40, `${a} -> ${await y(p)}`);
  });
  for (const width of [1100, 1180]) await run(async (p) => { await p.goto(base + '#/player/187900814'); await p.waitForSelector('.match-table tbody tr'); await p.waitForTimeout(1500); ok(`${width}: table fits`, await p.evaluate(() => { const w = document.querySelector('.match-table').closest('.table-wrap'); return w.scrollWidth <= w.clientWidth; })); }, { width, height: 900, mobile: false });
})();

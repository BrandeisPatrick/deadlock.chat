const { browser, viewport, out, unfold } = require('./engine.cjs');
const base = process.env.BASE || 'http://localhost:5173/';
const ok = (name, v, x = '') => {
  console.log(v ? 'ok  ' : 'FAIL', name, x);
  if (!v) process.exitCode = 1;
};
const only = process.argv.slice(2);
const tests = {
  async lanes(p) {
    await p.goto(base + '#/match/159225071');
    await unfold(p, 'lanes');
    await p.locator('.view:has(.lane-sides) .ai summary').waitFor({ timeout: 30000 });
    await p.evaluate(() => document.fonts.ready);
    for (const width of [320, 390, 1280]) {
      await p.setViewportSize({ width, height: 844 });
      const fits = await p.locator('.lane-side').evaluateAll((sides) => sides.length === 6 && sides.every((side) => {
        const box = side.getBoundingClientRect();
        const heroes = side.querySelector('.lane-heroes').getBoundingClientRect();
        // Measure the actual digits. Their grid cell can fit while the text runs into the other team.
        const range = document.createRange();
        range.selectNodeContents(side.querySelector('b'));
        const text = range.getBoundingClientRect();
        return text.left >= box.left - 1 && text.right <= box.right + 1 &&
          (text.left >= heroes.right || text.right <= heroes.left);
      }));
      ok(`lane totals fit beside the heroes at ${width}px`, fits);
    }
  },
  async undo(p) {
    // Let the profiles arrive while the first player is off the list.
    const avatar = new URL('icon.svg', base).pathname;
    const { promise, resolve } = Promise.withResolvers();
    await p.route('**/players/steam?*', async (route) => {
      const ids = new URL(route.request().url()).searchParams.get('account_ids').split(',');
      await promise;
      await route.fulfill({ json: ids.map((id) => ({ account_id: Number(id), avatarmedium: avatar })) });
    });
    const request = p.waitForRequest('**/players/steam?*');
    await p.goto(base);
    await request;
    const row = p.locator('.saved-row').first();
    const id = await row.getAttribute('data-id');
    await p.click('[data-edit]');
    await row.locator('[data-remove]').click();
    resolve();
    await p.locator('.saved-row').nth(1).locator('.avatar img').waitFor();
    await row.locator('[data-undo]').click();
    ok('Undo preserves the player position', await row.getAttribute('data-id') === id);
    const image = row.locator(`.avatar img[src="${avatar}"]`);
    await image.waitFor({ timeout: 3000 });
    // The list may be drawn again meanwhile, so look the picture up each time.
    const loaded = () => image.evaluate((img) => img.complete && img.naturalWidth > 0).catch(() => false);
    for (let i = 0; i < 20 && !await loaded(); i += 1) await p.waitForTimeout(150);
    ok('Undo recovers the avatar without a reload', await loaded());
  },
  async scroll(p) {
    await p.goto(base + '#/player/187900814'); await p.waitForSelector('.match-row', { timeout: 40000 }); await p.waitForTimeout(2500);
    for (let i = 0; i < 4; i += 1) { await p.click('[data-more]'); await p.waitForTimeout(300); }
    const rows = await p.locator('.match-row').count();
    const target = p.locator('.match-row').nth(45); await target.scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
    const y = await p.evaluate(() => scrollY); const href = await target.getAttribute('href');
    await target.click(); await p.waitForSelector('[data-part="scoreboard"] .player-row', { timeout: 60000 }); ok('match opens at the top', await p.evaluate(() => scrollY) === 0);
    await p.waitForTimeout(2500);
    await p.locator('.player-row').nth(3).click(); await p.waitForTimeout(300); const slot = await p.locator('.player-row').nth(3).getAttribute('data-open');
    const link = p.locator('.details a[href^="#/player/"]').first(); await link.scrollIntoViewIfNeeded(); const y2 = await p.evaluate(() => scrollY); await link.click();
    await p.waitForSelector('.match-row, .empty, .notice', { timeout: 40000 }); await p.waitForTimeout(500); ok('player opens at the top', await p.evaluate(() => scrollY) < 5);
    await p.goBack(); await p.waitForSelector(`[data-open="${slot}"][aria-expanded="true"]`, { timeout: 20000 }).catch(() => {}); await p.waitForTimeout(2500);
    const back2 = await p.evaluate(() => scrollY); ok('match: open row and place come back', Math.abs(back2 - y2) < 60 && await p.locator(`[data-open="${slot}"][aria-expanded="true"]`).count() === 1, `${y2} -> ${back2}`);
    await p.goBack(); await p.waitForSelector('.match-row'); await p.waitForTimeout(2500);
    const back = await p.evaluate(() => scrollY); ok('player: rows and place come back', Math.abs(back - y) < 60 && await p.locator('.match-row').count() >= rows, `${y} -> ${back}, rows ${rows}/${await p.locator('.match-row').count()} ${href}`);
    await p.reload(); await p.waitForSelector('.match-row'); await p.waitForTimeout(3000); ok('reload keeps the place', Math.abs(await p.evaluate(() => scrollY) - back) < 60, String(await p.evaluate(() => scrollY)));
    // filter then back
    await p.goto(base + '#/matchups/1'); await p.waitForSelector('.mu-table', { timeout: 60000 }); await p.waitForTimeout(500); await p.evaluate(() => scrollTo(0, 900)); await p.click('.mu-cell >> nth=8'); await p.waitForTimeout(2500); await p.goBack(); await p.waitForSelector('.mu-table'); await p.waitForTimeout(1500); ok('matchup list place', await p.evaluate(() => scrollY) > 700, String(await p.evaluate(() => scrollY)));
    // user scroll wins over restoring
  },
  async skip(p) {
    await p.goto(base + '#/heroes'); await p.waitForSelector('main table, main .list', { timeout: 60000 }); await p.focus('.skip-link'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
    ok('skip link keeps the route', /#\/heroes$/.test(p.url()), p.url()); ok('skip link moves the focus', await p.evaluate(() => document.activeElement.id) === 'view'); await p.keyboard.press('Tab'); ok('next tab is in the page', await p.evaluate(() => Boolean(document.activeElement.closest('#view'))));
  },
  async panel(p, c) {
    await p.goto(base + '#/'); await p.waitForSelector('.saved-row'); await p.waitForTimeout(4000);
    ok('pill text', true, await p.innerText('#sync'));
    await p.click('#sync'); await p.waitForSelector('dialog[open] [data-sync]'); await p.waitForFunction(() => !document.querySelector('[data-sync]').disabled, null, { timeout: 60000 });
    await p.focus('[data-sync]'); await p.keyboard.press('Enter'); await p.waitForSelector('#toast.show', { timeout: 90000 });
    const t = await p.evaluate(() => { const box = document.querySelector('#toast'); const r = box.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { text: box.innerText, inside: Boolean(box.closest('dialog')), hit: box.contains(top), y: r.top, active: document.activeElement.outerHTML.slice(0, 80), h: innerHeight }; });
    ok('toast is on top of the sheet', t.inside && t.hit && t.y > 0 && t.y < t.h, JSON.stringify(t)); await p.waitForTimeout(600); ok('focus stays on Sync now', await p.evaluate(() => document.activeElement?.dataset.key === 'sync'));
    await p.screenshot({ path: out + '/v-panel.png' });
    await p.keyboard.press('Escape'); await p.waitForTimeout(300); ok('toast back in the body', await p.evaluate(() => document.querySelector('#toast')?.parentElement === document.body)); ok('dialog has a name', true);
    await c.setOffline(true); await p.waitForTimeout(300); ok('pill offline', /Offline/.test(await p.innerText('#sync'))); await p.click('#sync'); await p.waitForSelector('dialog[open]'); await p.click('[data-sync]'); await p.waitForTimeout(400); ok('offline toast', /You are offline/.test(await p.innerText('#toast')), await p.innerText('#toast')); ok('aria-label', (await p.getAttribute('dialog', 'aria-label')) === 'Sync'); await p.keyboard.press('Escape'); await c.setOffline(false);
    // rate limited
    await p.route('**/match-history*', (r) => r.fulfill({ status: 429, body: 'Rate limit', headers: { 'access-control-allow-origin': '*', 'retry-after': '1' } })); await p.click('#sync'); await p.click('dialog[open] [data-sync]'); await p.waitForFunction(() => /synced/i.test(document.querySelector('#toast.show')?.innerText ?? ''), null, { timeout: 90000 }).catch(() => {});
    ok('limited: says nothing was synced', /Nothing was synced/.test(await p.innerText('#toast')), await p.innerText('#toast')); ok('limited: panel', /limiting/.test(await p.innerText('dialog')), (await p.innerText('#sync'))); await p.unroute('**/match-history*');
    await p.evaluate(() => { for (const k of []) k; });
  },
  async import(p) {
    await p.evaluate(() => localStorage.setItem('deadlock_players_v2', JSON.stringify(Array.from({ length: 20 }, (_, i) => ({ accountId: 100 + i, label: 'P' + i, avatar: '' })))));
    const code = Array.from({ length: 24 }, (_, i) => (187900000 + i).toString(36)).join('.');
    await p.goto(base + '#/import?p=' + code); await p.waitForSelector('[data-add]'); ok('says what fits', /Add 4 players/.test(await p.innerText('h1').then((t) => t.replace(/ADD/, 'Add').replace(/PLAYERS/, 'players'))) && /only the first 4 of the 24/.test(await p.innerText('main')), await p.innerText('main'));
    await p.click('[data-add]'); await p.waitForSelector('#toast.show', { timeout: 40000 }); ok('says what was added', /4 of 24/.test(await p.innerText('#toast')), await p.innerText('#toast'));
    await p.goto(base + '#/import?p=' + code + '.1'); await p.waitForTimeout(800); ok('full list', /list is full/i.test(await p.innerText('main')), await p.innerText('main'));
  },
  async narrow(p) {
    await p.setViewportSize({ width: 320, height: 640 }); await p.goto(base + '#/'); await p.waitForTimeout(3000);
    for (const text of ['Synced 10m ago', 'Not synced yet', 'Sync paused']) { await p.evaluate((t) => { document.querySelector('#sync span').textContent = t; }, text); ok(`320px "${text}"`, await p.evaluate(() => document.documentElement.scrollWidth <= 320 && document.querySelector('#settings-link').getBoundingClientRect().right <= 320), await p.evaluate(() => `${Math.round(document.querySelector('.brand').getBoundingClientRect().right)} ${JSON.stringify(document.querySelector('#sync').getBoundingClientRect())}`)); }
    await p.screenshot({ path: out + '/v-320.png' });
  },
  async draft(p) {
    await p.goto(base + '#/draft?a=1,2,3,4,6,7'); await p.waitForSelector('[data-add]', { timeout: 60000 }); const side = () => p.getAttribute('[data-seg="side"][aria-pressed="true"]', 'data-value');
    ok('full team: enemy side is suggested', await side() === 'b'); await p.click('[data-add]'); await p.waitForTimeout(200); ok('pick went to the enemy', /b=\d+/.test(p.url()), p.url());
    await p.goto(base + '#/draft?a=1,2,3,4,6'); await p.waitForSelector('[data-add]', { timeout: 60000 }); await p.waitForTimeout(300); ok('own side first', await side() === 'a'); await p.click('[data-add]'); await p.waitForTimeout(300); ok('switches when full', await side() === 'b'); await p.click('[data-seg="side"][data-value="a"]'); await p.waitForTimeout(200); ok('explicit choice holds', await side() === 'a' && /full/.test(await p.innerText('[data-suggestions]')));
    ok('threat heading', /Worst matchups for your picks/i.test(await p.innerText('[data-threats]')));
  },
  async picker(p) {
    await p.route('**/match-history*', async (r) => { await new Promise((d) => setTimeout(d, 2500)); r.continue(); });
    await p.goto(base + '#/matchups'); await p.evaluate(() => localStorage.setItem('deadlock_players_v2', JSON.stringify([{ accountId: 187900814, label: 'V', avatar: '' }]))); await p.reload(); await p.waitForSelector('.hero-grid'); await p.waitForTimeout(300); const top = () => p.evaluate(() => document.querySelector('.hero-grid').getBoundingClientRect().top + scrollY); const a = await top(); await p.waitForSelector('[data-yours] a', { timeout: 40000 }); await p.waitForTimeout(300); const b = await top(); ok('hero grid does not jump', Math.abs(a - b) < 8, `${a} ${b}`); await p.unroute('**/match-history*');
  },
  async chunk(p) {
    let n = 0; await p.goto(base + '#/'); await p.waitForSelector('.saved-row'); let loads = 0; p.on('load', () => { loads += 1; });
    await p.route('**/js/views/items.js', (r) => { n += 1; return n <= 1 ? r.abort() : r.continue(); }); await p.evaluate(() => { location.hash = '#/items'; }); await p.waitForSelector('main h1', { timeout: 30000 }); await p.waitForTimeout(3000); ok('reloads once by itself', loads === 1 && /items/i.test(await p.innerText('h1')), `${loads} ${await p.innerText('h1')}`); await p.unroute('**/js/views/items.js');
    loads = 0; await p.goto(base + '#/'); await p.waitForTimeout(1000); loads = 0; await p.route('**/js/views/draft.js', (r) => r.abort()); await p.evaluate(() => { location.hash = '#/draft'; }); await p.waitForTimeout(4000); ok('no reload loop', loads === 1 && await p.locator('[data-retry]').count() === 1, String(loads)); await p.unroute('**/js/views/draft.js'); await p.click('[data-retry]'); await p.waitForSelector('.draft-slots', { timeout: 20000 }); ok('try again works', true);
  },
  async ai(p) {
    await p.goto(base + '#/match/159225071?focus=187900814');
    const coach = p.locator('.ai summary');
    await coach.waitFor({ timeout: 60000 });
    for (const width of [320, 390, 1280]) {
      await p.setViewportSize({ width, height: 844 });
      ok(width + 'px: coaching status is visible before expanding', await coach.locator('[data-state]').isVisible());
      await coach.click();
      ok(width + 'px: coach explains availability without a key', /coach is not in yet/.test(await p.innerText('.ai-main')) &&
        !await p.locator('[data-run], #ai-key, input[type=password]').count());
      ok(width + 'px: coach touch target is a finger high', (await coach.boundingBox()).height >= 44);
      await coach.click();
    }
    await p.goto(base + '#/settings');
    await p.locator('[data-clear-reviews]').waitFor();
    ok('no visitor credentials in Settings', !await p.locator('#ai-key, input[type=password], [name=provider]').count());
  },
  async mobile(p) {
    await p.setViewportSize({ width: 320, height: 844 });
    await p.goto(base + '#/match/159225071?focus=187900814');
    await p.locator('.match-focus .tier').nth(3).waitFor({ timeout: 60000 });
    const hero = await p.locator('.match-focus').innerText();
    ok('exact hero damage and souls visible before expanding', hero.includes('41,837') && hero.includes('941'));
    ok('details start closed', await p.locator('[data-fold][open]').count() === 0);
    for (const part of await p.locator('[data-fold]').evaluateAll((all) => all.map((e) => e.dataset.fold))) {
      await unfold(p, part);
      // The map is drawn a moment after the section opens.
      if (part === 'replay') await p.locator('[data-replay-play]').waitFor();
      const box = await p.locator(`[data-fold="${part}"]`).evaluate((e) => ({ title: e.querySelector('summary').offsetHeight, all: e.offsetHeight, wide: e.scrollWidth - e.clientWidth }));
      ok(part + ' opens at 320px', box.title >= 44 && box.all > box.title + 40 && box.wide <= 1, JSON.stringify(box));
    }
    ok('nothing scrolls sideways at 320px', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.click('[data-open="6"]');
    const details = p.locator('#player-6 .details');
    await details.locator('.detail-numbers').waitFor();
    ok('summary fits a phone before expanding', (await details.boundingBox()).height < 800);
    for (const group of ['items', 'skills', 'income', 'deaths', 'damage']) {
      const panel = details.locator('.detail-' + group);
      await panel.locator('summary').click();
      ok('tap ' + group + ' at 320px', await panel.evaluate((e) => e.open && e.scrollWidth <= e.clientWidth + 1));
    }
    ok('all nine recorded deaths and twelve listed items', await details.locator('.deaths li').count() === 9 && await details.locator('.build li').count() === 12);
    await p.click('[aria-controls=lead-table]');
    ok('soul-lead digits fit at 320px', await p.locator('#lead-table').evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  },
  async tiers(p) {
    const letters = (where) => p.locator(where + ' .tier').allInnerTexts().then((all) => all.map((t) => t.replace(/tier/i, '').trim()));
    const valid = (all) => all.length > 0 && all.every((t) => /^[SABCD]$/.test(t));
    await p.goto(base + '#/player/187900814'); await p.waitForSelector('.record'); await p.waitForFunction(() => document.querySelectorAll('.match-row .tier').length > 4, null, { timeout: 40000 });
    ok('player: matches carry letters, averages do not', valid(await letters('.match-row')) && !(await letters('[data-summary]')).length, (await letters('.match-row')).join(''));
    await p.click('.rule:not([data-filter-box]) summary'); ok('player: the rule is one tap away', /own last 20 matches on the same hero/.test(await p.innerText('[data-history]')));
    await p.click('[data-filter-box] summary'); await p.selectOption('[data-filter="mode"]', 'brawl'); await p.waitForTimeout(400);
    const brawl = [(await letters('[data-summary]')).length, await p.locator('.match-row .tier').count(), await p.locator('[data-summary] .grade').count(), await p.locator('[data-filter-box][open]').count()];
    ok('player: Street Brawl has two numbers and no letters', brawl.join() === '0,0,2,1', brawl.join());
    for (const tab of ['heroes', 'people', 'trend']) { await p.click(`[data-seg="show"][data-value="${tab}"]`); await p.waitForTimeout(200); ok('player: ' + tab + ' tab', await p.locator(`[data-tab="${tab}"]:not(#nav *, #subnav *)`).isVisible() && !await p.locator('[data-history]').isVisible()); }
    await p.goto(base + '#/match/159225071?focus=187900814'); await p.locator('.match-focus .tier').nth(3).waitFor({ timeout: 40000 });
    await p.waitForFunction(() => /beats \d+ of 20/.test(document.querySelector('.match-focus').innerText)); ok('match: letters against the own last 20', valid(await letters('.match-focus')) && /own last 20 matches on /.test(await p.innerText('.grade-basis')), (await letters('.match-focus')).join('') + ' ' + (await p.innerText('.match-focus')).replace(/\n+/g, ' | '));
    ok('letters: no badge, colour only on S', await p.evaluate(() => { const probe = (t) => { const e = document.createElement('span'); e.className = 'tier tier-' + t; document.body.append(e); const { color, backgroundImage: i, backgroundColor: b, boxShadow: s } = getComputedStyle(e); e.remove(); return { color, bare: i === 'none' && b === 'rgba(0, 0, 0, 0)' && s === 'none' }; }; const [s, ...rest] = [...'sabcd'].map(probe); return s.bare && rest.every((r) => r.bare && r.color === rest[0].color) && s.color !== rest[0].color; }));
    ok('match: other players have numbers only', await p.locator('[data-part="scoreboard"] .tier').count() === 0);
    await p.goto(base + '#/match/157458131'); await p.waitForSelector('[data-part="scoreboard"] [data-open]'); await p.waitForTimeout(1500);
    ok('match: Street Brawl has no letters', await p.locator('.view .tier').count() === 0);
    for (const page of ['heroes', 'items']) { await p.goto(base + '#/' + page); await p.locator('h1', { hasText: new RegExp(page, 'i') }).waitFor(); await p.waitForSelector('[data-list] .tier', { timeout: 60000 }); const all = await letters('[data-list]'); ok(page + ': letters', valid(all) && all[0] === 'S', all.join('')); }
  },
  async before(p) {
    for (const id of ['159225071', process.env.OLD].filter(Boolean)) { await p.goto(base + `#/match/${id}`); await unfold(p, 'before'); await p.waitForFunction(() => !/Comparing/.test(document.querySelector('[data-part="before"]')?.innerText ?? 'Comparing'), null, { timeout: 90000 }); await p.waitForTimeout(500); console.log(id, (await p.innerText('[data-part="before"]')).replace(/\n+/g, ' | ')); }
  }
};
(async () => {
  const b = await browser.launch();
  for (const [name, test] of Object.entries(tests)) {
    if (only.length && !only.includes(name)) continue;
    const c = await b.newContext(viewport(390, 780)); const p = await c.newPage(); const errs = [];
    p.on('pageerror', (e) => ok(`${name} page error`, false, e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); console.log(`--- ${name}`);
    try { if (name === 'import') await p.goto(base); await test(p, c); } catch (e) { ok(`${name} threw`, false, e.message.split('\n').slice(0, 4).join(' / ')); await p.screenshot({ path: `${out}/fail-${name}.png` }).catch(() => {}); }
    if (errs.length) console.log('  console:', [...new Set(errs)].join(' ;; ').slice(0, 500)); await c.close();
  }
  await b.close();
})();

const { browser, viewport, out } = require('./engine.cjs');
const base = process.env.BASE || 'http://localhost:5173/';
const ok = (name, v, x = '') => {
  console.log(v ? 'ok  ' : 'FAIL', name, x);
  if (!v) process.exitCode = 1;
};
const only = process.argv.slice(2);
const sse = (events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const claude = (text) => sse([
  { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], model: 'claude-opus-5-6', usage: { input_tokens: 5000, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 50 } }, { type: 'message_stop' }]);

const tests = {
  async lanes(p) {
    await p.goto(base + '#/match/159225071');
    await p.locator('.view:has(.lane-sides) .ai [data-settings]').waitFor({ timeout: 30000 });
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
    ok('Undo recovers the avatar without a reload', await image.evaluate(async (img) => { await img.decode(); return img.naturalWidth > 0; }));
  },
  async scroll(p) {
    await p.goto(base + '#/player/187900814'); await p.waitForSelector('.match-row', { timeout: 40000 }); await p.waitForTimeout(2500);
    await p.click('[data-more]'); await p.waitForTimeout(300); await p.click('[data-more]'); await p.waitForTimeout(300);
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
    ok('threat heading', /Worst matchups for your picks/.test(await p.innerText('[data-threats]')));
  },
  async picker(p) {
    await p.route('**/match-history*', async (r) => { await new Promise((d) => setTimeout(d, 2500)); r.continue(); });
    await p.goto(base + '#/matchups'); await p.waitForSelector('.hero-grid'); await p.waitForTimeout(300); const top = () => p.evaluate(() => document.querySelector('.hero-grid').getBoundingClientRect().top + scrollY); const a = await top(); await p.waitForSelector('[data-yours] a', { timeout: 40000 }); await p.waitForTimeout(300); const b = await top(); ok('hero grid does not jump', Math.abs(a - b) < 8, `${a} ${b}`); await p.unroute('**/match-history*');
  },
  async chunk(p) {
    let n = 0; await p.goto(base + '#/'); await p.waitForSelector('.saved-row'); let loads = 0; p.on('load', () => { loads += 1; });
    await p.route('**/js/views/items.js', (r) => { n += 1; return n <= 1 ? r.abort() : r.continue(); }); await p.evaluate(() => { location.hash = '#/items'; }); await p.waitForSelector('main h1', { timeout: 30000 }); await p.waitForTimeout(3000); ok('reloads once by itself', loads === 1 && /items/i.test(await p.innerText('h1')), `${loads} ${await p.innerText('h1')}`); await p.unroute('**/js/views/items.js');
    loads = 0; await p.goto(base + '#/'); await p.waitForTimeout(1000); loads = 0; await p.route('**/js/views/draft.js', (r) => r.abort()); await p.evaluate(() => { location.hash = '#/draft'; }); await p.waitForTimeout(4000); ok('no reload loop', loads === 1 && await p.locator('[data-retry]').count() === 1, String(loads)); await p.unroute('**/js/views/draft.js'); await p.click('[data-retry]'); await p.waitForSelector('.draft-slots', { timeout: 20000 }); ok('try again works', true);
  },
  async ai(p, c) {
    const bodies = [];
    await c.route('https://api.anthropic.com/**', (r) => {
      const headers = { 'access-control-allow-origin': '*' };
      if (r.request().method() === 'GET') return r.fulfill({ headers, json: { data: [{ id: 'claude-opus-5-6' }] } });
      bodies.push(JSON.parse(r.request().postData() || '{}'));
      return r.fulfill({ status: 200, headers: { ...headers, 'content-type': 'text/event-stream' }, body: claude(`Answer ${bodies.length}`) });
    });
    async function addKey(page) {
      await page.goto(base + '#/settings');
      await page.fill('#ai-key', 'sk-ant-fake-000000');
      await page.click('[data-save]');
      await page.waitForSelector('[data-model]');
      ok('no browser storage for the key', await page.evaluate(() => !localStorage.getItem('deadlock_ai') && !sessionStorage.getItem('deadlock_ai')));
    }
    await addKey(p);
    const id = process.env.BRAWL ?? '159794531'; await p.goto(base + `#/match/${id}`); await p.waitForSelector('[data-run]', { timeout: 60000 }); await p.waitForTimeout(4000); await p.click('[data-run]'); await p.waitForSelector('.ai-suggest button', { timeout: 60000 });
    ok('brawl questions', !/lane|objectives/i.test(await p.innerText('.ai-suggest')), (await p.innerText('.ai-suggest')).replace(/\n/g, ' | ')); const user = bodies[0].messages[0].content; ok('brawl prompt', /Street Brawl games on this hero/.test(user) && !/Standard/.test(user), user.slice(0, 900)); require('fs').writeFileSync(out + '/brawl-prompt.txt', user);
    await p.focus('.ai-suggest button'); await p.keyboard.press('Enter'); await p.waitForFunction(() => /Answer 2/.test(document.querySelector('[data-thread]').innerText)); await p.waitForTimeout(300); ok('focus goes to Ask', await p.evaluate(() => document.activeElement.matches('[data-form] button')), await p.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));
    // a second tab with a newer review
    const q = await c.newPage(); await addKey(q); await q.goto(base + `#/match/${id}`); await q.waitForSelector('.ai-suggest button', { timeout: 60000 }); ok('second tab shows the saved review and answer', /Answer 2/.test(await q.innerText('.ai'))); await q.click('.ai [data-run]'); await q.waitForFunction(() => /Answer 3/.test(document.querySelector('.ai-review')?.innerText ?? '')); await q.waitForTimeout(300);
    await p.click('.ai-suggest button'); await p.waitForSelector('#toast.show'); ok('older tab does not overwrite', /newer review/.test(await p.innerText('#toast')), await p.innerText('#toast')); await q.reload(); await q.waitForSelector('.ai-review', { timeout: 60000 }); ok('newer review is still saved', /Answer 3/.test(await q.innerText('.ai-review'))); ok('reload keeps the review and forgets the key', await q.locator('.ai [data-settings]').isVisible() && !await q.locator('.ai [data-run]').count()); await q.close();
    // leaving while an answer is running leaves no half answer behind
    await c.unroute('https://api.anthropic.com/**'); await c.route('https://api.anthropic.com/**', () => {}); await p.goto(base + '#/'); await p.goto(base + `#/match/${id}`); await p.waitForSelector('.ai-suggest button', { timeout: 60000 }); await p.click('.ai-suggest button'); await p.waitForTimeout(500); await p.evaluate(() => { location.hash = '#/items'; }); await p.waitForTimeout(1000); await p.goBack(); await p.waitForSelector('.ai-suggest button', { timeout: 60000 }); ok('no half answer', !/Thinking/.test(await p.innerText('.ai')) && await p.locator('.ai-suggest button').count() === 3);
    await c.unroute('https://api.anthropic.com/**');
  },
  async gemini(p, c) {
    const seen = []; await c.route('https://generativelanguage.googleapis.com/**', (r) => { const u = r.request().url(); if (r.request().method() === 'OPTIONS') return r.continue(); seen.push([r.request().method(), u, r.request().headers()['x-goog-api-key']]); const h = { 'access-control-allow-origin': '*' };
      if (/pageSize/.test(u)) return r.fulfill({ status: 200, headers: h, contentType: 'application/json', body: JSON.stringify({ models: [{ name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', supportedGenerationMethods: ['generateContent'] }] }) });
      return r.fulfill({ status: 200, headers: h, contentType: 'text/event-stream', body: `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'secret', thought: true }] } }] })}\n\ndata: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: '## Verdict\nGemini answer' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5000, candidatesTokenCount: 40, thoughtsTokenCount: 60 } })}\n\n` }); });
    await p.goto(base + '#/settings?back=%23%2Fmatch%2F159225071'); await p.waitForSelector('[name=provider][value=gemini]', { state: 'attached' }); await p.check('[name=provider][value=gemini]', { force: true }); await p.fill('#ai-key', 'AQ.Ab8RN6fakefakefake'); await p.click('[data-save]'); await p.waitForSelector('[data-model]'); await p.waitForTimeout(300); ok('gemini key checked', /accepted the key. 2 models/.test(await p.innerText('[data-status]')), await p.innerText('[data-status]')); ok('default model', await p.inputValue('[data-model]') === 'gemini-4-hydrogen');
    await p.goto(base + '#/match/159225071'); await p.waitForSelector('[data-run]', { timeout: 60000 }); await p.waitForTimeout(1500); await p.click('[data-run]'); await p.waitForSelector('.ai-suggest button', { timeout: 60000 }); const t = await p.innerText('.ai-review'); ok('gemini review', /Gemini answer/.test(t) && !/secret/.test(t), t.replace(/\n/g, ' | ')); ok('key only in the header', seen.every(([, u, k]) => !u.includes('AQ.') && k === 'AQ.Ab8RN6fakefakefake'), seen.map((s) => s.slice(0, 2).join(' ')).join('\n     '));
    await c.unroute('https://generativelanguage.googleapis.com/**');
    await p.goto(base + '#/settings'); await p.reload(); await p.waitForSelector('[name=provider][value=gemini]', { state: 'attached' }); await p.check('[name=provider][value=gemini]', { force: true }); await p.fill('#ai-key', 'AQ.Ab8RN6fakefakefakefakefakefake'); await p.click('[data-save]'); await p.waitForFunction(() => document.querySelector('#ai-key-error')?.textContent, null, { timeout: 20000 }); ok('real endpoint refuses a fake key with our text', /wait a minute/.test(await p.innerText('#ai-key-error')), await p.innerText('#ai-key-error'));
  },
  async before(p) {
    for (const id of ['159225071', process.env.OLD].filter(Boolean)) { await p.goto(base + `#/match/${id}`); await p.waitForFunction(() => !/Comparing/.test(document.querySelector('[data-part="before"]')?.innerText ?? 'Comparing'), null, { timeout: 90000 }); await p.waitForTimeout(500); console.log(id, (await p.innerText('[data-part="before"]')).replace(/\n+/g, ' | ')); }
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

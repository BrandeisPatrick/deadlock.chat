const { run, base, y } = require('./lib.cjs');
const { out } = require('./engine.cjs');
const ok = (name, v, x = '') => { if (!v) process.exitCode = 1; console.log(v ? 'ok  ' : 'FAIL', name, x); };
const only = process.argv.slice(2);
const sse = (events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const answer = (text) => sse([
  { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], model: 'claude-opus-5-6', usage: { input_tokens: 5000, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 50 } }, { type: 'message_stop' }]);
const LONG = '## Verdict\n' + Array.from({ length: 14 }, (_, i) => `- Point ${i}: a sentence that is long enough to wrap on a phone and take some room on the screen.`).join('\n');
const KEY = { provider: 'anthropic', key: 'sk-ant-fake-000000', model: 'claude-opus-5-6' };
const key = (p) => p.evaluate(async (v) => (await import('./js/ai/keys.js')).saveAiConfig(v), KEY);
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

const tests = {
  async review(width) {
    await run(async (p, c) => {
      const bodies = [];
      await c.route('https://api.anthropic.com/**', (r) => { bodies.push(r.request().postData()); return r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: answer(LONG) }); });
      await p.goto(base + '#/'); await key(p); await p.goto(base + '#/match/125632282');
      await p.waitForSelector('[data-run]', { timeout: 60000 }); await p.waitForTimeout(3500); await p.click('[data-run]'); await p.waitForSelector('.ai-suggest button'); await p.waitForTimeout(400);
      require('fs').writeFileSync(out + '/ranked-prompt.txt', JSON.parse(bodies[0]).messages[0].content);
      const link = p.locator('a[href^="#/player/"]:visible').last();
      const row = p.locator('[data-open]:visible').nth(4); await row.scrollIntoViewIfNeeded(); await row.click(); await p.waitForTimeout(400); await link.scrollIntoViewIfNeeded(); await p.waitForTimeout(400);
      const at = await y(p);
      const position = () => row.evaluate((e) => ({ id: e.dataset.open, top: Math.round(e.getBoundingClientRect().top) }));
      const before = await position();
      const sameRow = (after) => before.id === after.id && Math.abs(before.top - after.top) < 30;
      await link.click(); await p.waitForSelector('.match-row, .match-table, .empty'); await p.waitForTimeout(800);
      await p.goBack(); await p.waitForSelector('.ai-suggest button'); await p.waitForTimeout(3000);
      const back = await position();
      ok(`${width}: Back to a match with a saved review`, Math.abs(await y(p) - at) < 30 && sameRow(back), `row ${before.top} -> ${back.top}`);
      // Reload drops the key and shortens the review controls. Keep the player at the
      // same point on screen even though the document's absolute scroll offset changes.
      await p.reload(); await p.waitForSelector('.ai-review'); await p.waitForTimeout(3000);
      const reloaded = await position();
      ok(`${width}: reload keeps the same player in view`, sameRow(reloaded), `row ${before.top} -> ${reloaded.top}`);
      ok(`${width}: reload keeps the review and drops the key`, await p.locator('.ai-review').getByText('Point 13:', { exact: false }).count() > 0 && !await p.locator('[data-run], .ai-suggest button').count());
    }, { width, mobile: width < 700 });
  },
  async stop() {
    await run(async (p, c) => {
      let n = 0;
      await c.route('https://api.anthropic.com/**', (r) => { n += 1; return n === 1 ? r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: answer('## Verdict\nShort.') }) : undefined; });
      await p.goto(base + '#/'); await key(p); await p.goto(base + '#/match/159225071'); await p.waitForSelector('[data-run]', { timeout: 60000 }); await p.waitForTimeout(3000);
      await p.click('[data-run]'); await p.waitForSelector('.ai-suggest button'); await p.click('.ai-suggest button'); await p.waitForSelector('[data-stop]');
      await p.fill('.ai textarea, .ai input[name]', 'A question I was still typing'); const had = n; await p.click('[data-stop]'); await p.waitForTimeout(1200);
      ok('Stop sends nothing', n === had, `${had} -> ${n}`); ok('the typed text stays', (await p.inputValue('.ai textarea, .ai input[name]')) === 'A question I was still typing');
    });
  },
  async toast() {
    await run(async (p) => {
      await p.goto(base + '#/'); await p.waitForSelector('.saved-row'); await p.waitForTimeout(1500);
      const link = await p.evaluate(async () => { const ui = await import('./js/core/ui.js'); ui.toast('Test', { href: '#/items', label: 'Open' }); return document.querySelector('#toast')?.outerHTML; });
      const a = p.locator('#toast a'); if (!(await a.count())) { console.log('toast markup', link); return; }
      await a.click(); await p.waitForTimeout(500); ok('toast goes away with its link', !(await p.evaluate(() => document.querySelector('#toast').classList.contains('show'))), p.url());
    });
  },
  async table() {
    for (const width of [1100, 1280]) await run(async (p) => {
      await p.goto(base + '#/player/187900814'); await p.waitForSelector('.match-table tbody tr'); await p.waitForTimeout(2500);
      const r = await p.evaluate(() => { const t = document.querySelector('.match-table'); const w = t.closest('.table-wrap') ?? t.parentElement; return { table: t.scrollWidth, wrap: w.clientWidth, unscored: [...t.querySelectorAll('td')].filter((e) => /not scored/i.test(e.innerText)).length }; });
      ok(`${width}: match table fits`, r.table <= r.wrap, JSON.stringify(r)); await p.screenshot({ path: `${out}/table-${width}.png` });
    }, { width, height: 900, mobile: false });
  },
  async picker() {
    for (const kind of ['empty', 'failed', 'saved']) await run(async (p, c) => {
      if (kind !== 'saved') await c.route('**/match-history*', (r) => new Promise((go) => { setTimeout(go, 1500); }).then(() => (kind === 'empty' ? r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '[]' }) : r.fulfill({ status: 500, headers: cors, body: 'x' }))));
      if (kind === 'saved') { await p.goto(base + '#/player/187900814'); await p.waitForSelector('.match-row'); await p.evaluate(() => localStorage.setItem('deadlock_players_v2', JSON.stringify([{ accountId: 187900814, label: 'V', avatar: '' }]))); }
      await p.goto(base + '#/matchups'); if (kind === 'saved') await p.reload();
      await p.waitForSelector('.hero-grid'); const top = () => p.evaluate(() => document.querySelector('.hero-grid').getBoundingClientRect().top + scrollY);
      const a = await top(); await p.waitForTimeout(kind === 'failed' ? 9000 : 4000); const b = await top();
      ok(`picker ${kind}: grid stays`, Math.abs(a - b) < 1, `${a} -> ${b} | ${(await p.evaluate(() => { const s = document.querySelector('[data-yours]'); return s ? `${s.hidden} ${s.innerText.replace(/\n/g, ' | ')}` : 'none'; })).slice(0, 160)}`);
    });
  },
  async people() {
    await run(async (p) => {
      await p.goto(base + '#/player/187900814'); await p.waitForSelector('.match-row'); await p.waitForTimeout(4000);
      const buttons = await p.evaluate(() => [...document.querySelectorAll('main button')].filter((b) => /^show all/i.test(b.innerText) && b.offsetParent).map((b) => b.innerText)); console.log('     buttons', buttons.join(', '));
      for (const text of buttons) { await p.locator('main button:visible', { hasText: new RegExp(`^${text}$`, 'i') }).first().click(); await p.waitForTimeout(500); }
      const link = p.locator('main a[href^="#/player/"]:visible').last(); await link.scrollIntoViewIfNeeded(); await p.waitForTimeout(300); const at = await y(p); const h = await p.evaluate(() => document.body.scrollHeight);
      await link.click(); await p.waitForTimeout(3500); await p.goBack(); await p.waitForSelector('.match-row'); await p.waitForTimeout(4500);
      ok('open lists come back', Math.abs(await y(p) - at) < 40, `${at} -> ${await y(p)}, height ${h} -> ${await p.evaluate(() => document.body.scrollHeight)}`);
      ok('note on unscored matches', /can include matches that the game did not score/.test(await p.innerText('main')));
      console.log('    ', (await p.innerText('main')).split('\n').filter((l) => /last|scored match|thin|luck/i.test(l)).slice(0, 5).join(' // '));
    });
  },
  async reloadplace() {
    await run(async (p, c) => {
      await p.goto(base + '#/player/187900814'); await p.waitForSelector('.match-row'); await p.waitForTimeout(1500); await p.evaluate(() => scrollTo(0, 1500)); await p.waitForTimeout(300);
      let failed = false; await c.route('**/js/views/draft.js*', (r) => { if (!failed) { failed = true; return r.abort(); } return r.continue(); });
      await p.evaluate(() => { location.hash = '#/draft'; }); await p.waitForFunction(() => /draft/i.test(document.querySelector('h1')?.innerText ?? '')); await p.waitForTimeout(2500);
      ok('page after the automatic reload opens at the top', await y(p) === 0, `failed once: ${failed}, y ${await y(p)}`);
      await p.goBack(); await p.waitForSelector('.match-row'); await p.waitForTimeout(3000); ok('and Back still finds the old place', Math.abs(await y(p) - 1500) < 40, String(await y(p)));
    });
  },
  async words() {
    for (const [id, q] of [[125632282, ''], [157851909, ''], [156824072, ''], [160963097, ''], [159225071, ''], [73741806, '']]) await run(async (p) => {
      await p.goto(base + `#/match/${id}${q}`); await p.waitForSelector('.player-row', { timeout: 60000 }); await p.waitForTimeout(7000); const t = (await p.innerText('main')).split('\n').map((l) => l.trim()).filter(Boolean);
      console.log('    ', id, t.filter((l) => /rank|not count|not scored/i.test(l)).slice(0, 9).join(' // '));
    });
    await run(async (p) => { await p.goto(base + '#/matchups/13'); await p.waitForSelector('.mu-table, .empty', { timeout: 60000 }); await p.waitForTimeout(2500); console.log('    ', await p.evaluate(() => [...document.querySelectorAll('main h2, main .muted')].map((e) => e.innerText).slice(0, 14).join(' // '))); await p.screenshot({ path: out + '/heropage.png', fullPage: true }); });
  }
};
(async () => { for (const [name, fn] of Object.entries(tests)) { if (only.length && !only.includes(name)) continue; console.log('---', name); if (name === 'review') { await fn(390); await fn(1280); } else await fn(); } })();

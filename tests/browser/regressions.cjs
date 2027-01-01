const { run, base, y } = require('./lib.cjs');
const { out } = require('./engine.cjs');
const ok = (name, v, x = '') => { if (!v) process.exitCode = 1; console.log(v ? 'ok  ' : 'FAIL', name, x); };
const only = process.argv.slice(2);
const cors = { 'Access-Control-Allow-Origin': '*' };
const REVIEW = {
  verdict: 'A saved verdict that is long enough to wrap on a phone.', won: true, durationS: 1800, kda: '5/4/3', notes: [], grades: [],
  moments: Array.from({ length: 5 }, (_, i) => ({ kind: 'good', at: 300 * (i + 1), title: 'Card ' + i, big: '3 kills', detail: 'A detail of this card.', heroes: [], item: null, line: 'A line.' })),
  tip: { line: 'A saved tip.', ability: null, goal: 'A goal.' }
};

const tests = {
  async review(width) {
    await run(async (p) => {
      await p.goto(base + '#/');
      const focus = await p.evaluate(async (review) => {
        const { store } = await import('./js/core/store.js');
        const { match_info: { players } } = await (await fetch('https://api.deadlock-api.com/v1/matches/125632282/metadata')).json();
        const { player_slot, account_id } = players.find((o) => o.account_id);
        await store.set('ai:coach:v2:125632282:' + player_slot, { review });
        return account_id;
      }, REVIEW);
      await p.goto(base + '#/match/125632282?focus=' + focus);
      await p.locator('.ai-review').waitFor({ state: 'attached', timeout: 60000 });
      await p.click('.ai summary');
      ok(width + ': saved review is readable', await p.locator('.ai-review').isVisible() && await p.getByRole('button', { name: 'See the 5 key moments' }).isVisible());
      await p.click('.ai summary');
      const link = p.locator('a[href^="#/player/"]:visible').last();
      const row = p.locator('[data-open]:visible').nth(4); await row.scrollIntoViewIfNeeded(); await row.click(); await p.waitForTimeout(400); await link.scrollIntoViewIfNeeded(); await p.waitForTimeout(400);
      const at = await y(p);
      const position = () => row.evaluate((e) => ({ id: e.dataset.open, top: Math.round(e.getBoundingClientRect().top) }));
      const before = await position();
      const sameRow = (after) => before.id === after.id && Math.abs(before.top - after.top) < 30;
      await link.click(); await p.waitForSelector('.match-row, .match-table, .empty'); await p.waitForTimeout(800);
      await p.goBack(); await p.locator('.ai-review').waitFor({ state: 'attached' }); await p.waitForTimeout(3000);
      const back = await position();
      ok(`${width}: Back to a match with a saved review`, Math.abs(await y(p) - at) < 30 && sameRow(back), `row ${before.top} -> ${back.top}`);
      await p.reload(); await p.locator('.ai-review').waitFor({ state: 'attached' }); await p.waitForTimeout(3000);
      const reloaded = await position();
      ok(width + ': reload keeps the same player in view', sameRow(reloaded), 'row ' + before.top + ' -> ' + reloaded.top);
      await p.click('.ai summary');
      ok(width + ': reload keeps the review without a credential', await p.locator('.ai .summary').getByText(/A saved verdict/).isVisible() && !await p.locator('[data-run], #ai-key').count());
    }, { width, mobile: width < 700 });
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
      await p.goto(base + (kind === 'saved' ? '#/player/187900814' : '#/settings')); if (kind === 'saved') await p.waitForSelector('.match-row');
      // Example players are not shown there, a saved one is.
      await p.evaluate(() => localStorage.setItem('deadlock_players_v2', JSON.stringify([{ accountId: 187900814, label: 'V', avatar: '' }])));
      await p.goto(base + '#/matchups'); await p.reload();
      await p.waitForSelector('.hero-grid'); const top = () => p.evaluate(() => document.querySelector('.hero-grid').getBoundingClientRect().top + scrollY);
      const a = await top(); await p.waitForTimeout(kind === 'failed' ? 9000 : 4000); const b = await top();
      ok(`picker ${kind}: grid stays`, Math.abs(a - b) < 1, `${a} -> ${b} | ${(await p.evaluate(() => { const s = document.querySelector('[data-yours]'); return s ? `${s.hidden} ${s.innerText.replace(/\n/g, ' | ')}` : 'none'; })).slice(0, 160)}`);
    });
  },
  async people() {
    await run(async (p) => {
      await p.goto(base + '#/player/187900814'); await p.waitForSelector('.match-row'); await p.click('[data-seg="show"][data-value="people"]'); await p.waitForTimeout(4000);
      const buttons = await p.evaluate(() => [...document.querySelectorAll('main button')].filter((b) => /^show all/i.test(b.innerText) && b.offsetParent).map((b) => b.innerText)); console.log('     buttons', buttons.join(', '));
      for (const text of buttons) { await p.locator('main button:visible', { hasText: new RegExp(`^${text}$`, 'i') }).first().click(); await p.waitForTimeout(500); }
      const link = p.locator('main a[href^="#/player/"]:visible').last(); await link.scrollIntoViewIfNeeded(); await p.waitForTimeout(300); const at = await y(p); const h = await p.evaluate(() => document.body.scrollHeight);
      await link.click(); await p.waitForTimeout(3500); await p.goBack(); await p.locator('main a[href^="#/player/"]:visible').last().waitFor(); await p.waitForTimeout(4500);
      ok('open lists come back', Math.abs(await y(p) - at) < 40, `${at} -> ${await y(p)}, height ${h} -> ${await p.evaluate(() => document.body.scrollHeight)}`);
      ok('note on unscored matches', /can include matches that the game did not score/.test(await p.innerText('main')));
      console.log('    ', (await p.innerText('main')).split('\n').filter((l) => /last|scored match|thin|luck/i.test(l)).slice(0, 5).join(' // '));
    });
  },
  async reloadplace() {
    await run(async (p, c) => {
      await p.goto(base + '#/player/187900814'); await p.waitForSelector('.match-row'); await p.waitForTimeout(1500); await p.evaluate(() => scrollTo(0, 1500)); await p.waitForTimeout(300); const at = await y(p);
      let failed = false; await c.route('**/js/views/draft.js*', (r) => { if (!failed) { failed = true; return r.abort(); } return r.continue(); });
      await p.evaluate(() => { location.hash = '#/draft'; }); await p.waitForFunction(() => /draft/i.test(document.querySelector('h1')?.innerText ?? '')); await p.waitForTimeout(2500);
      ok('page after the automatic reload opens at the top', await y(p) === 0, `failed once: ${failed}, y ${await y(p)}`);
      await p.goBack(); await p.waitForSelector('.match-row'); await p.waitForTimeout(3000); ok('and Back still finds the old place', at > 600 && Math.abs(await y(p) - at) < 40, `${at} -> ${await y(p)}`);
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

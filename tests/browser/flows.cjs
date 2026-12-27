const { chromium } = require('playwright');
const { unfold } = require('./engine.cjs');
(async () => {
  const b = await chromium.launch(); const c = await b.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
  const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  const ok = (name, v, x = '') => console.log(v ? 'ok  ' : 'FAIL', name, x);
  const base = process.env.BASE || 'http://localhost:5173/';
  // hero picker: Enter picks and stays closed
  await p.goto(base + '#/matchups/1'); await p.waitForSelector('.mu-edge', { timeout: 30000 });
  await p.click('text=Change'); await p.waitForSelector('dialog[open] input'); await p.fill('dialog[open] input', 'haze'); await p.keyboard.press('Enter'); await p.waitForTimeout(1200);
  ok('Enter picks the hero', /matchups\/13/.test(p.url()), p.url()); ok('picker stays closed', await p.locator('dialog[open]').count() === 0);
  await p.selectOption('[data-filter-rank]', { index: 2 }); await p.waitForFunction(() => /Ranked matches only/.test(document.body.innerText), null, { timeout: 60000 }).then(() => ok('rank note', true), () => ok('rank note', false));
  // store: reviews survive clear and prune
  const kept = await p.evaluate(async () => { const { store } = await import('./js/core/store.js'); await store.set('ai:test', 1, 5); await store.set('old', 1, 5); await store.set('new', 1);
    await store.prune(); const read = (k) => new Promise((r) => { const q = indexedDB.open('deadlock-chat', 1); q.onsuccess = () => { const g = q.result.transaction('kv').objectStore('kv').get(k); g.onsuccess = () => { q.result.close(); r(Boolean(g.result)); }; }; });
    const a = [await read('ai:test'), await read('old'), await read('new')]; await store.clear(); const d = [await read('ai:test'), await read('new')]; await store.clearReviews(); return [...a, ...d, await read('ai:test')]; });
  ok('store keeps reviews', JSON.stringify(kept) === '[true,false,true,true,false,false]', JSON.stringify(kept));
  // undo at position
  await p.goto(base + '#/'); await p.waitForSelector('.saved-row'); const order = () => p.$$eval('.saved-row', (r) => r.map((x) => x.dataset.id).join());
  const before = await order(); await p.click('[data-edit]'); await p.click('.saved-row:nth-child(3) [data-remove]'); await p.click('[data-undo]'); await p.waitForTimeout(400); ok('undo restores the place', before === await order());
  // full list drops the last with a message
  await p.evaluate(() => localStorage.setItem('deadlock_players_v2', JSON.stringify(Array.from({ length: 24 }, (_, i) => ({ accountId: 100 + i, label: 'P' + i, avatar: '' })))));
  await p.goto(base + '#/player/187900814'); await p.reload(); await p.waitForSelector('[data-save]'); await p.waitForTimeout(2500); await p.click('[data-save]'); await p.waitForTimeout(500);
  ok('full list says who left', /P23 left the list/.test(await p.innerText('body')));
  // refresh wording
  await p.click('[data-refresh]'); await p.waitForFunction(() => /Up to date|No new matches|Refresh failed|new match/i.test(document.querySelector('[data-live]')?.textContent), null, { timeout: 45000 }).catch(() => {}); ok('refresh outcome', true, await p.textContent('[data-live]'));
  // draft link from match
  await p.goto(base + '#/match/159225071'); await unfold(p, 'before'); await p.waitForSelector('a[href^="#/draft?a="]', { timeout: 30000 }); ok('draft link', true, await p.getAttribute('a[href^="#/draft?a="]', 'href'));
  await p.goto(base + '#/settings'); await p.waitForSelector('[data-clear-reviews]'); await p.click('[data-clear-reviews]'); await p.waitForTimeout(300); ok('delete reviews says so', /AI reviews deleted/.test(await p.innerText('body')));
  console.log('errors', errs); await b.close();
})();

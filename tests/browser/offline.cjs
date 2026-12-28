// First visit only on #/settings, then go offline and open each other route cold.
const { browser, viewport } = require('./engine.cjs');
const base = (process.env.BASE || 'http://localhost:5173/') + '#/';
const offlineNotice = '.notice:has-text("You are offline. Saved data still works.")';
const routes = [
  ['', '.saved-form'],
  ['matchups', '.hero-grid'],
  ['draft', '.draft-slots'],
  ['heroes', '[data-list] ' + offlineNotice],
  ['items', '[data-list] ' + offlineNotice],
  ['settings', '[data-clear-reviews]'],
  // Settings syncs the saved players in the background. Nobody has opened the match.
  ['match/159225071', offlineNotice],
  ['player/187900814', '.match-row'],
  ['matchups/13', '[data-top] ' + offlineNotice]
];

(async () => {
  const b = await browser.launch();
  try {
    const context = await b.newContext(viewport(390, 844));
    const page = await context.newPage();
    page.on('pageerror', (error) => { console.log('FAIL page error', error.message); process.exitCode = 1; });
    await page.goto(base + 'settings');
    await page.evaluate(async () => {
      await caches.open('another-project');
      await navigator.serviceWorker.register('./sw.js');
    });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await page.locator('#sync[data-state="synced"]').waitFor();
    const names = await page.evaluate(() => caches.keys());
    if (!names.includes('another-project')) throw new Error('Deleted a cache owned by a different site');
    if (!names.some((n) => n.startsWith('app-deadlock:' + new URL(base).pathname + ':'))) throw new Error('Wrong app scope');
    console.log('caches', names.join(' '));
    await context.setOffline(true);
    for (const [route, ready] of routes) {
      try {
        await page.goto(base + route);
        await page.reload();
        await page.locator('#sync[data-state="offline"]').waitFor({ timeout: 10000 });
        await page.locator(ready).first().waitFor({ timeout: 10000 });
        console.log('ok  ', route || 'home', 'offline |', await page.title());
      } catch (error) {
        console.log('FAIL', route || 'home', error.message.split('\n').slice(0, 3).join(' '));
        process.exitCode = 1;
      }
    }
    // The last page was loaded offline. It must retry without another reload.
    await context.setOffline(false);
    await page.locator('#sync:not([data-state="offline"])').waitFor({ timeout: 8000 });
    await page.locator('.mu-table').first().waitFor({ timeout: 30000 });
    console.log('ok   reconnect updates sync status and retries Haze matchups');
  } finally { await b.close(); }
})();

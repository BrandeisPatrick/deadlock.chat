// Every playable hero's picture loads, and new art replaces a saved picture on the next visit. Chromium only:
// it lets a test answer the service worker's own requests.
const { chromium } = require('playwright');
const base = process.env.BASE || 'http://localhost:4173/deadlock.chat/';
const ok = (name, pass, detail = '') => { console.log(pass ? 'ok  ' : 'FAIL', name, detail); if (!pass) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch();
  try {
    const context = await b.newContext({ viewport: { width: 390, height: 844 } });
    let color = 'red';
    await context.route('**/heroes/haze_sm.webp', (route) => route.fulfill({
      contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${color === 'red' ? 10 : 20}" height="10"><rect width="20" height="10" fill="${color}"/></svg>`
    }));
    const page = await context.newPage();
    const heroes = async () => {
      await page.goto(base + '#/matchups');
      await page.reload();
      await page.locator('.hero-grid img').first().waitFor({ timeout: 30000 });
      await page.evaluate(() => document.querySelectorAll('.hero-grid img').forEach((img) => { img.loading = 'eager'; }));
      await page.waitForFunction(() => [...document.querySelectorAll('.hero-grid img')].every((img) => img.complete), null, { timeout: 30000 });
      return page.evaluate(() => [...document.querySelectorAll('.hero-grid img')].map((img) => [img.src, img.naturalWidth]));
    };
    await page.goto(base);
    await page.evaluate(() => navigator.serviceWorker.register('./sw.js'));
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    const wide = (rows) => rows.find(([src]) => src.includes('haze_sm'))?.[1];
    const first = await heroes();
    const playable = await page.evaluate(async () => (await (await fetch('./data/heroes.json')).json()).filter((h) => h.playable).length);
    ok('every playable hero has a picture', first.length === playable && first.every(([, width]) => width > 0), `${first.length} of ${playable}`);
    ok('the first picture is saved', wide(first) === 10);
    color = 'blue';
    // The browser stops an idle worker by itself. Do it now, so the pictures count as unchecked again.
    const devtools = await b.newBrowserCDPSession();
    const { targetInfos } = await devtools.send('Target.getTargets');
    for (const t of targetInfos.filter((x) => x.type === 'service_worker')) await devtools.send('Target.closeTarget', { targetId: t.targetId });
    await heroes();
    await page.waitForTimeout(1000);
    ok('new art shows on the visit after', wide(await heroes()) === 20);
  } finally { await b.close(); }
})().catch((error) => { console.log('FAIL', error.message); process.exitCode = 1; });

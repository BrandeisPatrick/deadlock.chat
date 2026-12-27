// Run against only a local static build. No Vercel headers, server handlers or credentials.
const assert = require('node:assert/strict');
const { browser, viewport } = require('./engine.cjs');
const base = new URL(process.env.BASE || 'http://localhost:4173/deadlock.chat/');
const path = base.pathname;
const app = (suffix) => new URL(suffix, base).href;
if (!['localhost', '127.0.0.1'].includes(base.hostname) || path === '/' || !path.endsWith('/')) throw new Error('Use a local project path with a trailing slash');

(async () => {
  const b = await browser.launch();
  const problems = [];
  try {
    const context = await b.newContext(viewport(390, 844));
    const page = await context.newPage();
    const policyErrors = [];
    page.on('pageerror', (error) => problems.push(error.name));
    page.on('console', (message) => {
      if (/violates.*content security policy|refused to (load|execute|connect)/i.test(message.text())) policyErrors.push(message.type());
    });
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (url.origin !== base.origin) return;
      if (!url.pathname.startsWith(path) || url.pathname.includes('/api/') || response.status() >= 400) problems.push(url.pathname);
    });

    const html = await page.goto(app('#/'));
    assert.equal(html.status(), 200);
    assert.equal(html.headers()['content-security-policy'], undefined);
    const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    assert.match(policy, /script-src 'self';/);
    assert.doesNotMatch(policy, /anthropic|openai|generativelanguage/i);
    assert.match(policy, /form-action 'none'/);
    for (const url of ['/api/analyze?status=1', 'api/analyze?status=1', 'api/steam-user', 'js/ai/keys.js', 'js/ai/providers.js', 'js/ai/prompt.js', 'worker/coach.mjs']) {
      assert.equal((await context.request.get(app(url))).status(), 404);
    }
    assert.match(await (await context.request.get(app('LICENSE.txt'))).text(), /MIT License/);
    const fonts = await (await context.request.get(app('fonts/OFL.txt'))).text();
    for (const copyright of ['Saira Project Authors', 'Saira Stencil Project Authors']) assert(fonts.includes(copyright));
    console.log('ok   static-only entry, page security policy and license notices');

    const box = page.getByRole('combobox');
    await box.fill('https://steamcommunity.com/id/example');
    await page.getByText('Custom Steam links need a lookup server').waitFor();
    await box.fill('frog');
    const option = page.getByRole('option').first();
    await option.waitFor();
    const href = await option.getAttribute('href');
    assert.match(href, /^#\/player\/\d+$/);
    await box.press('ArrowDown');
    await box.press('Enter');
    await page.waitForURL(app(href));
    await page.locator('.match-row, .match-table tbody tr').first().waitFor();
    console.log('ok   custom link guidance, Steam name search and player history');

    await page.goto(app('#/match/159225071'));
    await page.locator('.player-row, .score-table [data-open]').first().waitFor();
    await page.locator('[data-part="scoreboard"] [data-open]').first().waitFor();
    const slots = () => page.locator('[data-part="scoreboard"] [data-open]').evaluateAll((rows) => rows.map((r) => r.dataset.open));
    const first = await slots();
    assert.equal(first.length, 6);
    await page.locator('[data-seg="team"][aria-pressed="false"]').click();
    assert.equal(new Set([...first, ...await slots()]).size, 12);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    console.log('ok   match shows both teams at phone width');

    await page.goto(app('#/settings'));
    await page.locator('[data-clear-reviews]').waitFor();
    assert.equal(await page.locator('#ai-key, input[type=password], [name=provider]').count(), 0);
    await page.getByText('No personal key is needed.', { exact: false }).waitFor();
    const manifest = await (await context.request.get(app('manifest.json'))).json();
    assert.equal(app(manifest.start_url), base.href);
    assert.equal(app(manifest.scope), base.href);
    for (const item of [...manifest.icons, ...manifest.shortcuts]) assert(new URL(item.src || item.url, base).pathname.startsWith(path));

    // Pages cannot send frame-ancestors. An embedded app must not offer to spend the site's funds.
    await page.evaluate(() => {
      const frame = document.createElement('iframe');
      frame.src = './#/match/159225071';
      document.body.append(frame);
    });
    const embedded = page.frameLocator('iframe');
    await embedded.locator('.ai summary').click();
    await embedded.getByText('Site-funded coaching is offline.', { exact: false }).waitFor();
    assert.equal(await embedded.locator('[data-run]').count(), 0);
    assert.equal(await embedded.locator('#ai-key').count(), 0);
    assert.deepEqual(policyErrors, []);
    assert.deepEqual(problems, []);
    console.log('ok   project-scoped manifest, no embedded key form, no missing files or unexpected API calls');
  } finally { await b.close(); }
})().catch((error) => { console.error('FAIL', error.message); process.exitCode = 1; });

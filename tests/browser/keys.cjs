// Exercise the real Pages app with synthetic players and an intercepted site-funded coach.
// Only static files under the local project path can reach the network.
const assert = require('node:assert/strict');
const { browser, viewport } = require('./engine.cjs');

const base = new URL(process.env.BASE || 'http://localhost:4173/deadlock.chat/');
if (!['localhost', '127.0.0.1'].includes(base.hostname) || base.protocol !== 'http:' || base.href !== base.origin + '/deadlock.chat/') {
  throw new Error('Use a local /deadlock.chat/ preview with a trailing slash');
}
const worker = 'https://coach-qa.test.workers.dev';
const game = 'https://api.deadlock-api.com';
const cors = {
  'access-control-allow-origin': base.origin, 'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type'
};
const matchId = 91002;
const match = {
  match_id: matchId, start_time: 1750000000, duration_s: 600, game_mode: 1, match_mode: 1, winning_team: 0,
  players: [7, 2, 9].map((player_slot, i) => ({
    player_slot, account_id: 4200000001 + i, hero_id: i + 1, team: i < 2 ? 0 : 1, assigned_lane: 1,
    kills: 0, deaths: 0, assists: 0, net_worth: 5000, items: [], stats: [{ time_stamp_s: 600, net_worth: 5000 }]
  }))
};
const profiles = match.players.map(({ account_id }, i) => ({ account_id, personaname: 'Synthetic Player ' + i }));
const unsafe = '<img src="https://example.invalid/track"> [link](https://example.invalid/)';

async function check(b, width) {
  const context = await b.newContext({ ...viewport(width, 844), serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [], posts = [];
  const hold = Promise.withResolvers();
  let configured = false;
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => errors.push(error.name));
  await page.addInitScript(() => {
    localStorage.setItem('deadlock_ai', 'legacy-test-marker');
    sessionStorage.setItem('deadlock_ai', 'legacy-test-marker');
    document.addEventListener('securitypolicyviolation', (e) => {
      if (e.effectiveDirective === 'connect-src') throw new Error('Unexpected connection blocked by CSP');
    });
  });
  await context.route('**/*', async (route) => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    const headers = await req.allHeaders();
    if (/legacy-test-marker/.test(req.url() + JSON.stringify(headers) + req.postData())) errors.push('Legacy credential left storage');
    if (origin === base.origin && req.method() === 'GET' && pathname.startsWith(base.pathname) && !pathname.includes('/api/')) {
      if (pathname !== base.pathname) return route.continue();
      // Match build-pages.mjs in memory only. Suppress speculative remote connections in both cases.
      const response = await route.fetch({ maxRedirects: 0 });
      let body = (await response.text()).replace(/<link rel="preconnect"[^>]*>/g, '');
      if (configured) body = body.replace('name="coach-origin" content=""', 'name="coach-origin" content="' + worker + '"')
        .replace("connect-src 'self'", "connect-src 'self' " + worker);
      return route.fulfill({ response, body });
    }
    if (origin === game && req.method() === 'GET') {
      const json = pathname === '/v1/matches/' + matchId + '/metadata' ? { match_info: match } :
        pathname === '/v1/players/steam' ? profiles : [];
      return route.fulfill({ json, headers: cors });
    }
    if (configured && req.url() === worker + '/review') {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (req.method() !== 'POST' || headers['content-type'] !== 'application/json' ||
          ['authorization', 'x-api-key', 'x-goog-api-key', 'cookie', 'referer'].some((k) => k in headers)) errors.push('Unexpected coach request or headers');
      posts.push(req.postDataJSON());
      const n = posts.length;
      if (n === 1) await hold.promise;
      if (n === 2 || n === 3) return route.fulfill({ status: 429, headers: cors, json: { error: n === 2 ? 'daily' : 'monthly' } });
      if (n === 4) return route.fulfill({ status: 429, headers: { ...cors, 'Access-Control-Expose-Headers': 'Retry-After', 'Retry-After': '86400' }, json: { error: 'duplicate' } });
      return route.fulfill({ headers: cors, json: { text: n === 1 ? '## Hero review\n' + unsafe : 'Team review' } });
    }
    if (req.resourceType() !== 'image' || origin !== 'https://assets-bucket.deadlock-api.com') errors.push('Unexpected destination: ' + origin);
    return route.abort();
  });

  const url = base.href + '#/match/' + matchId;
  const summary = page.locator('.ai summary');
  const picker = page.locator('[data-review-focus]');
  const run = page.locator('.ai [data-run]');
  const select = (account) => picker.selectOption(account);
  const hero = '4200000001';
  const settings = async () => {
    await page.click('#settings-link');
    await page.getByText(/No personal key is needed/).waitFor();
    assert.equal(await page.locator('input, textarea, [data-model]').count(), 0);
  };
  async function reviewPanel() {
    await summary.click();
    assert.equal(await page.locator('.ai input, .ai textarea').count(), 0);
    assert.deepEqual(await page.evaluate(() => [localStorage, sessionStorage].map((s) => s.getItem('deadlock_ai'))), [null, null]);
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    assert.deepEqual(csp.match(/connect-src ([^;]+)/)[1].split(/\s+/), ["'self'", ...(configured ? [worker] : []), game, 'https://assets-bucket.deadlock-api.com']);
  }
  try {
    await page.goto(url);
    await reviewPanel();
    await page.getByText(/Site-funded coaching is offline/).waitFor();
    assert.equal(await run.count(), 0);
    await settings();
    assert.deepEqual(posts, []);
    assert.deepEqual(errors, []);
    console.log('ok  ', width, 'offline coach has no key fields or coach traffic, legacy credentials removed');

    configured = true;
    await page.goto(url);
    await page.reload(); // The previous navigation can be a hash-only change.
    await reviewPanel();
    await select(hero);
    await page.getByRole('button', { name: 'Coach Infernus' }).click();
    await page.locator('.ai [data-run]:disabled').waitFor();
    await page.click('[data-open="2"]');
    await page.getByRole('button', { name: 'Focus on this player' }).click();
    await page.getByText(/Wait for the review to finish/).waitFor();
    assert.equal(page.url(), url + '?focus=' + hero);
    assert.equal(await picker.inputValue(), hero);
    assert(await picker.isDisabled());
    assert.deepEqual(posts, [{ matchId, slot: 7 }]);
    hold.resolve();
    await page.locator('.ai-text').getByText(unsafe, { exact: true }).waitFor();
    assert.equal(await page.locator('.ai-text img, .ai-text a, .ai-text script').count(), 0);
    assert.equal(await run.count(), 0);
    console.log('ok  ', width, 'only match and slot sent, focus locked during request, output escaped');

    await select('4200000002');
    const second = page.getByRole('button', { name: 'Coach Seven' });
    await second.click();
    await page.locator('[data-notice]').filter({ hasText: /daily.*tomorrow/ }).waitFor();
    assert.equal(posts.length, 2);
    await second.click();
    await page.locator('[data-notice]').filter({ hasText: /monthly.*next month/ }).waitFor();
    assert.equal(posts.length, 3);
    await second.click();
    await page.locator('[data-notice]').filter({ hasText: /avoid a second charge.*blocked until.*lost/ }).waitFor();
    assert.equal(posts.length, 4);
    await select('');
    await page.getByRole('button', { name: 'Review both teams' }).click();
    await page.locator('.ai-text').getByText('Team review').waitFor();
    await page.reload();
    await reviewPanel();
    await page.locator('.ai-text').getByText('Team review').waitFor();
    await select(hero);
    await page.locator('.ai-text').getByText('Hero review').waitFor();
    assert.equal(await run.count(), 0);
    await settings();
    await page.getByRole('button', { name: 'Delete AI reviews' }).click();
    await page.locator('#toast').filter({ hasText: 'AI reviews deleted' }).waitFor();
    await page.goBack();
    await page.reload();
    await reviewPanel();
    await page.getByRole('button', { name: 'Coach Infernus' }).waitFor();
    await select('');
    await page.getByRole('button', { name: 'Review both teams' }).waitFor();
    assert.deepEqual(posts, [7, 2, 2, 2, null].map((slot) => ({ matchId, slot })));
    assert.deepEqual(errors, []);
    console.log('ok  ', width, 'daily and monthly limits, no retries, separate cached hero and team reviews, deletion');
  } finally {
    hold.resolve();
    await context.close();
  }
}

(async () => {
  const b = await browser.launch();
  try {
    for (const width of [390, 1280]) await check(b, width);
  } finally { await b.close(); }
})().catch((error) => { console.error('FAIL', error.message); process.exitCode = 1; });

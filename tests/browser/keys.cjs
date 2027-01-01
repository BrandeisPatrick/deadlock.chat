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
const review = (verdict, line = 'A line.') => ({
  verdict, won: true, durationS: 600, kda: '1/2/3', notes: ['Haze on the enemy team left at 5:00.'],
  grades: [{ key: 'kda', label: 'KDA', tier: 'A', value: '2.0', usual: '1.0', share: 100 }],
  moments: [
    { kind: 'cost', at: 200, title: 'A costly death', big: '1 objective lost', detail: 'Walker fell within 20 seconds of your death.', heroes: [3], item: null, line },
    { kind: 'good', at: 600, title: 'Your longest life', big: '6 min alive', detail: 'You did not die between 3:20 and 10:00.', heroes: [], item: null, line: 'Second line.' }
  ],
  tip: { line: 'Tip line.', ability: null, goal: 'Die fewer than 2 times.' }
});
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
      if (n === 2 || n === 3) return route.fulfill({ status: 429, headers: cors, json: { error: n === 2 ? 'daily' : 'spent' } });
      if (n === 5) return route.fulfill({ headers: cors, json: { review: { ...review('Broken'), moments: [{ kind: 'good' }] } } });
      if (n === 4) return route.fulfill({ status: 429, headers: { ...cors, 'Access-Control-Expose-Headers': 'Retry-After', 'Retry-After': '86400' }, json: { error: 'duplicate' } });
      return route.fulfill({ headers: cors, json: { review: n === 1 ? review('Hero review', unsafe) : review('Another review') } });
    }
    if (req.resourceType() !== 'image' || origin !== 'https://assets-bucket.deadlock-api.com') errors.push('Unexpected destination: ' + origin);
    return route.abort();
  });

  const url = base.href + '#/match/' + matchId;
  const summary = page.locator('.ai summary');
  const picker = page.locator('[data-review-focus]');
  const run = page.locator('.ai [data-run]');
  const card = page.locator('.moments .card.is-on'), sheet = page.locator('.moments'), verdict = page.locator('.ai .summary');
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
    await page.getByText(/coach is not in yet/).waitFor();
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
    await page.getByRole('button', { name: 'Go through my match' }).click();
    await page.locator('.ai [data-run]:disabled').waitFor();
    await page.click('[data-open="2"]');
    await page.getByRole('button', { name: 'Focus on this player' }).click();
    await page.getByText(/Wait for the review to finish/).waitFor();
    assert.equal(page.url(), url + '?focus=' + hero);
    assert.equal(await picker.inputValue(), hero);
    assert(await picker.isDisabled());
    assert.deepEqual(posts, [{ matchId, slot: 7 }]);
    hold.resolve();
    const next = page.locator('[data-step="1"]'), back = page.locator('[data-step="-1"]');
    await verdict.getByText('Hero review', { exact: true }).waitFor();
    assert.match(await verdict.innerText(), /You won[\s\S]*10:00[\s\S]*KDA[\s\S]*usual 1\.0[\s\S]*Haze on the enemy team left/i);
    await page.getByRole('button', { name: 'See the 2 key moments' }).click();
    // It slides in first.
    await sheet.evaluate((dialog) => Promise.all(dialog.getAnimations().map((a) => a.finished)));
    assert(!await back.isVisible());
    assert((await next.boundingBox()).height >= 44);
    await card.getByText(unsafe, { exact: true }).waitFor();
    const place = (await next.boundingBox()).y;
    assert.match(await sheet.innerText(), /Costly[\s\S]*3:20[\s\S]*1 objective lost[\s\S]*Next time/i);
    // This match was recorded without positions.
    await sheet.getByText('This match has no recorded positions.').waitFor();
    assert.equal(await page.locator('.moments a, .moments script, .moments img[src*="invalid"]').count(), 0);
    await next.press('Enter');
    assert.match(await sheet.innerText(), /Well played[\s\S]*Whole match[\s\S]*6 min alive/i);
    await next.press('Enter');
    assert.match(await sheet.innerText(), /Try next[\s\S]*Die fewer than 2 times[\s\S]*Tip line\./i);
    assert.equal(await page.locator('.moments [role=status]').innerText(), '3 of 3');
    // The button is a little tilted, so its box is not exact to the pixel.
    assert(Math.abs((await next.boundingBox()).y - place) < 1, 'The button moved');
    assert.equal(await page.locator('.card.is-on').count(), 1);
    assert.equal(await page.locator('.card[inert]').count(), 2);
    await back.click();
    assert.match(await card.innerText(), /Second line\./);
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    assert.equal(await run.count(), 0);
    console.log('ok  ', width, 'only match and slot sent, focus locked during request, output escaped, moments step both ways');

    await select('4200000002');
    const second = page.getByRole('button', { name: 'Go through my match' });
    await second.click();
    await page.locator('[data-notice]').filter({ hasText: /last review for today.*tomorrow/ }).waitFor();
    assert.equal(posts.length, 2);
    await second.click();
    await page.locator('[data-notice]').filter({ hasText: /taking a break.*stats are still here/ }).waitFor();
    assert.equal(posts.length, 3);
    await second.click();
    await page.locator('[data-notice]').filter({ hasText: /already asked.*tomorrow/ }).waitFor();
    assert.equal(posts.length, 4);
    await second.click();
    await page.locator('[data-notice]').filter({ hasText: /./ }).waitFor();
    await page.locator('.ai [data-run]:enabled').waitFor();
    assert.equal(await verdict.count(), 0);
    assert.equal(posts.length, 5);
    await select('4200000003');
    await second.click();
    await verdict.getByText('Another review').waitFor();
    await page.goto(url + '?focus=4200000003');
    await page.reload();
    await reviewPanel();
    await verdict.getByText('Another review').waitFor();
    await select(hero);
    await verdict.getByText('Hero review').waitFor();
    assert.equal(await run.count(), 0);
    await settings();
    await page.getByRole('button', { name: 'Delete AI reviews' }).click();
    await page.locator('#toast').filter({ hasText: 'AI reviews deleted' }).waitFor();
    await page.goBack();
    await page.reload();
    await reviewPanel();
    await second.waitFor();
    await select('');
    await page.waitForFunction(() => !document.querySelector('.ai [data-run], .ai .summary'));
    assert.deepEqual(posts, [7, 2, 2, 2, 2, 9].map((slot) => ({ matchId, slot })));
    assert.deepEqual(errors, []);
    console.log('ok  ', width, 'daily limit, spent budget, broken answer, no retries, one saved review per hero, deletion');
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

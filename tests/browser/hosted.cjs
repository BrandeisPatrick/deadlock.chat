// Run after an approved publication, from a checkout built with "npm run build".
// BASE=https://brandeispatrick.github.io/deadlock.chat/ node tests/browser/hosted.cjs [--mock-anthropic]
// The same command accepts the local Pages preview. No real key, deployment or account required.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { browser, viewport } = require('./engine.cjs');

const preview = 'http://localhost:4173/deadlock.chat/';
const hosted = 'https://brandeispatrick.github.io/deadlock.chat/';
const focus = '#/match/159225071?focus=187900814';
const marker = 'local-only-trajectory-test';
const providerURL = /^https:\/\/(?:api\.(?:anthropic|openai)\.com|generativelanguage\.googleapis\.com|openrouter\.ai)\//;

// getMatch allows two 30-second attempts, with up to 20 seconds of Retry-After.
async function openRecord(page, id, navigate) {
  const url = 'https://api.deadlock-api.com/v1/matches/' + id + '/metadata';
  const attempts = [];
  const failed = (req) => { if (req.url() === url) attempts.push(req.failure()?.errorText || 'network error'); };
  const received = (res) => { if (res.url() === url) attempts.push(res.status()); };
  page.on('requestfailed', failed);
  page.on('response', received);
  try {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url() === url && r.ok(), { timeout: 90000 }),
      navigate()
    ]);
    return await response.text();
  } finally {
    page.off('requestfailed', failed);
    page.off('response', received);
    console.log('     Match', id, 'metadata HTTP', attempts.join(', ') || 'no response');
  }
}

function project(url, allowHosted = false) {
  const base = new URL(url);
  const local = ['localhost', '127.0.0.1'].includes(base.hostname) && base.protocol === 'http:';
  if (local && base.href === base.origin + '/deadlock.chat/') return base;
  if (allowHosted && base.href === hosted) return base;
  throw new Error('Use the exact Pages project URL or local preview with a trailing slash');
}

async function openSite(context, base) {
  const page = await context.newPage();
  const errors = [];
  await context.route(providerURL, (route) => {
    errors.push('Unexpected provider request');
    return route.abort();
  });
  page.on('pageerror', (error) => errors.push(error.name));
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin === base.origin && (!url.pathname.startsWith(base.pathname) || url.pathname.includes('/api/'))) {
      errors.push('Request outside the static project');
    }
  });
  const response = await page.goto(base.href + '#/');
  assert.equal(response.status(), 200);
  assert.equal(page.url(), base.href + '#/');
  assert.equal(await page.locator('html[data-static]').count(), 1);
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  assert.match(policy, /script-src 'self';/);
  assert.match(policy, /form-action 'none'/);

  // Only the local preview needs help. Production must install its own worker.
  const worker = readFileSync(path.join(__dirname, '../../_site/sw.js'), 'utf8');
  const version = worker.match(/const VERSION = '([0-9a-f]{12})';/)?.[1];
  assert(version, 'Build the Pages artifact first');
  if (base.href !== hosted) await page.evaluate(() => navigator.serviceWorker.register('./sw.js'));
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const active = await page.evaluate(async () => ({
    scope: (await navigator.serviceWorker.ready).scope,
    script: navigator.serviceWorker.controller.scriptURL, caches: await caches.keys()
  }));
  assert.equal(active.scope, base.href);
  assert.equal(active.script, base.href + 'sw.js');
  assert(active.caches.includes('app-deadlock:' + base.pathname + ':' + version), 'Installed worker differs from _site/sw.js');
  console.log('ok   static project, CSP and active service worker', version);
  return { page, errors };
}

async function offlineMatch(page) {
  await page.locator('[data-export]:enabled').waitFor();
  await page.context().setOffline(true);
  // Firefox request interception can fail an offline navigation before it reaches the worker.
  await page.context().unrouteAll();
  await page.reload();
  await page.locator('#sync[data-state="offline"]').waitFor();
  await page.locator('[data-part="movement"] [data-movement-sample]').waitFor();
  await page.locator('[data-export-raw]:enabled').waitFor();
  await page.locator('[data-export]:enabled').waitFor();
  console.log('ok   saved match and movement open offline');
}

async function mockReview(b, base, { edgeCases = false } = {}) {
  // Separate from the offline test. No service worker may bypass the request interceptor.
  const context = await b.newContext({ ...viewport(390, 844), serviceWorkers: 'block' });
  const page = await context.newPage();
  const key = 'sk-ant-' + marker;
  const prompts = [];
  const errors = [];
  const headers = {
    'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access, anthropic-beta, content-type'
  };
  page.on('pageerror', (error) => errors.push(error.name));
  page.on('console', (message) => { if (message.text().includes(marker)) errors.push('Key logged'); });
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const auth = url.origin === 'https://api.anthropic.com';
    const fields = await req.allHeaders();
    const unsafe = Object.entries(fields).some(([name, value]) => value.includes(marker) && !(auth && name === 'x-api-key'));
    if (unsafe || req.url().includes(marker) || req.postData()?.includes(marker)) {
      errors.push('Unexpected key destination');
      return route.abort();
    }
    if (!auth) {
      const site = url.origin === base.origin && url.pathname.startsWith(base.pathname) && !url.pathname.includes('/api/');
      const image = req.resourceType() === 'image' && !providerURL.test(req.url());
      if (req.method() === 'GET' && (site || url.origin === 'https://api.deadlock-api.com' || image)) return route.continue();
      errors.push('Unexpected external request');
      return route.abort();
    }
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (fields['x-api-key'] !== key) return route.abort();
    if (req.method() === 'GET' && url.pathname === '/v1/models') {
      return route.fulfill({ headers, json: { data: [{ id: 'claude-opus-5-6' }] } });
    }
    if (req.method() !== 'POST' || url.pathname !== '/v1/messages') return route.abort();
    prompts.push(req.postData());
    const events = [
      { type: 'content_block_delta', delta: { type: 'text_delta', text: '## Verdict\nLocal test review' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' }
    ];
    const body = events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join('');
    return route.fulfill({ headers, contentType: 'text/event-stream', body });
  });
  try {
    const metadata = await openRecord(page, 159225071, () => page.goto(base.href + focus));
    const { players } = JSON.parse(metadata).match_info;
    await page.getByRole('link', { name: 'Add your API key' }).click();
    await page.locator('.settings-provider:has([value="anthropic"])').click();
    await page.locator('#ai-key').fill(key);
    await page.locator('[data-save]').click();
    await page.locator('[data-model]').waitFor();
    await page.getByRole('link', { name: 'Back to the match' }).click();
    async function review(roster = players) {
      const count = prompts.length;
      await page.getByRole('button', { name: 'Review my match' }).click();
      await page.locator('.ai-review').getByText('Local test review').waitFor();
      assert.equal(prompts.length, count + 1);
      const body = prompts.at(-1);
      assert(!/match_paths|x_pos|y_pos|damage_matrix|account_id|death_pos/.test(body), 'Raw metadata sent to coach');
      assert(!roster.some((p) => p.account_id && body.includes(String(p.account_id))), 'Account ID sent to coach');
      assert(body.length < 100000, 'Unexpectedly large review body');
      const { system, messages } = JSON.parse(body);
      assert(/never infer.*isolated player/i.test(system), 'Missing limit on unsupported isolation claims');
      // An ability description can legitimately refer to an "isolated" enemy.
      return messages[0].content.split('## Abilities of')[0];
    }
    const prompt = await review();
    assert(prompt.includes('Movement estimates') && prompt.includes('34:23 Lady Geist died, 2% last live health, Player combat, movement Normal'));
    assert(prompt.includes('Ability 31813') && prompt.includes('nominal seconds'));
    assert(prompt.includes('1341 net souls') && !prompt.includes('34:49 Lady Geist died'));
    assert(!prompt.includes('-1450.4062') && !prompt.includes('-8379.406'), 'Raw death coordinates sent');
    if (edgeCases) {
      const other = players.find((p) => p.player_slot === 11);
      await page.goto(base.href + '#/match/159225071?focus=' + other.account_id);
      const ambiguous = await review();
      assert(!/34:32 [^\n]* died,|\bisolated\b/i.test(ambiguous), 'Uncertain death given a movement estimate');
      const legacy = await openRecord(page, 73741806, () => page.goto(base.href + focus.replace('159225071', '73741806')));
      const absent = await review(JSON.parse(legacy).match_info.players);
      assert(absent.includes('No reliable movement evidence') && !/last live health|\bisolated\b/i.test(absent));
      console.log('ok   no movement claims for missing or ambiguous samples');
    }
    const storage = await context.storageState({ indexedDB: true });
    assert(!JSON.stringify(storage).includes(marker), 'Test key persisted in browser storage');
    assert(!await page.evaluate((m) => JSON.stringify(sessionStorage).includes(m), marker), 'Test key persisted in session');
    await page.reload();
    await page.locator('.ai-review').getByText('Local test review').waitFor();
    await page.locator('.ai [data-settings]').waitFor();
    assert.equal(await page.locator('[data-run]').count(), 0);
    assert.deepEqual(errors, []);
    console.log('ok   simulated Anthropic review from Settings, compact movement evidence and key cleared on reload');
  } finally { await context.close(); }
}

async function smoke() {
  if (!process.env.BASE) throw new Error('Set BASE to the approved Pages URL or the local preview');
  const base = project(process.env.BASE, true);
  const b = await browser.launch();
  try {
    const context = await b.newContext(viewport(390, 844));
    const { page, errors } = await openSite(context, base);
    const search = page.getByRole('combobox', { name: 'Steam name, profile link or match ID', exact: true });
    await search.fill('frog');
    await page.locator('[role="option"][href^="#/player/"]').first().click();
    await page.locator('.match-row, .match-table tbody tr').first().waitFor();
    for (const [tab, heading] of [['heroes', 'Heroes'], ['items', 'Items']]) {
      await page.locator('#nav [data-tab="' + tab + '"]').click();
      // Both lists share markup. Wait until the requested route replaces the previous one.
      await page.getByRole('heading', { level: 1, name: heading, exact: true }).waitFor();
      await page.locator('[data-list] [data-open]').first().waitFor();
    }
    await page.locator('#nav [data-tab="home"]').click();
    await search.fill('159225071');
    const metadata = await openRecord(page, 159225071, () => page.locator('[role="option"][href="#/match/159225071"]').click());
    await page.locator('[data-part="movement"] [data-movement-sample]').waitFor();
    console.log('ok   Steam name, player history, hero and item statistics, match ID search');
    await page.locator('[data-export]:enabled').waitFor();
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator('[data-export-raw]').click()]);
    assert.equal(file.suggestedFilename(), 'deadlock-match-159225071-metadata.json');
    const text = readFileSync(await file.path(), 'utf8');
    assert(text === metadata, 'Download differs from the original API text');
    const { match_info: match } = JSON.parse(text);
    assert.equal(match.match_id, 159225071);
    assert.equal(match.players.length, 12);
    assert.equal(match.match_paths.paths.length, 12);
    assert(match.damage_matrix.damage_dealers.length);
    console.log('ok   downloaded and opened full JSON with paths and damage records');
    await offlineMatch(page);
    assert.deepEqual(errors, []);
    await context.close();
    if (process.argv.includes('--mock-anthropic')) await mockReview(b, base);
  } finally { await b.close(); }
}

function fail(error) {
  console.error('FAIL', error.message.replaceAll(marker, '[test value]'));
  process.exitCode = 1;
}

if (require.main === module) smoke().catch(fail);
module.exports = { project, preview, focus, openSite, offlineMatch, mockReview, fail };

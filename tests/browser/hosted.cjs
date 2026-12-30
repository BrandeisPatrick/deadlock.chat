// Run after a release, from a checkout built like it with "npm run build:site".
// BASE=https://brandeispatrick.github.io/deadlock.chat/ node tests/browser/hosted.cjs
// The same command accepts the local Pages preview. Never generates a paid review.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { browser, viewport, unfold } = require('./engine.cjs');

const preview = 'http://localhost:4173/deadlock.chat/';
const hosted = 'https://brandeispatrick.github.io/deadlock.chat/';
const focus = '#/match/159225071?focus=187900814';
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
  // Keep this a read-only smoke check, even if the built site has a configured coach.
  await context.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const site = url.origin === base.origin && url.pathname.startsWith(base.pathname) && !url.pathname.includes('/api/');
    const stats = url.origin === 'https://api.deadlock-api.com' || url.origin === 'https://assets-bucket.deadlock-api.com';
    const image = req.resourceType() === 'image' && !providerURL.test(req.url()) && !url.hostname.endsWith('.workers.dev');
    if (req.method() === 'GET' && (site || stats || image)) return route.continue();
    errors.push('Unexpected destination or non-GET request');
    return route.abort();
  });
  page.on('response', (res) => {
    if (res.status() === 429 && res.url().startsWith('https://api.deadlock-api.com/')) {
      // Stop here, before the app automatically retries or another match is requested.
      page.close({ reason: 'Public Deadlock API rate limit (HTTP 429). Retry later.' }).catch(() => {});
    }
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
  const origin = await page.locator('meta[name="coach-origin"]').getAttribute('content');
  if (origin) assert.match(origin, /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/);
  const connections = policy.match(/connect-src ([^;]+)/)[1].split(/\s+/);
  assert.deepEqual(connections.sort(), [
    "'self'", 'https://api.deadlock-api.com', 'https://assets-bucket.deadlock-api.com', ...(origin ? [origin] : [])
  ].sort(), 'Unexpected connection policy');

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

async function checkCoach(page) {
  const coach = page.locator('.ai');
  const summary = coach.locator('summary');
  await summary.click();
  assert.equal(await coach.locator('input, textarea, [data-settings]').count(), 0);
  assert.doesNotMatch(await coach.innerText(), /API key/i);
  const configured = await page.locator('meta[name="coach-origin"]').getAttribute('content');
  if (configured) {
    assert.equal(await summary.locator('[data-state]').innerText(), 'Free');
    // A player without a saved review. Inspect availability only. Never click.
    const other = await coach.locator('[data-review-focus] option').evaluateAll((all) => all.find((o) => o.value && !/Lady Geist/.test(o.textContent)).value);
    await coach.locator('[data-review-focus]').selectOption(other);
    await coach.locator('[data-run]').waitFor();
  } else {
    assert.equal(await summary.locator('[data-state]').innerText(), 'Not enabled');
    await coach.getByText(/coach is not in yet/).waitFor();
    assert.equal(await coach.locator('[data-run], [data-review-focus]').count(), 0);
  }
  await summary.click();
  console.log('ok   keyless coach panel,', configured ? 'configured' : 'disabled', 'without a review request');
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
      await page.locator('#nav [data-tab="stats"]').click();
      await page.locator('#subnav [data-tab="' + tab + '"]').click();
      // Both lists share markup. Wait until the requested route replaces the previous one.
      await page.getByRole('heading', { level: 1, name: heading, exact: true }).waitFor();
      await page.locator('[data-list] [data-open]').first().waitFor();
    }
    await page.locator('#nav [data-tab="home"]').click();
    await search.fill('159225071');
    const metadata = await openRecord(page, 159225071, () => page.locator('[role="option"][href="#/match/159225071"]').click());
    await unfold(page, 'movement', 'data');
    await page.locator('[data-part="movement"] [data-movement-sample]').waitFor();
    console.log('ok   Steam name, player history, hero and item statistics, match ID search');
    await checkCoach(page);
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
  } finally { await b.close(); }
}

function fail(error) {
  console.error('FAIL', error.message);
  process.exitCode = 1;
}

if (require.main === module) smoke().catch(fail);
module.exports = { project, preview, focus, openSite, openRecord, offlineMatch, checkCoach, fail };

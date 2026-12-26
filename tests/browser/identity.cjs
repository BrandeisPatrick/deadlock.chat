// BASE=http://localhost:4173/deadlock.chat/ node tests/browser/identity.cjs
// Synthetic accounts only. The local app is real, all remote requests are intercepted.
const assert = require('node:assert/strict');
const { browser, viewport } = require('./engine.cjs');

const base = new URL(process.env.BASE || 'http://localhost:4173/deadlock.chat/');
if (!['localhost', '127.0.0.1'].includes(base.hostname) || base.protocol !== 'http:' || base.href !== base.origin + '/deadlock.chat/') {
  throw new Error('Use a local /deadlock.chat/ preview with a trailing slash');
}
const accounts = [4200000001, 4200000002];
const name = 'Twin Pilot';
const steamId = (account) => String(76561197960265728n + BigInt(account));
const steamURL = (account) => 'https://steamcommunity.com/profiles/' + steamId(account);
const profile = (account_id) => ({ account_id, personaname: name, matches_played_last_30d: 1 });
const matchId = (account) => 91001 + accounts.indexOf(account);
const match = (account) => ({
  match_id: matchId(account), hero_id: 1, player_team: 0, match_result: 0, game_mode: 1, match_mode: 1,
  player_kills: 2, player_deaths: 3, player_assists: 4, start_time: Math.floor(Date.now() / 1000) - 3600, match_duration_s: 1500
});

async function check(b, width) {
  const context = await b.newContext({ ...viewport(width, 844), serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  const pending = Promise.withResolvers();
  let limited = true;
  let refusals = 0;
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => errors.push(error.name));
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const local = url.origin === base.origin && url.pathname.startsWith(base.pathname) && !url.pathname.includes('/api/');
    if (req.method() === 'GET' && local) return route.continue();
    if (req.resourceType() === 'image') return route.abort();
    if (url.origin !== 'https://api.deadlock-api.com' || req.method() !== 'GET') {
      errors.push('Unexpected external or server request');
      return route.abort();
    }
    const reply = (json, status = 200) => route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } });
    if (url.pathname === '/v1/players/steam-search') {
      const query = url.searchParams.get('search_query');
      if (query === String(accounts[0])) return reply([]);
      if (query === name.toLowerCase()) {
        await pending.promise;
        return reply(accounts.map(profile));
      }
      if (query === 'retry') {
        if (limited) { refusals++; return reply({}, 429); }
        return reply([{ ...profile(accounts[0]), personaname: 'Retry' }]);
      }
      errors.push('Unexpected name search');
    }
    if (url.pathname === '/v1/players/steam') {
      const ids = url.searchParams.get('account_ids').split(',').map(Number);
      return reply(accounts.filter((id) => ids.includes(id)).map(profile));
    }
    const history = url.pathname.match(/^\/v1\/players\/(\d+)\/match-history$/);
    if (history && accounts.includes(Number(history[1]))) return reply([match(Number(history[1]))]);
    if (url.pathname.endsWith('/metadata')) return reply({}, 404);
    return reply([]); // Default examples, ranks, connections and aggregate statistics.
  });

  const input = page.locator('input[role="combobox"]');
  const choices = page.locator('.search-option');
  const home = () => page.locator('#nav [data-tab="home"]').click();
  const historyLink = (id) => page.locator('[data-history] a[href="#/match/' + matchId(id) + '?focus=' + id + '"]');
  async function verifyProfile(id) {
    await page.waitForURL(base.href + '#/player/' + id);
    await historyLink(id).waitFor();
    const link = page.locator('.player-steam');
    await link.waitFor();
    assert.equal((await link.innerText()).trim(), 'Steam profile');
    assert.equal(await link.getAttribute('href'), steamURL(id));
    assert.equal(await page.locator('.player-title h1 bdi').textContent(), name);
  }

  try {
    await page.goto(base.href + '#/');
    await page.getByRole('heading', { name: 'Example players' }).waitFor();
    const defaults = await page.locator('.saved-link').count();
    assert(defaults > 0);

    // The first Enter must be processed while the name lookup is still pending.
    await input.fill(name);
    await input.press('Enter');
    pending.resolve();
    await page.locator('.search-status').filter({ hasText: /numeric Steam profile link or SteamID64/ }).waitFor();
    assert.equal(await choices.count(), 2);
    for (const [i, id] of accounts.entries()) {
      const option = choices.nth(i);
      assert.equal(await option.getAttribute('href'), '#/player/' + id);
      assert.equal(await option.locator('strong').textContent(), name);
      await option.getByText('SteamID64 ' + steamId(id), { exact: true }).waitFor();
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await input.press('Enter');
    assert.equal(page.url(), base.href + '#/');
    assert.equal(await input.getAttribute('aria-expanded'), 'true');
    assert.equal(await input.getAttribute('aria-activedescendant'), null);
    await input.press('ArrowDown');
    await input.press('ArrowDown');
    assert.equal(await input.getAttribute('aria-activedescendant'), await choices.nth(1).getAttribute('id'));
    await input.press('Enter');
    await verifyProfile(accounts[1]);
    console.log('ok  ', width, 'namesakes stay open before and after loading, keyboard chooses the second account');

    await page.locator('.player-save').click();
    await page.locator('.player-save[aria-pressed="true"]').waitFor();
    await historyLink(accounts[1]).click();
    await page.getByText('There is no record of this match', { exact: true }).waitFor();
    await home();
    await page.getByRole('heading', { name: 'Saved players' }).waitFor();
    const personal = page.locator('.saved-link[href="#/player/' + accounts[1] + '"]');
    await personal.waitFor();
    assert.equal(await personal.locator('.saved-name').textContent(), name);
    assert.equal(await personal.locator('.saved-example').count(), 0);
    assert.equal(await page.locator('.saved-link').count(), defaults + 1);
    assert.deepEqual(await page.locator('.saved-example:visible').allTextContents(), Array(defaults).fill('Example'));

    await input.fill(steamURL(accounts[0]));
    await input.press('Enter');
    await verifyProfile(accounts[0]);
    console.log('ok  ', width, 'missing match recovery, mixed example and personal labels, numeric Steam link');

    await home();
    await input.fill('retry');
    await page.locator('.search-note[role="alert"]').getByText(/Too many requests/).waitFor();
    assert(refusals > 0);
    limited = false;
    await page.locator('.search-note [data-again]').click();
    await choices.getByText('Retry', { exact: true }).waitFor();
    await input.fill(steamId(accounts[1]));
    await input.press('Enter');
    await verifyProfile(accounts[1]);
    await home();
    await input.fill(String(accounts[0]));
    await input.press('Enter');
    await page.locator('.search-status').filter({ hasText: /Choose a match or a Steam account/ }).waitFor();
    assert.equal(await choices.first().getAttribute('href'), '#/player/' + accounts[0]);
    assert.equal(await choices.nth(1).getAttribute('href'), '#/match/' + accounts[0]);
    await choices.filter({ hasText: 'SteamID64 ' + steamId(accounts[0]) }).getByText(name, { exact: true }).waitFor();
    await input.press('Enter');
    assert.equal(page.url(), base.href + '#/');
    assert.equal(await choices.count(), 2);
    await page.locator('.search-option[href="#/player/' + accounts[0] + '"]').click();
    await verifyProfile(accounts[0]);
    await home();
    console.log('ok  ', width, 'a short numeric ID offers the matching Steam account and match separately');
    const example = page.locator('.saved-link').filter({ has: page.locator('.saved-example') }).first();
    const exampleHref = await example.getAttribute('href');
    await example.click();
    await page.locator('.player-save[aria-pressed="false"]').click();
    await page.locator('.player-save[aria-pressed="true"]').waitFor();
    await home();
    const promoted = page.locator('.saved-link[href="' + exampleHref + '"]');
    await promoted.waitFor();
    assert.equal(await promoted.locator('.saved-example').count(), 0);
    assert.equal(await page.locator('.saved-link').count(), defaults + 1);
    await page.goto(base.href + '#/settings');
    await page.getByText(/2 players saved/).waitFor();
    console.log('ok  ', width, 'examples become saved only when chosen and agree with Settings');
    assert.deepEqual(errors, []);
    console.log('ok  ', width, 'search recovered after HTTP 429 and SteamID64 opened the saved account');
  } finally {
    pending.resolve();
    await context.close();
  }
}

(async () => {
  const b = await browser.launch();
  try {
    for (const width of [390, 1280]) await check(b, width);
  } finally { await b.close(); }
})().catch((error) => { console.error('FAIL', error.message); process.exitCode = 1; });

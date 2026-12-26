// A retried old custom name: picture, full list, removal while the lookup runs, focus
const { run, base } = require('../lib.cjs');
const H = { 'access-control-allow-origin': '*' };
const setup = async (c, old, reply) => {
  await c.route('**/api/steam-user*', async (r) => { const name = r.request().url().split('=')[1]; const [status, id, ms] = await reply(name); if (ms) await new Promise((d) => setTimeout(d, ms)); return r.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ deadlockAccountId: id }) }).catch(() => {}); });
  await c.route('**/match-history*', (r) => r.fulfill({ status: 200, headers: H, contentType: 'application/json', body: '[]' }));
  await c.route('**/players/steam?*', (r) => { const ids = decodeURIComponent(r.request().url().split('account_ids=')[1]).split(','); return r.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify(ids.map((id) => ({ account_id: +id, personaname: 'Steam ' + id, avatarmedium: `https://avatars.steamstatic.com/${id}.jpg`, avatar: '' }))) }); });
  await c.addInitScript((v) => { if (!localStorage.getItem('seed')) { localStorage.setItem('seed', '1'); localStorage.setItem('deadlock_saved_profiles', JSON.stringify(v)); } }, old);
};
const list = (p) => p.evaluate(() => JSON.parse(localStorage.deadlock_players_v2).map((x) => `${x.accountId}:${x.label}:${x.avatar ? 'pic' : 'NO PIC'}${x.sample ? ':sample' : ''}`).join(', '));
const text = async (p) => (await p.locator('[data-list]').innerText()).replace(/\n+/g, ' | ');
const tests = {
  async picture() { await run(async (p, c) => {
    let up = false; await setup(c, [{ id: 1, name: 'Mine', query: '155771412' }, { id: 2, name: '', query: 'https://steamcommunity.com/id/somebody' }], () => (up ? [200, 555] : [502]));
    await p.goto(base + '#/'); await p.waitForSelector('[data-migrate]'); await p.waitForTimeout(1500); console.log('  before', await list(p));
    up = true; await p.click('[data-migrate]'); await p.waitForTimeout(3000); console.log('  after Try again', await list(p), '//', await text(p));
    await p.reload(); await p.waitForTimeout(2500); console.log('  after reload', await list(p)); }); },
  async full() { await run(async (p, c) => {
    let up = false; await setup(c, [{ id: 1, name: 'Mine', query: '155771412' }, { id: 2, name: 'Gabe', query: 'https://steamcommunity.com/id/somebody' }], () => (up ? [200, 555] : [502]));
    await p.goto(base + '#/'); await p.waitForSelector('[data-migrate]'); const code = Array.from({ length: 23 }, (_, i) => (5000 + i).toString(36)).join('.');
    await p.goto(base + '#/import?p=' + code); await p.click('[data-add]'); await p.waitForSelector('[data-migrate]'); await p.waitForTimeout(800);
    console.log('  saved', (await list(p)).split(',').length, '|', (await text(p)).slice(-110)); up = true; await p.click('[data-migrate]'); await p.waitForTimeout(1500);
    console.log('  after Try again: line', await p.locator('[data-migrate]').count(), 'Gabe saved', /555:/.test(await list(p)), 'toast', await p.evaluate(() => document.querySelector('#toast')?.innerText), await p.evaluate(() => localStorage.deadlock_players_migrated)); }); },
  async oldfull() { await run(async (p, c) => {
    // 24 ids + 1 vanity in the old list
    await setup(c, [...Array.from({ length: 24 }, (_, i) => ({ id: i, name: 'Old ' + i, query: String(155771412 + i) })), { id: 99, name: 'Gabe', query: 'https://steamcommunity.com/id/somebody' }], () => [200, 555]);
    await p.goto(base + '#/'); await p.waitForSelector('.saved-row'); await p.waitForTimeout(2000); console.log('  saved', (await list(p)).split(',').length, 'Gabe', /555:/.test(await list(p)), await p.evaluate(() => localStorage.deadlock_players_migrated)); }); },
  async removeAll() { await run(async (p, c) => {
    let status = 502; await setup(c, [{ id: 1, name: 'Mine', query: '155771412' }, { id: 2, name: 'Gone', query: 'https://steamcommunity.com/id/somebody' }], () => [status]);
    await p.goto(base + '#/'); await p.waitForSelector('[data-migrate]'); await p.click('[data-edit]'); await p.click('[data-remove]'); await p.click('[data-edit]'); await p.waitForTimeout(300);
    console.log('  removed the only player:', await text(p)); status = 404; await p.click('[data-migrate]'); await p.waitForTimeout(1500); console.log('  after Try again:', await text(p)); }); },
  async race() { await run(async (p, c) => {
    await setup(c, [{ id: 1, name: 'Mine', query: '155771412' }, { id: 2, name: 'Aa', query: 'https://steamcommunity.com/id/aaa' }, { id: 3, name: 'Bb', query: 'https://steamcommunity.com/id/bbb' }], (n) => [200, n === 'aaa' ? 555 : 556, 1500]);
    await p.goto(base + '#/'); await p.waitForSelector('.saved-row'); await p.click('[data-edit]'); await p.waitForSelector('[data-remove="555"]'); await p.click('[data-remove="555"]'); await p.click('[data-remove="155771412"]'); await p.waitForTimeout(2500);
    console.log('  ', await text(p), '//', await list(p)); await p.click('[data-undo="555"]'); await p.waitForTimeout(300); console.log('  ', await text(p), '//', await list(p)); await p.reload(); await p.waitForTimeout(3000); console.log('  reload', await text(p)); }); },
  async focus() { await run(async (p, c) => {
    await setup(c, [{ id: 1, name: 'Mine', query: '155771412' }, { id: 2, name: 'Gone', query: 'https://steamcommunity.com/id/somebody' }], () => [502]);
    await p.goto(base + '#/'); await p.waitForSelector('[data-migrate]'); await p.waitForTimeout(1000); await p.focus('[data-migrate]'); await p.keyboard.press('Enter'); await p.waitForTimeout(1000); console.log('  focus after a retry that fails', await p.evaluate(() => document.activeElement.outerHTML.slice(0, 80)), '| toast:', await p.evaluate(() => document.querySelector('#toast')?.innerText)); }, { mobile: false, width: 1100 }); }
};
(async () => { for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(tests)) { console.log(name); await tests[name](); } })();

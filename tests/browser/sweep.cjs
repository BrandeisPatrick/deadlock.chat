const { browser, viewport, out } = require('./engine.cjs');

// Each check needs the actual content. The shell and a loading placeholder can both fit perfectly.
const routes = {
  home: ['#/', '.saved-form'],
  player: ['#/player/187900814', '.match-row, .match-table tbody a'],
  match: ['#/match/159225071', '.view:has(.lane-sides) .ai summary'],
  brawl: ['#/match/157458131', '[data-part="scoreboard"] [data-open]'],
  matchups: ['#/matchups', '.hero-grid'],
  hero: ['#/matchups/1', '.mu-table'],
  haze: ['#/matchups/13', '.mu-table'],
  versus: ['#/matchups/1/2', '.vs-table'],
  draft: ['#/draft', '[data-add]'],
  draftfull: ['#/draft?a=1,2,3,4,6,7&b=8,10,11,12,13,14', '.draft-grid'],
  heroes: ['#/heroes', '[data-list] [data-open]'],
  items: ['#/items', '[data-list] [data-open]'],
  settings: ['#/settings', '[data-clear-reviews]'],
  import: ['#/import?p=abc', '[data-add]'],
  unknown: ['#/nope', '[role="combobox"]']
};
const only = process.argv[2]?.split(',');
for (const name of only ?? []) {
  if (!Object.hasOwn(routes, name)) throw new Error(`Unknown route: ${name}`);
}

function measure(width) {
  const wide = [...document.querySelectorAll('body *')].filter((element) => {
    const box = element.getBoundingClientRect();
    if (!box.width || box.right <= width + 1) return false;
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(parent).overflowX)) return false;
    }
    return true;
  }).slice(0, 3).map((e) => e.tagName + '.' + e.className);
  const small = new Set();
  let fields = 0;
  for (const element of document.querySelectorAll('a,button,select,input,textarea,summary')) {
    const style = getComputedStyle(element);
    if (!element.getClientRects().length || style.visibility === 'hidden') continue;
    if (element.matches('input,select,textarea') && parseFloat(style.fontSize) < 16) fields++;
    if (element.closest('p,li>span,.sr-only')) continue;
    const target = ['checkbox', 'radio'].includes(element.type) ? element.closest('label') ?? element : element;
    const box = target.getBoundingClientRect();
    if (box.width && box.height && Math.min(box.width, box.height) < 43.5) {
      small.add(`${target.tagName}.${target.className} ${Math.round(box.width)}x${Math.round(box.height)}`);
    }
  }
  return { pageWidth: document.documentElement.scrollWidth, wide, small: [...small], fields, title: document.querySelector('h1')?.textContent };
}

async function check(context, width, name, [hash, ready]) {
  const page = await context.newPage();
  const messages = new Set();
  const failures = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) messages.add(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => failures.push(`PAGEERROR ${e.message}`));
  try {
    await page.goto((process.env.BASE || 'http://localhost:5173/') + hash);
    await page.locator(ready).first().waitFor({ timeout: 30000 });
    // Give background requests (e.g. hero trends and Steam names) time to redraw.
    await page.waitForLoadState('networkidle', { timeout: 15000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => document.querySelector('#sync').dataset.state !== 'syncing' &&
      !document.querySelector('main [aria-busy="true"]'), null, { timeout: 15000 });
    const result = await page.evaluate(measure, width);
    if (!result.title) failures.push('missing heading');
    if (result.pageWidth > width) failures.push(`OVERFLOW ${result.pageWidth} ${result.wide}`);
    if (result.small.length) failures.push(`small targets ${result.small.slice(0, 6).join(', ')}`);
    if (result.fields) failures.push(`${result.fields} small fields`);
    if (!failures.length) console.log(width, name, 'ok |', result.title);
  } catch (error) {
    failures.push(error.message.split('\n').slice(0, 3).join(' '));
  } finally {
    await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true, timeout: 15000 })
      .catch((error) => failures.push(error.message));
    await page.close();
  }
  for (const message of messages) console.log('   ', message);
  for (const failure of failures) {
    console.log('FAIL', width, name, failure);
    process.exitCode = 1;
  }
}

(async () => {
  const b = await browser.launch();
  try {
    for (const width of [360, 390, 1280]) {
      const context = await b.newContext(viewport(width, width < 800 ? 844 : 800));
      for (const [name, route] of Object.entries(routes)) {
        if (!only || only.includes(name)) await check(context, width, name, route);
      }
      await context.close();
    }
  } finally { await b.close(); }
})();

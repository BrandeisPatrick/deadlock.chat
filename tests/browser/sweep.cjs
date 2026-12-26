const { chromium } = require('playwright');
const OUT = __dirname + '/out/';
const routes = { home: '#/', player: '#/player/187900814', match: '#/match/159225071', brawl: '#/match/157458131', matchups: '#/matchups', hero: '#/matchups/1', versus: '#/matchups/1/2', draft: '#/draft', draftfull: '#/draft?a=1,2,3,4,6,7&b=8,10,11,12,13,14', heroes: '#/heroes', items: '#/items', settings: '#/settings', import: '#/import?p=abc', unknown: '#/nope' };
const only = process.argv[2]?.split(',');
(async () => {
  const b = await chromium.launch();
  for (const width of [360, 390, 1280]) {
    const phone = width < 800;
    const c = await b.newContext({ viewport: { width, height: phone ? 780 : 800 }, isMobile: phone, hasTouch: phone });
    for (const [name, hash] of Object.entries(routes)) {
      if (only && !only.includes(name)) continue;
      const p = await c.newPage(); const errors = new Set();
      p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.add(m.text().slice(0, 200)); });
      p.on('pageerror', (e) => errors.add('PAGEERROR ' + e.message));
      await p.goto('http://localhost:5173/' + hash); await p.waitForTimeout(6000);
      const r = await p.evaluate((w) => {
        const wide = [...document.querySelectorAll('body *')].filter((e) => { const b = e.getBoundingClientRect(); if (!(b.width && b.right > w + 1)) return false; for (let q = e.parentElement; q; q = q.parentElement) { const s = getComputedStyle(q); if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) return false; } return true; }).slice(0, 3).map((e) => e.tagName + '.' + e.className);
        const small = [...document.querySelectorAll('a,button,select,input,summary')].filter((e) => { const b = e.getBoundingClientRect(); const s = getComputedStyle(e); return b.width && b.height && s.visibility !== 'hidden' && !e.closest('p,li>span,.sr-only') && (b.height < 43.5) && !['checkbox', 'radio'].includes(e.type); }).map((e) => `${e.tagName}.${String(e.className).slice(0, 24)} ${Math.round(e.getBoundingClientRect().height)}`);
        return { sw: document.documentElement.scrollWidth, wide, small: [...new Set(small)].slice(0, 6), h1: document.querySelector('h1')?.textContent.slice(0, 40), fields: [...document.querySelectorAll('input,select,textarea')].filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).length };
      }, width);
      console.log(width, name, r.sw > width ? `OVERFLOW ${r.sw} ${r.wide}` : 'ok', '|', r.h1, phone && r.small.length ? '| small: ' + r.small.join('; ') : '', r.fields ? `| ${r.fields} small fields` : '', errors.size ? '\n   ' + [...errors].join('\n   ') : '');
      await p.screenshot({ path: `${OUT}${name}-${width}.png`, fullPage: true }); await p.close();
    }
    await c.close();
  }
  await b.close();
})();

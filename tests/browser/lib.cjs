const { chromium } = require('playwright');
const base = process.env.BASE || 'http://localhost:5173/';
exports.base = base;
exports.y = (p) => p.evaluate(() => Math.round(scrollY));
exports.run = async (fn, { width = 390, height = 780, mobile = true, name = '', init } = {}) => {
  const b = await chromium.launch();
  const kill = setTimeout(() => { console.log('TIMEOUT'); b.close().finally(() => process.exit(1)); }, Number(process.env.MAX || 170000));
  const c = await b.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
  c.setDefaultTimeout(40000);
  if (init) await c.addInitScript(init);
  const p = await c.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push('PE ' + e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  try { await fn(p, c, b); } catch (e) { console.log('THREW', e.message.split('\n').slice(0, 4).join(' / ')); }
  if (errs.length) console.log('console:', [...new Set(errs)].join(' ;; ').slice(0, 800));
  clearTimeout(kill); await c.close(); await b.close();
};

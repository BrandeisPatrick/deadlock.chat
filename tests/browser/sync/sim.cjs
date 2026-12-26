// Simulated CDN (300 s fresh, 60 s stale-while-revalidate) in front of a simulated origin, on a fake clock.
const { chromium } = require('playwright');
const base = process.env.BASE ?? 'http://localhost:5173/';
exports.start = async (opt = {}) => {
  const browser = await chromium.launch();
  const c = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
  const T0 = Date.UTC(2026, 11, 26, 12, 0, 0);
  const s = { now: T0, T0, log: [], cdn: new Map(), history: opt.history ?? (() => []), fail: null, c, browser, toasts: [] };
  const h = { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*', 'content-type': 'application/json' };
  await c.route('https://api.deadlock-api.com/**', async (r) => {
    const u = r.request().url(); const at = Math.round((s.now - T0) / 1000);
    if (/match-history/.test(u)) {
      const id = Number(u.match(/players\/(\d+)/)[1]);
      if (s.fail) { const f = s.fail(u, id); if (f) { s.log.push({ at, u, id, status: f.status }); return r.fulfill({ status: f.status, headers: h, body: f.body ?? '{}' }); } }
      let copy = s.cdn.get(u); let age = copy ? (s.now - copy.born) / 1000 : Infinity; let cache;
      const origin = () => ({ born: s.now, body: JSON.stringify(s.history(id, s.now)) });
      let out;
      if (age < 300) { cache = 'HIT'; out = copy; }
      else if (age < 360) { cache = 'STALE'; out = copy; s.cdn.set(u, origin()); }
      else { cache = 'MISS'; age = 0; out = origin(); s.cdn.set(u, out); }
      s.log.push({ at, u: u.replace(/.*players/, ''), id, cache, age: Math.round(age), n: JSON.parse(out.body).length });
      await new Promise((d) => setTimeout(d, opt.delay ?? 5));
      return r.fulfill({ status: 200, headers: { ...h, 'called-steam': 'false', ...(cache === 'MISS' ? {} : { age: String(Math.round(age)) }) }, body: out.body });
    }
    if (opt.other) { const o = opt.other(u, s); if (o) return r.fulfill({ status: o.status ?? 200, headers: h, body: JSON.stringify(o.body) }); }
    return r.fulfill({ status: 200, headers: h, body: '[]' });
  });
  await c.route('https://assets-bucket.deadlock-api.com/**', (r) => r.abort());
  const p = await c.newPage(); p.setDefaultTimeout(15000); s.p = p;
  s.errs = []; p.on('pageerror', (e) => s.errs.push(e.message));
  await p.clock.install({ time: new Date(T0) });
  await p.exposeFunction('__toast', (t) => s.toasts.push({ at: Math.round((s.now - T0) / 1000), t }));
  await p.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const b = document.querySelector('#toast'); if (b) new MutationObserver(() => window.__toast(b.textContent)).observe(b, { childList: true, subtree: true }); }); });
  s.step = async (seconds, by = 5) => { for (let i = 0; i < seconds; i += by) { s.now += by * 1000; await p.clock.runFor(by * 1000); await new Promise((d) => setTimeout(d, 25)); } };
  s.base = base;
  return s;
};
exports.match = (id, startMs, heroId = 1, win = true) => ({ match_id: id, hero_id: heroId, match_result: win ? 0 : 1, player_team: 0, player_kills: 1, player_deaths: 1, player_assists: 1, net_worth: 30000, last_hits: 100, denies: 1, hero_level: 20, match_duration_s: 1800, start_time: Math.floor(startMs / 1000), game_mode: 1, match_mode: 1 });

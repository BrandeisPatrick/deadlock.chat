// A visitor of the old site (main) comes back after the new one is deployed: the old service worker is still active.
// Usage: node tests/browser/upgrade.cjs [git ref of the old site, default 2793baa]   Needs no running server.
const { browser: engine } = require('./engine.cjs');
const { spawn, execFileSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.join(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const ok = (name, value, more = '') => { console.log(value ? 'ok  ' : 'FAIL', name, more); if (!value) process.exitCode = 1; };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Serves the old files with the cache header that Vercel sends. Without it the browser reuses its own copy of the page. */
function serveOld(folder) {
    const server = http.createServer((req, res) => {
        const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        const file = path.join(folder, name === '/' ? 'index.html' : name);
        try {
            if (!file.startsWith(folder)) throw new Error('outside');
            const body = readFileSync(file);
            res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'public, max-age=0, must-revalidate' }).end(body);
        } catch { res.writeHead(404).end(); }
    });
    return new Promise((resolve) => { server.listen(0, () => resolve(server)); });
}

(async () => {
    const folder = mkdtempSync(path.join(require('node:os').tmpdir(), 'old-site-'));
    const tar = execFileSync('git', ['archive', process.argv[2] ?? '2793baa', 'public'], { cwd: ROOT, maxBuffer: 1e9 });
    execFileSync('tar', ['-x', '-C', folder], { input: tar });
    const browser = await engine.launch();
    let dev;
    try {
        const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
        const old = await serveOld(path.join(folder, 'public'));
        const port = old.address().port;
        const base = `http://localhost:${port}/`;
        let page = await context.newPage();
        await page.goto(base);
        await wait(2000);
        await page.evaluate(async () => {
            // The old site leaves its service worker out on localhost.
            await navigator.serviceWorker.register('/sw.js');
            await navigator.serviceWorker.ready;
            const players = JSON.parse(localStorage.getItem('deadlock_saved_profiles') || '[]');
            players.unshift({ id: 'profile_1', name: 'My Friend', query: 'https://steamcommunity.com/profiles/76561198116037141' },
                { id: 'profile_2', name: 'Custom Link Friend', query: 'https://steamcommunity.com/id/somecustomname' });
            localStorage.setItem('deadlock_saved_profiles', JSON.stringify(players));
        });
        await wait(1000);
        await page.reload();
        await wait(3000);
        ok('the old worker is active', (await page.evaluate(() => caches.keys())).includes('deadlock-analytics-v1'));
        await page.close();
        old.closeAllConnections();
        await new Promise((resolve) => { old.close(resolve); });

        dev = spawn(process.execPath, ['scripts/dev-server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
        await wait(1500);
        page = await context.newPage();
        for (const load of ['first', 'second']) {
            if (load === 'first') await page.goto(base); else await page.reload();
            await page.waitForSelector('.saved-row', { timeout: 10000 }).catch(() => {});
            const seen = await page.evaluate(() => ({ rows: document.querySelectorAll('.saved-row').length, friend: document.body.innerText.includes('My Friend'), stranded: document.querySelector('[data-stranded]')?.innerText.includes('Custom Link Friend') ?? false, tabs: getComputedStyle(document.querySelector('#nav')).position }));
            ok(`${load} load: names the player whose custom link cannot be looked up`, seen.stranded);
            ok(`${load} load: new page, new styles, saved player moved over`, seen.rows > 0 && seen.friend && seen.tabs === 'fixed', JSON.stringify(seen));
            await wait(3000);
        }
        const names = await page.evaluate(() => caches.keys());
        ok('the new worker has saved the app', names.some((name) => name.startsWith('app-')), names.join(' '));
        // Old requests that end late can create it again. The new worker never reads it, and its next version deletes it.
        if (names.includes('deadlock-analytics-v1')) console.log('     the old cache is still there, which does no harm');
        await context.setOffline(true);
        await page.reload();
        ok('opens offline', await page.waitForSelector('.saved-row', { timeout: 10000 }).then(() => true, () => false));
    } finally {
        dev?.kill();
        await browser.close();
        rmSync(folder, { recursive: true, force: true });
    }
})().catch((error) => { console.error(error); process.exit(1); });

// Local dev server that mirrors the Vercel setup in vercel.json:
//   - serves static files from public/
//   - runs the serverless functions in api/ (steam-user, deadlock-proxy)
//   - rewrites every other /api/* request to https://api.deadlock-api.com/v1/*
//
// Usage: npm run dev   (then open http://localhost:3000)
// Set STEAM_API_KEY in your shell to enable vanity-URL (steamcommunity.com/id/...) lookups.

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
const UPSTREAM = 'https://api.deadlock-api.com/v1/';

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.webmanifest': 'application/manifest+json',
};

const FUNCTIONS = {
    'steam-user': () => import('../api/steam-user.mjs'),
    'deadlock-proxy': () => import('../api/deadlock-proxy.mjs'),
};

// Minimal shim of the Vercel Node.js request/response helpers.
function vercelify(req, res, url) {
    req.query = Object.fromEntries(url.searchParams);
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (body) => {
        if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify(body));
        return res;
    };
    res.send = (body) => { res.end(body); return res; };
}

async function serveStatic(res, pathname) {
    let filePath = path.join(PUBLIC_DIR, decodeURIComponent(pathname));
    if (!filePath.startsWith(PUBLIC_DIR)) {
        res.writeHead(403).end('Forbidden');
        return;
    }
    try {
        const info = await stat(filePath);
        if (info.isDirectory()) filePath = path.join(filePath, 'index.html');
        const body = await readFile(filePath);
        res.writeHead(200, {
            'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
            'Cache-Control': 'no-cache',
        });
        res.end(body);
    } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    }
}

async function proxyUpstream(req, res, url) {
    const target = UPSTREAM + url.pathname.replace(/^\/api\//, '') + url.search;
    try {
        const upstream = await fetch(target, { headers: { Accept: 'application/json' } });
        const body = Buffer.from(await upstream.arrayBuffer());
        res.writeHead(upstream.status, {
            'Content-Type': upstream.headers.get('content-type') || 'application/json',
            'Access-Control-Allow-Origin': '*',
        });
        res.end(body);
    } catch (error) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Upstream request failed', details: String(error) }));
    }
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const started = Date.now();
    res.on('finish', () => {
        if (url.pathname.startsWith('/api/')) {
            console.log(`${req.method} ${url.pathname}${url.search} -> ${res.statusCode} (${Date.now() - started}ms)`);
        }
    });

    if (url.pathname.startsWith('/api/')) {
        const name = url.pathname.slice('/api/'.length).replace(/\/$/, '');
        if (FUNCTIONS[name]) {
            vercelify(req, res, url);
            try {
                const mod = await FUNCTIONS[name]();
                await mod.default(req, res);
            } catch (error) {
                console.error(error);
                if (!res.headersSent) res.status(500).json({ error: 'Function crashed', details: String(error) });
            }
            return;
        }
        await proxyUpstream(req, res, url);
        return;
    }

    await serveStatic(res, url.pathname);
});

server.listen(PORT, () => {
    console.log(`Deadlock.chat dev server on http://localhost:${PORT}`);
    if (!process.env.STEAM_API_KEY) {
        console.log('Note: STEAM_API_KEY is not set, so steamcommunity.com/id/<vanity> lookups will fail. Name search and SteamID lookups still work.');
    }
});

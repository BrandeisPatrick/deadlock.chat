#!/usr/bin/env node
/**
 * The Pages preview serves only the built files at the project path.
 * Local development retains the old API handlers for regression checks.
 *
 *   npm run dev            http://localhost:5173
 *   npm run preview:pages  http://localhost:4173/deadlock.chat/
 *   PORT=8080 npm run dev
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PAGES = process.argv.includes('--pages');
const BASE = PAGES ? '/deadlock.chat/' : '/';
const PUBLIC = join(ROOT, PAGES ? '_site' : 'public');
const PORT = Number(process.env.PORT ?? (PAGES ? 4173 : 5173));
const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain'
};

async function configuredHeaders(pathname) {
    const { headers = [] } = JSON.parse(await readFile(join(ROOT, 'vercel.json'), 'utf8'));
    return headers.filter((rule) => new RegExp(`^${rule.source}$`).test(pathname)).flatMap((rule) => rule.headers);
}

async function callFunction(name, request, response, url) {
    const file = join(ROOT, 'api', `${name}.mjs`);
    const { mtimeMs } = await stat(file);
    const { default: handler } = await import(`${file}?v=${mtimeMs}`);
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString();
    request.query = Object.fromEntries(url.searchParams);
    try { request.body = text ? JSON.parse(text) : undefined; } catch { request.body = text; }
    response.status = (code) => { response.statusCode = code; return response; };
    response.json = (data) => { response.setHeader('Content-Type', 'application/json; charset=utf-8'); response.end(JSON.stringify(data)); return response; };
    response.send = (data) => { response.end(data); return response; };
    await handler(request, response);
}

createServer(async (request, response) => {
    const url = new URL(request.url, `http://${request.headers.host}`);
    try {
        if (!url.pathname.startsWith(BASE)) return response.writeHead(404).end('Not found');
        if (!PAGES) {
            for (const { key, value } of await configuredHeaders(url.pathname)) response.setHeader(key, value);
            const api = url.pathname.match(/^\/api\/([a-z-]+)$/);
            if (api) return await callFunction(api[1], request, response, url);
        }

        const path = normalize(decodeURIComponent(url.pathname.slice(BASE.length - 1)));
        const file = join(PUBLIC, path.endsWith('/') ? `${path}index.html` : path);
        if (!file.startsWith(PUBLIC + sep)) throw Object.assign(new Error('outside public'), { code: 'ENOENT' });
        const body = await readFile(file);
        response.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
        response.setHeader('Cache-Control', 'no-cache');
        response.end(body);
    } catch (error) {
        const missing = error.code === 'ENOENT' || error.code === 'EISDIR';
        if (!missing) console.error(error);
        if (!response.headersSent) response.statusCode = missing ? 404 : 500;
        response.end(missing ? 'Not found' : 'Server error');
    }
}).listen(PORT, () => console.log(`http://localhost:${PORT}${BASE}`));

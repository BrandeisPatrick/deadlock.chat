/** Fail the build before uploading any private project files or recognizable credentials. */
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';

const root = fileURLToPath(new URL('../_site/', import.meta.url));
const read = (file) => readFile(join(root, file), 'utf8');
const credentials = [
    /\bsk-(?:(?:ant|proj|svcacct|admin|or)-)?[a-zA-Z0-9_-]{16,}/,
    /\b(?:AIza|AQ\.)[a-zA-Z0-9_-]{24,}/,
    /\b[a-fA-F0-9]{32}\b/,
    /\b(?:gh[pousr]_|github_pat_)[a-zA-Z0-9_]{20,}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /\b(?:ANTHROPIC|OPENAI|OPENROUTER|GEMINI|STEAM)_API_KEY\b/
];

let count = 0;
for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const file = relative(root, join(entry.parentPath, entry.name));
    if (!entry.isFile() || !/^(?:_headers|LICENSE\.txt|fonts\/OFL\.txt|index\.html|manifest\.json|sw\.js|icon(?:-192|-512)?\.(?:png|svg)|share\.png|js\/[\w/-]+\.js|styles\/[\w/-]+\.css|fonts\/[\w-]+\.woff2|art\/[\w-]+\.webp|data\/[a-z]+\.json)$/.test(file)) {
        throw new Error('Unexpected public file: ' + file);
    }
    if (/^js\/ai\/(?:providers|keys|claude|prompt|movement|sse)\.js$/.test(file)) throw new Error('Unexpected provider or prompt code in ' + file);
    const content = await read(file);
    if (credentials.some((pattern) => pattern.test(content))) throw new Error('Possible credential in ' + file);
    if (/api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis\.com|openrouter\.ai|id="ai-key"|type="password"/i.test(content)) {
        throw new Error('Direct provider endpoint or credential field in ' + file);
    }
    if (content.includes('/_vercel/') || content.includes('/api/analyze')) throw new Error('Unexpected server dependency in ' + file);
    count++;
}
const fonts = await read('fonts/OFL.txt');
if (!(await read('LICENSE.txt')).includes('MIT License') || !['Saira Project Authors', 'Saira Stencil Project Authors', 'SIL OPEN FONT LICENSE Version 1.1'].every((notice) => fonts.includes(notice))) {
    throw new Error('Missing code or font license notice');
}
const index = await read('index.html');
if (!index.includes('http-equiv="Content-Security-Policy"') || !index.includes("script-src 'self'") || !index.includes("form-action 'none'")) {
    throw new Error('Missing static security policy');
}
const coach = index.match(/name="coach-origin" content="([^"]*)"/)?.[1];
if (coach !== (process.env.COACH_ORIGIN || '') || (coach && !index.includes(`connect-src 'self' ${coach} `))) {
    throw new Error('Unexpected coach destination');
}
if (!/property="og:image" content="https:\/\/[^"]+\/share\.png"/.test(index) || !(await read('share.png')).length) throw new Error('A shared link has no picture');
if (/(?:href|src)="\//.test(index)) throw new Error('A path escapes the Pages project folder');
if (!/const VERSION = '[0-9a-f]{12}';/.test(await read('sw.js'))) throw new Error('Unversioned service worker');
console.log('Checked ' + count + ' Pages files, static security policy and service worker.');

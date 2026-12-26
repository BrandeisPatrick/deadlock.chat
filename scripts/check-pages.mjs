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
    if (!entry.isFile() || !/^(?:LICENSE\.txt|fonts\/OFL\.txt|index\.html|manifest\.json|sw\.js|icon(?:-192|-512)?\.(?:png|svg)|js\/[\w/-]+\.js|styles\/[\w/-]+\.css|fonts\/[\w-]+\.woff2|data\/[a-z]+\.json)$/.test(file)) {
        throw new Error('Unexpected public file: ' + file);
    }
    if (file === 'js/ai/site.js') throw new Error('A server review client was included');
    const content = await read(file);
    if (credentials.some((pattern) => pattern.test(content))) throw new Error('Possible credential in ' + file);
    if (content.includes('/_vercel/') || content.includes('/api/analyze')) throw new Error('Unexpected server dependency in ' + file);
    count++;
}
const fonts = await read('fonts/OFL.txt');
if (!(await read('LICENSE.txt')).includes('MIT License') || !['Inter Project Authors', 'Space Mono Project Authors', 'SIL OPEN FONT LICENSE Version 1.1'].every((notice) => fonts.includes(notice))) {
    throw new Error('Missing code or font license notice');
}
const index = await read('index.html');
if (!index.includes('http-equiv="Content-Security-Policy"') || !index.includes("script-src 'self'") || !index.includes("form-action 'none'")) {
    throw new Error('Missing static security policy');
}
if (/(?:href|src)="\//.test(index)) throw new Error('A path escapes the Pages project folder');
if (!/const VERSION = '[0-9a-f]{12}';/.test(await read('sw.js'))) throw new Error('Unversioned service worker');
console.log('Checked ' + count + ' Pages files, static security policy and service worker.');

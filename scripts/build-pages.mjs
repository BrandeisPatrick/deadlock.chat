/**
 * GitHub Pages serves every uploaded file. Copy the browser entry point, the
 * modules and styles it uses, and a fixed list of public assets. Never upload
 * the repository, server functions, environment files or legacy app directory.
 */
import { copyFile, lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../public/', import.meta.url));
const output = fileURLToPath(new URL('../_site/', import.meta.url));
const files = new Set([
    'LICENSE.txt', 'fonts/OFL.txt',
    '_headers', 'index.html', 'manifest.json', 'sw.js', 'icon.svg', 'icon-192.png', 'icon-512.png',
    'fonts/saira-latin.woff2', 'fonts/saira-stencil-one.woff2',
    'art/paper.webp', 'art/plate-dark.webp', 'art/button-red.webp',
    'data/heroes.json', 'data/abilities.json', 'data/items.json', 'data/ranks.json',
    'styles/base.css', 'js/app.js'
]);

// Follow the same literal imports and loadStyles calls as the service worker.
for (const file of files) {
    if (!file.endsWith('.js') || file === 'sw.js') continue;
    const code = await readFile(join(source, file), 'utf8');
    for (const [, specifier] of code.matchAll(/(?:from|import)\s*\(?\s*'(\.{1,2}\/[^']+\.js)'/g)) {
        const module = posix.join(posix.dirname(file), specifier);
        if (!/^js\/[a-z0-9-]+\/[a-z0-9-]+\.js$/i.test(module)) throw new Error('Unexpected app import: ' + module);
        files.add(module);
    }
    for (const [, name] of code.matchAll(/loadStyles\('([a-z-]+)'\)/g)) files.add('styles/views/' + name + '.css');
}

await rm(output, { recursive: true, force: true });
for (const file of files) {
    const from = file === 'LICENSE.txt' ? join(source, '..', 'LICENSE') : join(source, file);
    const to = join(output, file);
    if (!(await lstat(from)).isFile()) throw new Error('Expected a regular file: ' + file);
    await mkdir(dirname(to), { recursive: true });
    await copyFile(from, to);
}
// Optional public Worker address only. No provider configuration enters this build.
const origin = process.env.COACH_ORIGIN;
if (origin) {
    if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(origin)) throw new Error('Expected a single HTTPS Workers origin');
    const index = join(output, 'index.html');
    const page = (await readFile(index, 'utf8'))
        .replace('name="coach-origin" content=""', `name="coach-origin" content="${origin}"`)
        .replace("connect-src 'self'", `connect-src 'self' ${origin}`);
    await writeFile(index, page);
}
// The site can carry reviews written ahead of time, for trying the coach while it is off. See js/ai/site.js.
if (process.env.READY_REVIEWS) {
    const index = join(output, 'index.html');
    await copyFile(process.env.READY_REVIEWS, join(output, 'data/reviews.json'));
    await writeFile(index, (await readFile(index, 'utf8')).replace('name="ready-reviews" content=""', 'name="ready-reviews" content="1"'));
}
// Vercel also runs api/steam-user.mjs, so custom Steam links work there. Plain static hosts say they cannot.
if (process.env.VERCEL) {
    const index = join(output, 'index.html');
    const page = await readFile(index, 'utf8');
    if (!page.includes('<html lang="en" data-static>')) throw new Error('No data-static mark to remove');
    await writeFile(index, page.replace(' data-static', ''));
}
console.log('Prepared ' + files.size + ' static files in _site/');

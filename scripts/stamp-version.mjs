#!/usr/bin/env node
/**
 * Writes a version made from the app's own files into public/sw.js. When any of them changes, browsers
 * see a new service worker and save the whole app again, so offline screens never mix two versions.
 * Runs at the end of every build.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const WORKER = `${PUBLIC}sw.js`;
const LINE = /const VERSION = '[^']*';/;

const inFolder = async (folder) => (await readdir(`${PUBLIC}${folder}`, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`);

const files = [`${PUBLIC}index.html`, ...await inFolder('js'), ...await inFolder('styles')].sort();
const worker = await readFile(WORKER, 'utf8');
if (!LINE.test(worker)) throw new Error('public/sw.js has no VERSION line');

const hash = createHash('sha256').update(worker.replace(LINE, ''));
for (const file of files) hash.update(file.slice(PUBLIC.length)).update(await readFile(file));
const version = hash.digest('hex').slice(0, 12);

await writeFile(WORKER, worker.replace(LINE, `const VERSION = '${version}';`));
console.log(`sw.js: version ${version} from ${files.length} files`);

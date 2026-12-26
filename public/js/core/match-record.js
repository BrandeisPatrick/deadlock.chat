/**
 * Keep one complete metadata response alongside the small record in IndexedDB.
 * Only the open match needs the unpacked JSON. Draft and coach use the summary.
 */
export async function packMetadata(text) {
    if (typeof CompressionStream !== 'function' || typeof DecompressionStream !== 'function') return text;
    try {
        const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
        return await new Response(stream).arrayBuffer();
    } catch {
        return text;
    }
}

/** A legacy record, or an unreadable archive, must not hide the saved scoreboard. */
export async function readMetadata(archive) {
    if (!archive) return null;
    try {
        const text = typeof archive === 'string' ? archive : await new Response(
            new Blob([archive]).stream().pipeThrough(new DecompressionStream('gzip'))
        ).text();
        const { match_info: info } = JSON.parse(text);
        return { text, matchPaths: info.match_paths ?? null };
    } catch {
        return null;
    }
}

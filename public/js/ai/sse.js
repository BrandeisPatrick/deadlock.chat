/**
 * Reads a server-sent event stream as { event, data } objects.
 *
 * Chunks can end anywhere: inside a line, between CR and LF, or inside a character.
 * Comment lines (some providers send them to keep the connection open) are skipped.
 */
export async function* sseEvents(stream) {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let event = '';
    let data = [];

    const take = (line) => {
        if (line === '') {
            const complete = data.length ? { event, data: data.join('\n') } : null;
            event = '';
            data = [];
            return complete;
        }
        const colon = line.indexOf(':');
        const field = colon < 0 ? line : line.slice(0, colon);
        const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (field === 'data') data.push(value);
        if (field === 'event') event = value;
        return null;
    };

    try {
        for (let done = false; !done;) {
            const chunk = await reader.read();
            done = chunk.done;
            buffer += done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
            // A CR at the very end may be the first half of a CRLF, so it waits for the next chunk.
            const usable = !done && buffer.endsWith('\r') ? buffer.length - 1 : buffer.length;
            const lines = buffer.slice(0, usable).split(/\r\n|\n|\r/);
            buffer = lines.pop() + buffer.slice(usable);
            for (const line of lines) {
                const complete = take(line);
                if (complete) yield complete;
            }
        }
        // Not every server ends the last event with a blank line.
        if (buffer) take(buffer);
        const last = take('');
        if (last) yield last;
    } finally {
        reader.cancel().catch(() => {});
    }
}

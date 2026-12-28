/**
 * Small Markdown renderer for model output.
 *
 * The output can be steered by hostile Steam names, so everything goes through html``
 * and only harmless marks are understood: headings, paragraphs, lists, bold, italic and
 * inline code. Links, images and raw HTML are shown as the text they are.
 */
import { html } from '../lib/format.js';

// The length limits keep matching fast on text full of unclosed marks.
const MARKS = /`([^`]{1,300})`|\*\*(\S(?:.{0,400}?\S)?)\*\*|\*([^\s*](?:[^*]{0,400}?[^\s*])?)\*|\b_([^\s_](?:[^_]{0,400}?[^\s_])?)_\b/g;

function inline(text) {
    const parts = [];
    let from = 0;
    for (const match of text.matchAll(MARKS)) {
        const [whole, code, bold, italic, emphasis] = match;
        parts.push(text.slice(from, match.index));
        if (code) parts.push(html`<code>${code}</code>`);
        else if (bold) parts.push(html`<strong>${inline(bold)}</strong>`);
        else parts.push(html`<em>${inline(italic ?? emphasis)}</em>`);
        from = match.index + whole.length;
    }
    parts.push(text.slice(from));
    return parts;
}

/** While text is still arriving, hides marks that have only half arrived and closes open bold text. */
function closeOpenMarks(text) {
    const end = text.lastIndexOf('\n') + 1;
    let line = text.slice(end).replace(/^\s*(#{1,6}|[-*•]|\d{1,2}[.)]?)$/, '').replace(/(^|[^*])\*$/, '$1');
    if ((line.match(/\*\*/g)?.length ?? 0) % 2) line = /\*\*\s*$/.test(line) ? line.replace(/\*\*\s*$/, '') : `${line.trimEnd()}**`;
    return text.slice(0, end) + line;
}

/** Headings start at h3, because the text sits under the section's h2. */
export function markdown(text, { partial = false } = {}) {
    const blocks = [];
    let open = null; // the paragraph or list that the next line can continue
    const source = String(text ?? '');

    for (const raw of (partial ? closeOpenMarks(source) : source).split(/\r?\n/)) {
        const line = raw.trim();
        const heading = line.match(/^(#{1,6})\s+(.*?)\s*#*$/);
        const bullet = line.match(/^[-*•+]\s+(.*)$/);
        const number = line.match(/^(\d{1,3})[.)]\s+(.*)$/);
        if (!line) {
            if (open?.type === 'p') open = null;
        } else if (/^([-*_]\s*){3,}$/.test(line) || line.startsWith('```')) {
            open = null;
        } else if (heading) {
            blocks.push({ type: heading[1].length > 2 ? 'h4' : 'h3', text: heading[2] });
            open = null;
        } else if (bullet || number) {
            const type = bullet ? 'ul' : 'ol';
            if (open?.type !== type) blocks.push(open = { type, start: number ? Number(number[1]) : 1, items: [] });
            open.items.push(bullet ? bullet[1] : number[2]);
        } else if (open && open.type !== 'p' && /^\s/.test(raw)) {
            open.items[open.items.length - 1] += ` ${line}`;
        } else if (open?.type === 'p') {
            open.text += ` ${line}`;
        } else {
            blocks.push(open = { type: 'p', text: line.replace(/^>\s?/, '') });
        }
    }

    return blocks.map((block) => {
        if (block.type === 'h3') return html`<h3>${inline(block.text)}</h3>`;
        if (block.type === 'h4') return html`<h4>${inline(block.text)}</h4>`;
        if (block.type === 'p') return html`<p>${inline(block.text)}</p>`;
        const items = block.items.map((item) => html`<li>${inline(item)}</li>`);
        return block.type === 'ul' ? html`<ul>${items}</ul>` : html`<ol start="${block.start}">${items}</ol>`;
    });
}

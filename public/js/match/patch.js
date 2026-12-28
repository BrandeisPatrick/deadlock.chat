/**
 * Redraws part of the page without replacing what did not change. A match is
 * drawn five times while its parts arrive; replacing the markup each time would
 * drop keyboard focus, sideways scroll positions and loaded images.
 */
import { html, render } from '../core/ui.js';

const drawn = new WeakMap();

/** Makes element's children match the fragment. Give reorderable siblings a data-key. */
export function patch(element, fragment) {
    const markup = String(html`${fragment}`);
    if (drawn.get(element) === markup) return;
    drawn.set(element, markup);
    syncChildren(element, render(document.createElement(element.localName), fragment));
}

const keyOf = (node) => node.dataset?.key;

function alike(a, b) {
    return a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);
}

function laterMatch(node, wanted) {
    if (!keyOf(wanted)) return null;
    let next = node;
    while (next && !alike(next, wanted)) next = next.nextSibling;
    return next;
}

function syncChildren(parent, target) {
    let current = parent.firstChild;
    for (const wanted of [...target.childNodes]) {
        const match = current && alike(current, wanted) ? current : laterMatch(current, wanted);
        if (!match) {
            parent.insertBefore(wanted, current);
            continue;
        }
        if (match === current) current = current.nextSibling;
        else parent.insertBefore(match, current);
        syncNode(match, wanted);
    }
    while (current) {
        const next = current.nextSibling;
        current.remove();
        current = next;
    }
}

function syncNode(node, target) {
    if (node.nodeType !== Node.ELEMENT_NODE) {
        if (node.nodeValue !== target.nodeValue) node.nodeValue = target.nodeValue;
        return;
    }
    for (const { name } of [...node.attributes]) {
        // Disclosure state belongs to the reader, including while late match data arrives.
        if (node.localName === 'details' && name === 'open') continue;
        if (!target.hasAttribute(name)) node.removeAttribute(name);
    }
    for (const { name, value } of target.attributes) if (node.getAttribute(name) !== value) node.setAttribute(name, value);
    syncChildren(node, target);
}

/** Rendering helpers for screens that redraw parts of themselves while data arrives. */
import { render } from '../core/ui.js';

/** Redraws an element and returns keyboard focus to the control that had it, matched by data-key or segment. */
export function redraw(element, fragment) {
    const { key, seg, value } = element.contains(document.activeElement) ? document.activeElement.dataset : {};
    render(element, fragment);
    const same = key ? `[data-key="${CSS.escape(key)}"]` : seg ? `[data-seg="${CSS.escape(seg)}"][data-value="${CSS.escape(value)}"]` : '';
    if (same) element.querySelector(same)?.focus({ preventScroll: true });
    return element;
}

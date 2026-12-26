import { html, render } from '../core/ui.js';
export const title = 'heroes';
export function mount(root) { render(root, html`<div class="page-head"><h1>heroes</h1></div>`); }

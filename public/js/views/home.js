import { html, render } from '../core/ui.js';
export const title = 'home';
export function mount(root) { render(root, html`<div class="page-head"><h1>home</h1></div>`); }

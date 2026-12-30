#!/usr/bin/env node
/**
 * Draws public/share.png, the picture that chats and social sites show for a link to the site.
 * It is made of the site's own styles, so run it again when those change:
 *
 *   npm run preview:pages    (in another terminal)
 *   node scripts/share-picture.mjs
 */
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:4173/deadlock.chat/';
const OUT = fileURLToPath(new URL('../public/share.png', import.meta.url));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(`${BASE}#/coach`);
await page.locator('.says .coach').first().waitFor();
await page.evaluate(() => {
    const crow = document.querySelector('.says .coach').outerHTML;
    const letters = [['Aim', 'D'], ['Farming', 'B'], ['Objectives', 'A'], ['Survival', 'S']];
    document.body.innerHTML = `<style>
        html { scrollbar-width: none; }
        .share { position: relative; box-sizing: border-box; width: 1200px; height: 630px; padding: 26px; background: var(--bg) url(./art/paper.webp) center / 512px; }
        .share-plate { position: relative; box-sizing: border-box; height: 100%; padding: 50px 56px; border: 4px solid var(--ink); border-radius: 34px; background: var(--plate); color: #fbf3df; box-shadow: inset 0 0 0 8px var(--plate), inset 0 0 0 10px #6fa48a; }
        .share h1 { margin: 0; font: 400 104px/.98 var(--display); color: #fbf3df; }
        .share h1 b { font-weight: 400; color: #e2574a; }
        .share-line { margin: 26px 0 0; font: 700 40px/1.25 var(--font); }
        .share-free { position: absolute; left: 56px; bottom: 50px; margin: 0; padding: 14px 26px 12px; background: #e58c45; color: var(--ink); font: 400 32px/1.1 var(--display); text-transform: uppercase; clip-path: var(--torn); rotate: -1.5deg; }
        .share .coach { position: absolute; right: 60px; bottom: 50px; width: 236px; height: 236px; border-width: 5px; }
        .share-says { position: absolute; right: 56px; top: 50px; width: 424px; box-sizing: border-box; padding: 26px 30px; background: #fbf3df; color: var(--ink); clip-path: polygon(4px 8px, 38% 2px, 100% 0, calc(100% - 14px) 100%, 60% calc(100% - 4px), 12px 100%); }
        .share-says p { margin: 0 0 16px; font: 700 38px/1.1 var(--font); }
        .share-says ul { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 12px; margin: 0; padding: 0; list-style: none; }
        .share-says li { display: flex; align-items: center; gap: 12px; padding: 4px 10px; border-radius: 12px; font: 700 24px/1.2 var(--font); }
        .share-says li:first-child { background: #e58c45; }
        .share-says i { font: 400 46px/1 var(--display); }
        .share-says li:last-child i { color: var(--accent); }
    </style><div class="share"><div class="share-plate">
        <h1>DEADLOCK <b>STATS</b></h1>
        <p class="share-line">Look up any player.<br>Find who beats a hero.<br>Ask the coach.</p>
        <p class="share-free">Free, no account</p>
        <div class="share-says"><p>Weak spot: aim.</p><ul>${letters.map(([name, tier]) => `<li><i>${tier}</i>${name}</li>`).join('')}</ul></div>
        ${crow}
    </div></div>`;
    document.querySelector('.share h1').style.width = '560px';
});
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(300);
await page.screenshot({ path: OUT, clip: { x: 0, y: 0, width: 1200, height: 630 } });
await browser.close();
console.log('Drew public/share.png');

const { chromium, firefox, webkit } = require('playwright');
const { mkdirSync } = require('node:fs');
const path = require('node:path');

const engines = { chromium, firefox, webkit };
const name = process.env.PW_BROWSER || 'chromium';
if (!Object.hasOwn(engines, name)) throw new Error('PW_BROWSER must be chromium, firefox or webkit');

// Keep the original Chromium paths and let the other engines run alongside it.
const out = path.join(__dirname, 'out', name === 'chromium' ? '' : name);
mkdirSync(out, { recursive: true });

function viewport(width, height, phone = width < 800) {
    // Firefox supports touch and narrow viewports but not mobile device emulation.
    return { viewport: { width, height }, hasTouch: phone, ...(name === 'firefox' ? {} : { isMobile: phone }) };
}

/** Opens closed sections of a match page, which stay open after a reload. */
async function unfold(page, ...names) {
    for (const part of names) {
        const section = page.locator(`[data-fold="${part}"]`);
        await section.waitFor();
        if (!await section.evaluate((e) => e.open)) await section.locator('> summary').click();
    }
}

module.exports = { browser: engines[name], viewport, out, unfold };

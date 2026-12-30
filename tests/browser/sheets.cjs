// Back, Forward, the button, Escape and links with open sheets. Uses the live public API.
const assert = require('node:assert');
const { webkit, chromium, devices } = require('playwright');
const base = process.env.BASE ?? 'http://localhost:4173/deadlock.chat/';

async function run(name) {
    const browser = await (name === 'phone' ? webkit : chromium).launch();
    const page = await (await browser.newContext(name === 'phone' ? devices['iPhone 15'] : { viewport: { width: 1280, height: 860 } })).newPage();
    page.setDefaultTimeout(20_000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const at = async (hash, open, words) => {
        await page.waitForTimeout(700);
        assert.deepEqual([await page.evaluate(() => location.hash || '#/'), await page.locator('dialog[open]').count()], [hash, open], words);
    };
    await page.goto(base + '#/');
    await page.locator('#nav [data-tab="stats"]').click();
    const row = page.locator('[data-open]').nth(2);
    await row.waitFor();
    const list = '#/heroes', sheet = `${list}?hero=${await row.getAttribute('data-open')}`;

    await row.click(); await at(sheet, 1, 'a hero opens');
    await page.goBack(); await at(list, 0, 'Back closes the sheet');
    await page.goForward(); await page.waitForTimeout(1000); await at(sheet, 1, 'Forward opens it');
    await page.locator('dialog [data-close]').click(); await at(list, 0, 'the button closes it');
    await row.click(); await at(sheet, 1);
    await page.keyboard.press('Escape'); await at(list, 0, 'Escape closes it');
    await row.click(); await at(sheet, 1);
    await page.locator('dialog a', { hasText: 'What to buy' }).click(); await at(sheet.replace('heroes', 'items'), 0, 'a link leaves the sheet');
    await page.goBack(); await page.waitForTimeout(1000); await at(sheet, 1, 'Back returns to it');
    await page.goBack(); await at(list, 0);
    await page.goBack(); await at('#/', 0, 'nothing is left over in the history');

    // A sheet whose choice changes the address.
    await page.goto(base + '#/items');
    await page.locator('.hero-choice').click();
    await page.locator('dialog [data-name=haze]').click();
    await at('#/items?hero=13', 0, 'the chosen hero is in the address');
    await page.goto(base + '#/coach');
    await page.getByRole('button', { name: 'Beat a hero' }).click(); await at('#/coach', 1);
    await page.goBack(); await at('#/coach', 0, 'Back closes the picker');

    // The button at the top shares the page that is open, on a computer by copying its address.
    if (name === 'wide') {
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
        const shared = async (hash) => {
            await page.goto(base + hash);
            await page.locator('main h1').first().waitFor();
            await page.getByRole('button', { name: 'Share this page' }).click();
            await page.getByText('Link copied').waitFor();
            return page.evaluate(() => navigator.clipboard.readText());
        };
        assert.equal(await shared('#/'), base);
        assert.equal(await shared('#/matchups/13'), `${base}#/matchups/13`);
    }
    assert.deepEqual(errors, []);
    await browser.close();
    console.log('ok   sheets and the history', name);
}

Promise.all(['phone', 'wide'].map(run)).catch((error) => { console.error(error); process.exit(1); });

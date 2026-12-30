// The coach page with a stand-in for the Worker: no request leaves for a model. BASE is a build with COACH_ORIGIN=https://coach.test.workers.dev
const assert = require('node:assert');
const { webkit, chromium, devices } = require('playwright');
const base = process.env.BASE ?? 'http://localhost:4173/deadlock.chat/';
const shots = process.env.SHOTS;
const sizes = { phone: devices['iPhone 15'], small: { viewport: { width: 320, height: 640 }, hasTouch: true }, wide: { viewport: { width: 1280, height: 860 } } };
const only = process.argv[2];

const player = (name, extra) => ({ name, accountId: null, unsure: false, heroId: null, side: 'enemy', tags: [], matches: 0, winRate: null, soulsPerMin: null, usualSouls: null, kda: null, counter: null, ...extra });
const ANSWER = {
    reply: 'The one to watch is **Night Owl**. They live in the jungle, so the map is yours early.\n\n- Push your lane hard, then walk into their camps.\n- Bring one friend. Two of you are enough.\n\nLeave <img src=x onerror=alert(1)> alone until you have a stun.',
    players: [
        player('Night Owl', { accountId: 101473911, heroId: 13, tags: ['Farms heavily', 'Hard to kill'], matches: 20, winRate: 0.55, soulsPerMin: 1612, usualSouls: 1320, kda: '6.1/3.2/9.4', counter: 'Meet them in their own jungle right after the lanes open up.' }),
        player('a very long name that never ends <b>x</b>', { accountId: 101473912, unsure: true, heroId: 25, tags: ['Dies often'], matches: 14, winRate: 0.43, soulsPerMin: 1102, usualSouls: 1290, kda: '4.0/9.8/7.7', counter: 'Start fights on them. They rarely walk away.' }),
        player('Ghost', { heroId: 1 }),
        player('Me', { side: 'you', accountId: 5, heroId: 7 })
    ]
};

async function run(name) {
    const browser = await (name === 'wide' ? chromium : webkit).launch();
    const page = await (await browser.newContext(sizes[name])).newPage();
    const errors = [], asked = [];
    let reply = { status: 200, body: { answer: ANSWER, left: 9 } }, hold = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', () => errors.push('dialog'));
    await page.route('https://coach.test.workers.dev/**', async (route) => {
        const request = route.request();
        const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' };
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        asked.push({ url: request.url(), body: JSON.parse(request.postData()) });
        await new Promise((done) => setTimeout(done, hold));
        return route.fulfill({ status: reply.status, headers, contentType: 'application/json', body: JSON.stringify(reply.body) });
    });
    const shot = (label) => shots && page.screenshot({ path: `${shots}/coach-${name}-${label}.png`, scale: 'css' });
    const wideEnough = async (label) => assert.equal(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth)), 0, `${label} is wider than the screen`);

    await page.goto(base + '#/coach');
    const box = page.getByRole('textbox', { name: 'Your question' });
    const send = page.getByRole('button', { name: 'Send' });
    await box.waitFor();
    assert.equal(await page.locator('#nav a[aria-current]').innerText(), 'Coach');
    assert.deepEqual(await page.locator('#nav a').allInnerTexts(), ['Players', 'Stats', 'Coach']);
    assert(await send.isDisabled());
    await page.waitForTimeout(600);
    await shot('start'); await wideEnough('start');

    // A picture larger than the limit, and one file that is not a picture.
    const picture = Buffer.from(await page.evaluate(() => {
        const c = document.createElement('canvas'); c.width = 2560; c.height = 1440;
        const g = c.getContext('2d'); g.fillStyle = '#17352b'; g.fillRect(0, 0, 2560, 1440); g.fillStyle = '#f6ecd3'; g.font = '60px sans-serif';
        ['Night Owl   Haze', 'Ghost   Infernus', 'Me   Kelvin'].forEach((t, i) => g.fillText(t, 200, 300 + i * 200));
        return c.toDataURL('image/png').split(',')[1];
    }), 'base64');
    const files = page.locator('[data-file]');
    await files.setInputFiles([{ name: 'a.png', mimeType: 'image/png', buffer: picture }, { name: 'b.png', mimeType: 'image/png', buffer: Buffer.from('no picture') }]);
    await page.locator('[data-shots] img').waitFor();
    await page.getByText('not a picture the coach can open').waitFor();
    assert.equal(await page.locator('[data-shots] img').count(), 1);
    assert.equal(await box.inputValue(), '');
    await page.getByRole('button', { name: 'How do I beat these players?' }).click();
    assert.equal(await box.inputValue(), 'How do I beat these players?');
    await shot('ask'); await wideEnough('ask');

    // A failure gives the question back.
    reply = { status: 429, body: { error: 'busy' } };
    await send.click();
    await page.getByText('needs a few seconds between questions').waitFor();
    assert.equal(await box.inputValue(), 'How do I beat these players?');
    assert.equal(await page.locator('[data-shots] img').count(), 1);

    reply = { status: 200, body: { answer: ANSWER, left: 2 } };
    hold = 900;
    await box.press('Enter');
    await page.getByText('Reading your screenshot').waitFor();
    assert(await send.isDisabled());
    await shot('wait');
    // Leaving the page and coming back does not lose the question.
    await page.locator('#nav [data-tab="stats"]').click();
    await page.getByRole('heading', { level: 1, name: 'Heroes' }).waitFor();
    assert.deepEqual(await page.locator('#subnav a').allTextContents(), ['Heroes', 'Items', 'Matchups', 'Draft']);
    await page.locator('#nav [data-tab="coach"]').click();
    await page.locator('.talk-player').first().waitFor();
    assert(await page.locator('#subnav').isHidden());
    assert.equal(await page.locator('.talk-player').count(), 4);
    assert.equal(await page.locator('.talk-bubble img').count(), 0);
    assert.equal(await page.locator('.talk-player b:visible').count() <= 1, true);
    assert.equal(await page.locator('.talk-player h3 a').first().getAttribute('href'), '#/player/101473911');
    await page.getByText('No public matches found under this name.').waitFor();
    await page.getByText('another player with the same name').waitFor();
    await page.getByText('2 questions left today.').waitFor();
    assert.equal(await box.inputValue(), '');
    await page.waitForTimeout(500);
    await shot('answer'); await wideEnough('answer');
    if (shots) await page.screenshot({ path: `${shots}/coach-${name}-full.png`, scale: 'css', fullPage: true });

    const first = asked.at(-1);
    assert.equal(first.url, 'https://coach.test.workers.dev/ask');
    const jpeg = Buffer.from(first.body.turns[0].images[0], 'base64');
    assert(jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg.length < 700_000);
    assert.deepEqual(Object.keys(first.body), ['turns']);

    // A second question carries the talk, but only a new picture is attached.
    hold = 0;
    await box.fill('And their support?');
    await send.click();
    await page.locator('.talk-you').nth(1).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('.talk-players').length === 2);
    const { turns } = asked.at(-1).body;
    assert.deepEqual(turns.map((t) => t.role), ['user', 'assistant', 'user']);
    assert.match(turns[1].text, /Night Owl \(enemy\): Farms heavily/);

    // An answer in another shape is not shown.
    reply = { status: 200, body: { answer: { reply: 'x', players: [{ name: 'x' }] } } };
    await box.fill('Third');
    await send.click();
    await page.getByText('not available right now').waitFor();
    assert.equal(await box.inputValue(), 'Third');
    await page.getByRole('button', { name: 'New talk' }).click();
    assert.equal(await page.locator('.talk-you').count(), 0);
    assert.deepEqual(errors, []);
    console.log(`ok   coach ${name}`);
    await browser.close();
}

(async () => { for (const name of Object.keys(sizes).filter((n) => !only || n === only)) await run(name); })().catch((error) => { console.error(`FAIL ${only ?? ''}`, error.message); process.exit(1); });

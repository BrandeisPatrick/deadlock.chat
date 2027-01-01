// The coach page with a stand-in for the Worker: no request leaves for a model. The quick questions use the live public API. BASE is a build with COACH_ORIGIN=https://coach.test.workers.dev
const assert = require('node:assert');
const { webkit, chromium, devices } = require('playwright');
const ITEMS = require('../../public/data/items.json').filter((item) => item.shopable);
const base = process.env.BASE ?? 'http://localhost:4173/deadlock.chat/';
const shots = process.env.SHOTS;
const sizes = { phone: devices['iPhone 15'], small: { viewport: { width: 320, height: 640 }, hasTouch: true }, wide: { viewport: { width: 1280, height: 860 } } };
const only = process.argv[2];

const player = (name, extra) => ({ name, accountId: null, unsure: false, heroId: null, side: 'enemy', tags: [], matches: 0, winRate: null, kda: null, soulsPerMin: null, usualSouls: null, fights: null, usualFights: null, deaths: null, usualDeaths: null, counter: null, ...extra });
const ANSWER = {
    reply: 'Watch Night Owl. Leave <img src=x onerror=alert(1)> alone until you have a stun.',
    steps: [{ sign: 'push', text: 'Push your lane first' }, { sign: 'group', text: 'Bring one friend into their jungle' }],
    heroes: [{ heroId: 13, rate: 0.553, kinds: ['carry', 'easy'] }, { heroId: 2, rate: 0.541 }],
    matchups: [{ heroId: 7, enemyId: 13, rate: 0.462, expected: 0.471 }, { heroId: 7, enemyId: 25, rate: 0.541, expected: 0.522 }],
    items: [{ id: ITEMS[0].id, edge: 0.027 }, { id: ITEMS[1].id, edge: null }],
    players: [
        player('Night Owl', { accountId: 101473911, heroId: 13, tags: ['Farms heavily', 'Hard to kill'], matches: 20, winRate: 0.55, traits: [['aim', 12, 0.48], ['damage', 40, 842], ['farm', 60, 1137], ['objectives', 80, 210], ['survival', 95, 3.2], ['denies', 24, 1.2]].map(([key, place, value]) => ({ key, place, value })), kda: '6.1/3.2/9.4', soulsPerMin: 1612, usualSouls: 1320, fights: 15.5, usualFights: 15.1, deaths: 3.2, usualDeaths: 6.8, counter: 'Meet them in their own jungle early.' }),
        player('a very long name that never ends <b>x</b>', { accountId: 101473912, unsure: true, heroId: 25, tags: ['Dies often'], matches: 14, winRate: 0.43, kda: '4.0/9.8/7.7', soulsPerMin: 1102, usualSouls: 1290, fights: 11.7, usualFights: 14, deaths: 9.8, usualDeaths: 7, counter: 'Start fights on them.' }),
        player('Ghost', { heroId: 1 }),
        player('Me', { side: 'you', accountId: 5, heroId: 7 })
    ]
};

const REVIEW = {
    verdict: 'A calm win.', won: true, durationS: 1800, kda: '5/4/3', notes: [], grades: [{ key: 'kda', label: 'KDA', tier: 'S', value: '6.0', usual: '3.1', share: 90 }],
    moments: [{ kind: 'good', at: 600, title: 'Three in a row <img src=x>', big: '3 kills', detail: 'Between 9:10 and 10:00.', heroes: [13], item: null, line: 'Do that again.' }],
    tip: { line: 'One more thing.', ability: null, goal: 'Buy earlier.' }
};

/** The review of Lady Geist in match 159225071, with the times of four of her deaths. */
const GEIST = { ...REVIEW, verdict: 'A rough one.', won: false, durationS: 2149, kda: '2/9/3', moments: [
    { kind: 'cost', at: 397, title: 'Caught alone', big: '4 deaths', detail: 'No living teammate was within 25 metres, but at least two enemies were: 6:37, 13:46, 24:27, 30:06.', heroes: [], item: null, line: 'Nobody from your team was near.' },
    { kind: 'good', at: 2149, title: 'Above your usual', big: '1,168', detail: 'Hero damage a minute.', heroes: [], item: null, line: 'Good damage.' }
] };

async function open(name) {
    const browser = await (name === 'wide' ? chromium : webkit).launch();
    const page = await (await browser.newContext(sizes[name])).newPage();
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', () => errors.push('dialog'));
    const shot = (label, fullPage = false) => shots && page.screenshot({ path: `${shots}/coach-${name}-${label}.png`, scale: 'css', fullPage });
    const wideEnough = async (label) => assert.equal(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth)), 0, `${label} is wider than the screen`);
    return { browser, page, errors, shot, wideEnough };
}

/** The common questions, answered with pictures from public data, also when no coach is set up. */
async function quick(name) {
    const { browser, page, errors, shot, wideEnough } = await open(name);
    const outside = [];
    page.on('request', (r) => { if (/workers\.dev|anthropic/.test(r.url())) outside.push(r.url()); });
    await page.route(base, async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replace(/(name="coach-origin" content=")[^"]*/, '$1') });
    });
    await page.goto(base + '#/coach');
    const poster = (label) => page.getByRole('button', { name: label });
    await poster('Beat a hero').waitFor();
    // Reviews need the coach.
    assert.deepEqual((await page.locator('.poster').allInnerTexts()).map((t) => t.toLowerCase()), ['pick a hero', 'beat a hero', 'what to buy', 'scout a player']);
    assert.equal(await page.locator('[data-box], [data-file]').count(), 0);
    assert.doesNotMatch(await page.locator('[data-talk]').innerText(), /Anthropic/);
    const answered = async (words) => { await page.getByText(words).waitFor(); await page.locator('.talk-wait').waitFor({ state: 'detached', timeout: 30000 }); };
    // Few words: what the coach says stays short, the rest is drawn.
    const short = async () => { for (const line of await page.locator('.says .says-line p').allInnerTexts()) assert(line.split(/\s+/).length <= 14, line); };

    await poster('Beat a hero').click();
    await page.locator('dialog [data-name=haze]').click();
    await answered('How do I beat Haze?');
    assert.equal(await page.locator('.feed').count(), 4);
    assert(await page.locator('.shop-card').count() > 0);
    const rates = (await page.locator('.feed .chip').allInnerTexts()).map((t) => parseFloat(t.replace(/[^\d.]/g, '')));
    assert.deepEqual(rates, rates.toSorted((a, b) => b - a));
    await short(); await shot('beat', true); await wideEnough('beat');

    await poster('What to buy').click();
    await page.locator('dialog [data-name=haze]').click();
    await answered('What do I buy on Haze?');
    assert.deepEqual(await page.locator('.pic-title').evaluateAll((all) => all.map((t) => t.textContent).slice(-3)), ['Early', 'Middle', 'Late']);
    await short(); await shot('buy', true); await wideEnough('buy');

    await poster('Scout a player').click();
    await page.locator('.choice').waitFor();
    assert.equal(await page.locator('.choice button').count(), 6, 'the saved players, and one button to find another');
    await page.getByRole('button', { name: 'Find a player' }).click();
    await page.locator('dialog [data-player]').first().waitFor();
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
    await page.locator('.choice button').first().click();
    await page.locator('.pic-player').waitFor({ timeout: 30000 });
    assert.equal(await page.locator('.pic-traits li').count(), 6);
    await page.getByRole('button', { name: /^Beat (?!a hero)/ }).click();
    await page.locator('.talk-you').nth(4).waitFor();
    await page.locator('.talk-wait').waitFor({ state: 'detached', timeout: 30000 });
    assert.equal(await page.locator('.feed').count(), 8);
    await short(); await wideEnough('scout');

    // A sheet that is closed again asks nothing.
    await poster('Beat a hero').click();
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.talk-you').count(), 5);

    // Which hero to play depends on what somebody likes, so the coach asks back. Only the answers can be pressed then.
    await poster('Pick a hero').click();
    await answered('Which hero should I play?');
    assert.deepEqual(await page.locator('.choice button').allInnerTexts(), ['Carry', 'Tank', 'Support', 'Easy']);
    assert.equal(await page.locator('.choice p').count(), 0, 'the question is not said twice');
    assert(await page.locator('[data-posters]').isHidden());
    await shot('choice', true); await wideEnough('choice');
    await page.locator('.choice').getByRole('button', { name: 'Support' }).click();
    await page.locator('.wanted').first().waitFor({ timeout: 30000 });
    assert.equal(await page.locator('.choice').count(), 0);
    const kinds = await page.locator('.wanted small').allInnerTexts();
    assert(kinds.length > 1 && kinds.every((kind) => /Support/.test(kind)), kinds.join());
    assert(await page.getByRole('button', { name: /^What to buy on / }).isVisible());
    await short(); await shot('kinds', true); await wideEnough('kinds');
    assert.deepEqual([errors, outside], [[], []]);
    console.log(`ok   quick questions ${name}`);
    await browser.close();
}

/** A match that is asked for in plain words: the coach needs no question for it. Its key moments open one by one, each on the whole map. */
async function match(name) {
    const { browser, page, errors, shot, wideEnough } = await open(name);
    const asked = [];
    let reply = { status: 200, body: { review: REVIEW } };
    await page.route('https://coach.test.workers.dev/**', async (route) => {
        const request = route.request(), headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' };
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        asked.push({ path: new URL(request.url()).pathname, body: JSON.parse(request.postData()) });
        return route.fulfill({ status: reply.status, headers, contentType: 'application/json', body: JSON.stringify(reply.body) });
    });
    await page.goto(base + '#/coach');
    const box = page.getByRole('textbox', { name: 'Your question' });
    await box.waitFor();
    const say = async (text) => { await box.fill(text); await box.press('Enter'); };
    const board = (n) => page.locator('.board').nth(n);
    const ready = async (n) => { await board(n).locator('.board-hero').first().waitFor({ timeout: 40000 }); };
    const sheet = page.locator('.moments'), next = sheet.locator('[data-step="1"]'), heading = sheet.locator('h2');
    const closed = () => sheet.waitFor({ state: 'detached' });
    const mapped = () => sheet.locator('.scene .replay-map').waitFor({ timeout: 40000 });
    const tapped = async (root) => assert.deepEqual(await root.locator(':is(button, a, input, select):visible').evaluateAll((all) => all.filter((e) => e.offsetWidth < 44 || e.offsetHeight < 44).map((e) => e.textContent.trim() || e.getAttribute('aria-label'))), [], 'small tap targets');

    // Every screen has all of the map, with nothing to bring closer.
    const whole = async () => {
        const [map, ground] = await sheet.evaluate((root) => ['.scene', '.replay-ground'].map((s) => { const r = root.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
        assert(ground[2] - ground[0] > 150 && map[0] <= ground[0] && map[1] <= ground[1] && map[2] >= ground[2] && map[3] >= ground[3], `the whole map is in sight: ${map} ${ground}`);
    };

    // Whose is asked once and then known.
    await say('Analyze my last match');
    await page.getByRole('group', { name: 'Which one is you?' }).waitFor();
    assert.equal(asked.length, 0);
    await page.locator('.choice button').first().click();
    await page.locator('.talk-review').waitFor({ timeout: 40000 });
    assert.deepEqual(asked.map((a) => a.path), ['/review']);
    const me = await page.evaluate(() => JSON.parse(localStorage.deadlock_me));
    assert.equal(me, await page.evaluate(() => JSON.parse(localStorage.deadlock_players_v2)[0].accountId));

    // One screen for a moment: the map, what happened and the buttons, with nothing to play back.
    assert.equal(await page.locator('[data-replay-play], .board').count(), 0);
    await page.getByRole('button', { name: 'See the key moment' }).click();
    await mapped();
    assert.match(await heading.innerText(), /Well played\s*10:00/i);
    assert.equal(await sheet.locator('[data-replay-play], input').count(), 0);
    assert.equal(await sheet.locator('.replay-hero').count(), 12);
    assert.match(await sheet.locator('.replay-hero.is-followed').innerText(), /You/);
    await whole();
    const fits = await sheet.evaluate((root) => {
        const box = (selector) => root.querySelector(selector).getBoundingClientRect(), [map, words, nav] = ['.scene', '.cards-stack', '.cards-nav'].map(box);
        return { map: map.height, top: map.top, over: innerWidth < 860 ? words.top - map.bottom : words.left - map.right, under: nav.top - words.bottom, below: innerHeight - nav.bottom, hidden: root.querySelector('.cards-stack').scrollHeight - root.querySelector('.cards-stack').clientHeight };
    });
    assert(fits.map >= 200 && fits.top >= 0 && fits.over >= 0 && fits.under >= 0 && fits.below >= 0 && fits.hidden <= 0, `map, words and buttons share the screen ${JSON.stringify(fits)}`);
    await tapped(sheet); await shot('moment'); await wideEnough('moment');
    await next.click();
    assert.match(await sheet.innerText(), /Try next[^]*Buy earlier\.[^]*One more thing\./i);
    await whole();
    assert.equal(await sheet.locator('.replay-hero:visible').count(), 0);
    assert.match(await sheet.locator('.scene').innerText(), /Where you died|You did not die/);
    await page.keyboard.press('ArrowLeft');
    assert.match(await heading.innerText(), /10:00/);
    await page.keyboard.press('ArrowRight');
    await next.click();
    await closed();
    // Back on a phone closes the moments and keeps the talk.
    await page.getByRole('button', { name: 'See the key moment' }).click();
    await page.goBack();
    await closed();
    assert.match(page.url(), /#\/coach$/);

    // To see a match costs no review.
    await say('show me my last match');
    await ready(0);
    assert.equal(asked.length, 1);
    assert.equal(await board(0).locator('.board-hero').count(), 12);
    assert.equal(await board(0).locator('.board-hero[aria-pressed=true]').count(), 1);
    assert.match(await board(0).getByRole('link', { name: 'Match details' }).getAttribute('href'), new RegExp(`^#/match/\\d+\\?focus=${me}$`));
    assert.equal(await page.getByRole('button', { name: 'Not you?' }).count(), 1);

    // Any match by its number, and the coach goes through it as the hero that is tapped.
    await say('show me match 159225071');
    await ready(1);
    const geist = board(1).getByRole('button', { name: /Lady Geist/ }).first();
    if (await geist.getAttribute('aria-pressed') !== 'true') await geist.click();
    assert.match(await geist.innerText(), /2\/9\/3/);
    await tapped(board(1)); await shot('board-look', true); await wideEnough('board of a match');
    reply = { status: 200, body: { review: GEIST } };
    await board(1).getByRole('button', { name: 'Go through it as Lady Geist' }).click();
    await page.locator('.talk-review').nth(1).waitFor({ timeout: 40000 });
    assert.deepEqual(asked.at(-1), { path: '/review', body: { matchId: 159225071, slot: 6 } });

    // Every death the card names is there to look at, where it was recorded.
    const deaths = await page.evaluate(async () => (await (await fetch('https://api.deadlock-api.com/v1/matches/159225071/metadata')).json()).match_info.players.find((p) => p.player_slot === 6).death_details);
    await page.getByRole('button', { name: 'See the 2 key moments' }).click();
    await mapped();
    assert.deepEqual(await sheet.locator('[data-time]').allInnerTexts(), ['6:37', '13:46', '24:27', '30:06']);
    await page.waitForTimeout(600);
    await tapped(sheet); await shot('deaths');
    for (const at of [397, 826, 1467, 1806]) {
        await sheet.locator(`[data-time="${at}"]`).click();
        // Every portrait can be seen.
        const closest = await sheet.locator('.replay-hero:visible').evaluateAll((all) => {
            const spots = all.map((e) => [e.offsetLeft, e.offsetTop]);
            return Math.min(...spots.flatMap(([x, y], i) => spots.slice(i + 1).map(([a, b]) => Math.hypot(a - x, b - y))));
        });
        assert(closest >= 19, `portraits cover each other at ${at}: ${closest}`);
        const [you, killer] = await sheet.locator('.replay-hero:is(.is-followed, .is-named) b').evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.top, r.right, r.bottom]));
        assert(you[2] <= killer[0] + 2 || killer[2] <= you[0] + 2 || you[3] <= killer[1] + 2 || killer[3] <= you[1] + 2, `one name covers the other at ${at}`);
        const { death_pos: spot } = deaths.find((d) => d.game_time_s === at);
        const miss = await sheet.locator('.replay-hero.is-followed').evaluate((e, [x, y]) => { const units = (v) => parseFloat(v) / 100 * 22600 - 11300; return Math.hypot(units(e.style.left) - x, units(e.style.top) + y) / 39.37; }, [spot.x, spot.y]);
        assert(miss < 0.5, `the death at ${at} is ${miss} metres off`);
        assert(await sheet.locator('.replay-hero.is-followed.is-down').isVisible());
        assert.equal(await sheet.locator('.replay-hero.is-named').count(), 1, 'the killer has a name');
    }
    assert.match(await heading.innerText(), /30:06/);
    await next.click();
    assert.match(await sheet.innerText(), /Whole match[^]*1,168/i);
    await whole();
    assert.equal(await sheet.locator('[data-deaths] i:visible').count(), deaths.length);
    await page.keyboard.press('Escape');
    await closed();

    // Without a review left there is still the match.
    reply = { status: 429, body: { error: 'daily' } };
    await say('go through https://example.com/#/match/159225071?focus=101473911');
    await page.getByText('That was your last review for today').waitFor({ timeout: 40000 });
    await ready(2);
    assert.match(await board(2).locator('.board-hero[aria-pressed=true]').innerText(), /Warden/);

    // After a reload everything is there again.
    await page.reload();
    await ready(2);
    assert.equal(await page.locator('.board').count(), 3);
    await page.getByRole('button', { name: 'See the 2 key moments' }).click();
    await mapped();
    await page.keyboard.press('Escape');
    await closed();

    // A match that does not exist gives the question back.
    const said = await page.locator('.talk-you').count();
    await page.route('**/matches/99999999999/metadata*', (route) => route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' }));
    await say('analyze match 99999999999');
    await page.getByText('Match 99999999999 did not load').waitFor({ timeout: 40000 });
    assert.equal(await box.inputValue(), 'analyze match 99999999999');
    assert.equal(await page.locator('.talk-you').count(), said);

    // The coach remembered the wrong player.
    await say('open my last match');
    await page.getByRole('button', { name: 'Not you?' }).click({ timeout: 40000 });
    await page.getByRole('group', { name: 'Which one is you?' }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.deadlock_me), undefined);
    assert(asked.every((a) => a.path === '/review'), 'no question went to the coach');
    await page.getByRole('button', { name: 'New talk' }).click();
    assert.equal(await page.locator('.board').count(), 0);
    assert.deepEqual(errors, []);
    console.log(`ok   match in the talk ${name}`);
    await browser.close();
}

async function run(name) {
    const { browser, page, errors, shot, wideEnough } = await open(name);
    const asked = [];
    let reply = { status: 200, body: { answer: ANSWER, left: 9 } }, hold = 0;
    await page.route('https://coach.test.workers.dev/**', async (route) => {
        const request = route.request();
        const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' };
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        asked.push({ url: request.url(), body: JSON.parse(request.postData()) });
        await new Promise((done) => setTimeout(done, hold));
        return route.fulfill({ status: reply.status, headers, contentType: 'application/json', body: JSON.stringify(reply.body) });
    });
    await page.goto(base + '#/coach');
    await page.locator('.poster').first().waitFor();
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
    await box.fill('How do I beat them?');
    await shot('ask'); await wideEnough('ask');

    // A failure gives the question back.
    reply = { status: 429, body: { error: 'busy' } };
    await send.click();
    await page.getByText('needs a few seconds between questions').waitFor();
    assert.equal(await box.inputValue(), 'How do I beat them?');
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
    await page.locator('.pic-player').first().waitFor();
    assert(await page.locator('#subnav').isHidden());
    // Everything is drawn once, and a name or a reply cannot bring its own HTML.
    for (const [part, count] of [['.pic-player', 4], ['.pic-steps li', 2], ['.feed', 2], ['.wanted', 2], ['.shop-card', 2], ['.says-line p img', 0], ['.pic-who b', 0]]) assert.equal(await page.locator(part).count(), count, part);
    assert.equal(await page.locator('.pic-player h3 a').first().getAttribute('href'), '#/player/101473911');
    // The first two are open, the rest waits behind a button.
    assert(await page.getByText('Not found in the public data.').isHidden());
    await page.getByText('2 more players').click();
    await page.getByText('Not found in the public data.').waitFor();
    await page.getByText('Maybe somebody else with this name.').waitFor();
    await page.getByText('2 questions left today.').waitFor();
    assert.deepEqual(await page.locator('.wanted small').allInnerTexts(), ['Carry · Easy']);
    await page.getByRole('button', { name: 'What to buy on Haze' }).waitFor();
    // Letters where they are known, with the weakest marked, and bars where they are not.
    assert.deepEqual(await page.locator('.pic-traits .tier').evaluateAll((all) => all.map((e) => e.lastChild.textContent)), ['D', 'C', 'B', 'A', 'S', 'D']);
    assert.match(await page.locator('.pic-traits .is-weak').innerText(), /Aim\s+48%/);
    assert.equal(await page.locator('.pic-meters').count(), 1);
    assert(await page.locator('.pic-traits b').evaluateAll((all) => all.every((e) => e.getClientRects().length === 1 && e.scrollWidth <= e.clientWidth + 1)), 'every trait fits on its line');
    assert.equal(await box.inputValue(), '');
    await page.waitForTimeout(500);
    await shot('answer'); await wideEnough('answer');
    await shot('full', true);

    const first = asked.at(-1);
    assert.equal(first.url, 'https://coach.test.workers.dev/ask');
    const jpeg = Buffer.from(first.body.turns[0].images[0], 'base64');
    assert(jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg.length < 700_000);
    assert.deepEqual(Object.keys(first.body), ['turns']);

    // In a long talk a failure is said where the eyes are, and what was typed in the meantime stays.
    const inSight = (locator) => locator.evaluate((e) => { const { top, bottom } = e.getBoundingClientRect(), bar = document.querySelector('#nav').getBoundingClientRect().top; return top > 0 && bottom <= (bar > innerHeight / 2 ? bar : innerHeight) + 1; });
    reply = { status: 429, body: { error: 'busy' } };
    await box.fill('First');
    await box.press('Enter');
    await box.fill('Second');
    await page.getByText('needs a few seconds between questions').waitFor();
    await page.waitForTimeout(200);
    assert(await inSight(page.locator('[data-notice]')), 'the failure is in sight');
    assert.equal(await box.inputValue(), 'First\nSecond');
    await box.fill('');

    // A picture can be pasted and dropped anywhere on the page.
    await page.evaluate(async () => {
        const c = document.createElement('canvas'); c.width = c.height = 40; c.getContext('2d').fillRect(0, 0, 40, 40);
        const blob = await new Promise((done) => { c.toBlob(done, 'image/png'); });
        const data = new DataTransfer(); data.items.add(new File([blob], 'a.png', { type: 'image/png' }));
        document.activeElement.blur();
        document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
        document.querySelector('h1').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    });
    await page.locator('[data-shots] img').nth(1).waitFor();
    for (const left of [1, 0]) { await page.locator('[data-drop]').first().click(); assert.equal(await page.locator('[data-shots] img').count(), left); }

    // A phone can drop the page while the game is in front. The talk is still there, without its pictures.
    await page.reload();
    await page.locator('.pic-player').first().waitFor();
    assert.equal(await page.locator('.talk-you').count(), 1);
    assert.equal(await page.locator('.talk-you img').count(), 0);
    reply = { status: 200, body: { answer: ANSWER, left: 2 } };

    // A second question carries the talk, but only a new picture is attached.
    hold = 0;
    await box.fill('And their support?');
    await send.click();
    await page.locator('.talk-you').nth(1).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('.pic-more').length === 2);
    const { turns } = asked.at(-1).body;
    assert.deepEqual(turns.map((t) => t.role), ['user', 'assistant', 'user']);
    assert.match(turns[1].text, /Night Owl \(enemy\): Farms heavily/);
    assert.match(turns[1].text, /Push your lane first/);

    // A question of the coach is answered with a tap. The hero of an answer about one hero is shown large.
    const choice = { text: 'What do you need?', options: [{ text: 'What to buy', picture: 'buy' }, { text: 'Beat <b>Seven</b>', picture: 2 }] };
    reply = { status: 200, body: { answer: { ...ANSWER, reply: 'She sneaks in.', steps: [], matchups: [], items: [], players: [], heroes: [ANSWER.heroes[0]], choice }, left: 5 } };
    await box.fill('How do I play Haze?');
    await box.press('Enter');
    await page.locator('.spotlight').waitFor();
    assert.match(await page.locator('.spotlight').innerText(), /HAZE\s+CARRY\s+EASY[^]*wins 55\.3%/i);
    assert.equal(await page.locator('.choice p').innerText().then((t) => t.toLowerCase()), 'what do you need?');
    assert(await page.locator('[data-posters]').isHidden());
    await shot('spotlight', true); await wideEnough('spotlight');
    await box.fill('Half a thou');
    await page.locator('.choice').getByRole('button', { name: 'Beat <b>Seven</b>' }).click();
    await page.locator('.spotlight').nth(1).waitFor();
    assert.equal(asked.at(-1).body.turns.at(-1).text, 'Beat <b>Seven</b>');
    assert.match(asked.at(-1).body.turns.at(-2).text, /^Asked back: What do you need\? What to buy \/ Beat <b>Seven<\/b>$/m);
    assert.equal(await box.inputValue(), 'Half a thou', 'a tap leaves the box alone');
    assert.equal(await page.locator('.choice').count(), 1, 'only the newest question can be answered');

    // Which hero: one button opens the list of all heroes. Closing it asks nothing.
    reply.body = { answer: { ...ANSWER, reply: 'That depends on you.', steps: [], matchups: [], items: [], players: [], heroes: [], choice: { text: 'Which hero do you play?', options: [], pick: 'hero' } }, left: 5 };
    await box.fill('What do I buy?');
    await box.press('Enter');
    await page.getByRole('button', { name: 'Choose a hero' }).click();
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
    const before = asked.length;
    await shot('pick', true); await wideEnough('pick');
    await page.getByRole('button', { name: 'Choose a hero' }).click();
    await page.locator('dialog [data-name=infernus]').click();
    await page.waitForFunction((n) => document.querySelectorAll('.talk-you').length === n && !document.querySelector('.talk-wait'), 6);
    assert.equal(asked.length, before + 1);
    assert.deepEqual(asked.at(-1).body.turns.slice(-2).map((t) => t.text.split('\n').at(-1)), ['Asked back: Which hero do you play?', 'Infernus']);

    // A match to go through. The coach asks whose, then which, and all of it stays in the talk.
    reply.body.answer = { ...reply.body.answer, reply: 'Gladly.', choice: { text: 'Which match?', options: [], pick: 'match' } };
    await box.fill('I keep losing and do not know why');
    await box.press('Enter');
    await page.getByRole('group', { name: 'Whose match?' }).waitFor();
    await page.locator('.choice button').first().click();
    await page.locator('.pick-match').first().waitFor({ timeout: 30000 });
    assert.equal(await page.locator('.pick-match').count(), 6);
    await shot('matches', true); await wideEnough('matches');
    const said = await page.locator('.talk-you').count();
    await box.fill('Half a word');
    // A failure says why, and the list is still there.
    reply = { status: 429, body: { error: 'daily' } };
    await page.locator('.pick-match').first().click();
    await page.getByText('That was your last review for today').waitFor({ timeout: 40000 });
    assert.equal(await page.locator('.talk-you').count(), said);
    assert.equal(await box.inputValue(), 'Half a word');
    reply = { status: 200, body: { review: REVIEW } };
    hold = 600;
    await page.locator('.pick-match').first().click();
    await page.getByText('Going through the match').waitFor();
    await page.locator('.talk-review').waitFor({ timeout: 40000 });
    hold = 0;
    assert.equal(asked.at(-1).url, 'https://coach.test.workers.dev/review');
    assert.deepEqual(Object.keys(asked.at(-1).body), ['matchId', 'slot']);
    assert.match(await page.locator('.summary').innerText(), /You won[^]*A calm win\./i);
    await shot('review', true); await wideEnough('review');
    await page.getByRole('button', { name: 'See the key moment' }).click();
    assert.match(await page.locator('.card.is-on').innerText(), /Three in a row/);
    assert.equal(await page.locator('.moments img[src=x]').count(), 0);
    await wideEnough('moment');
    await page.keyboard.press('Escape');
    await page.locator('.moments').waitFor({ state: 'detached' });
    assert.match(page.url(), /#\/coach$/);
    // The same match is there at once the second time.
    await page.reload();
    await page.locator('.talk-review').waitFor();
    const reviews = asked.length;
    await page.locator('.pick-match', { hasText: 'Ready' }).first().click();
    await page.locator('.talk-review').nth(1).waitFor();
    assert.equal(asked.length, reviews);
    // A question after that knows the review.
    reply = { status: 200, body: { answer: ANSWER, left: 5 } };
    await box.fill('What went wrong?');
    await box.press('Enter');
    await page.locator('.pic-more').last().waitFor();
    await page.locator('.talk-wait').waitFor({ state: 'detached' });
    assert.match(asked.at(-1).body.turns.at(-2).text, /^A calm win\.\nReview of a match on [^]*10:00 Three in a row [^\n]*: 3 kills\./);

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

// The second argument picks one part: run, quick or match.
const parts = Object.entries({ run, quick, match }).filter(([part]) => !process.argv[3] || part === process.argv[3]).map(([, check]) => check);
(async () => { for (const name of Object.keys(sizes).filter((n) => !only || n === only)) await Promise.all(parts.map((check) => check(name))); })().catch((error) => { console.error(`FAIL ${only ?? ''}`, error.message); process.exit(1); });

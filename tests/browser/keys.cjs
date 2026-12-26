// Exercise the real Settings and match screens with local stand-ins for the four providers.
// This test never needs an API credential. Intercept every provider call before it leaves the browser.
const assert = require('node:assert/strict');
const { browser, viewport } = require('./engine.cjs');

const base = process.env.BASE || 'http://localhost:5173/';
const marker = 'local-only-test-marker';
const cases = {
  anthropic: ['api.anthropic.com', 'x-api-key', 'sk-ant-', 'claude-opus-5-6'],
  openai: ['api.openai.com', 'authorization', 'sk-proj-', 'gpt-5'],
  gemini: ['generativelanguage.googleapis.com', 'x-goog-api-key', 'AQ.', 'gemini-flash-latest'],
  openrouter: ['openrouter.ai', 'authorization', 'sk-or-', 'anthropic/claude-opus-5.6']
};
const hosts = new Set(Object.values(cases).map(([host]) => host));
const cors = {
  'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, x-api-key, x-goog-api-key, anthropic-version, anthropic-dangerous-direct-browser-access, anthropic-beta, content-type'
};

const event = (data) => 'data: ' + JSON.stringify(data) + '\n\n';
function reply(id, text) {
  if (id === 'anthropic') return event({ type: 'content_block_delta', delta: { type: 'text_delta', text } }) +
    event({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }) + event({ type: 'message_stop' });
  if (id === 'gemini') return event({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] });
  return event({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] }) + 'data: [DONE]\n\n';
}

async function check(b, id, [host, header, prefix, model]) {
  const context = await b.newContext({ ...viewport(390, 844), serviceWorkers: 'block' });
  const page = await context.newPage();
  const requests = [];
  const errors = [];
  const key = prefix + marker;
  const text = 'Simulated response from ' + id;
  page.setDefaultTimeout(30000);
  page.on('console', (msg) => { if (msg.text().includes(marker)) errors.push('Key logged'); });
  page.on('pageerror', () => errors.push('Page error'));
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const body = req.postData() || '';
    const headers = await req.allHeaders();
    const keyHeaders = Object.keys(headers).filter((k) => headers[k].includes(marker));
    if (req.url().includes(marker) || body.includes(marker) || keyHeaders.some((k) => k !== header)
        || ((keyHeaders.length || hosts.has(url.hostname)) && url.hostname !== host)) {
      errors.push('Unexpected key destination');
      return route.abort();
    }
    if (url.origin === new URL(base).origin && (!url.pathname.startsWith(new URL(base).pathname) || url.pathname.includes('/api/'))) {
      errors.push('Unexpected site request');
      return route.abort();
    }
    if (!hosts.has(url.hostname)) return route.continue();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (headers[header] !== (header === 'authorization' ? 'Bearer ' : '') + key) {
      errors.push('Unexpected credential header');
      return route.abort();
    }
    requests.push(req.method());
    if (url.pathname.endsWith('/models')) {
      const json = id === 'gemini' ? { models: [{ name: 'models/' + model, supportedGenerationMethods: ['generateContent'] }] } : { data: [{ id: model }] };
      return route.fulfill({ json, headers: cors });
    }
    if (url.pathname.endsWith('/key')) return route.fulfill({ headers: cors, json: { data: { limit_remaining: null } } });
    if (req.method() !== 'POST' || !/(messages|chat\/completions|:streamGenerateContent)$/.test(url.pathname) || !body.includes('159225071')) {
      errors.push('Unexpected review request');
      return route.abort();
    }
    return route.fulfill({ headers: cors, contentType: 'text/event-stream', body: reply(id, '## Verdict\n' + text) });
  });
  async function checkStorage() {
    const stored = await page.evaluate(async (needle) => {
      if (JSON.stringify([localStorage, sessionStorage]).includes(needle)) return true;
      const open = indexedDB.open('deadlock-chat');
      const db = await new Promise((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        return await new Promise((resolve, reject) => {
          const cursor = db.transaction('kv').objectStore('kv').openCursor();
          cursor.onsuccess = () => {
            const row = cursor.result;
            if (!row) return resolve(false);
            if (JSON.stringify([row.key, row.value]).includes(needle)) return resolve(true);
            row.continue();
          };
          cursor.onerror = () => reject(cursor.error);
        });
      } finally { db.close(); }
    }, marker);
    assert.equal(stored, false, 'Credential found in browser storage');
  }

  try {
    await page.goto(base + '#/match/159225071');
    await page.getByRole('link', { name: 'Add your API key' }).click();
    await page.locator('.settings-provider:has([value="' + id + '"])').click();
    const field = page.locator('#ai-key');
    assert.equal(await field.getAttribute('type'), 'password');
    assert.equal(await field.getAttribute('name'), null);
    assert.equal(await page.locator('[name=remember]').count(), 0);
    await field.fill((id === 'anthropic' ? 'sk-proj-' : 'sk-ant-') + marker);
    await page.click('[data-save]');
    await page.locator('#ai-key-error').getByText('Nothing was sent.', { exact: false }).waitFor();
    assert.equal(requests.length, 0);
    await field.fill(key);
    await page.click('[data-save]');
    await page.locator('[data-model]').waitFor();
    assert.equal(await page.locator('[data-model]').inputValue(), model);
    assert.equal(await field.inputValue(), '');
    await checkStorage();
    await page.getByRole('link', { name: 'Back to the match' }).click();
    await page.getByRole('button', { name: 'Review this match' }).click();
    await page.locator('.ai-review').getByText(text).waitFor();
    await page.locator('.ai-suggest button').first().waitFor();
    await checkStorage();
    await page.reload();
    await page.locator('.ai-review').getByText(text).waitFor();
    await page.locator('.ai [data-settings]').waitFor();
    assert.equal(await page.locator('[data-run]').count(), 0);
    assert.equal(requests.filter((r) => r === 'POST').length, 1);
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await page.locator('#ai-key').waitFor();
    assert.equal(await page.locator('[data-model]').count(), 0);
    await checkStorage();
    assert.deepEqual(errors, []);
    console.log('ok  ', id, 'wrong provider blocked, selected header only, no stored key, saved review survives reload');
  } finally { await context.close(); }
}

(async () => {
  const b = await browser.launch();
  try {
    for (const [id, settings] of Object.entries(cases)) await check(b, id, settings);
  } finally { await b.close(); }
})().catch((error) => { console.error('FAIL', error.message.replaceAll(marker, '[test value]')); process.exitCode = 1; });

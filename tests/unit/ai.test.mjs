import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { claudeOptions, modelLabel } from '../../public/js/ai/claude.js';
import { AiError, toAiError } from '../../public/js/ai/errors.js';
import { aiConfig, removeKey, saveAiConfig, setModel } from '../../public/js/ai/keys.js';
import { markdown } from '../../public/js/ai/markdown.js';
import { checkKey, cleanKey, defaultModel, listModels, ownerOfKey, streamChat } from '../../public/js/ai/providers.js';
import { sseEvents } from '../../public/js/ai/sse.js';

const KEY = 'sk-test-SECRET-0123456789';
const realFetch = globalThis.fetch;
const realError = console.error;
let logged = [];

beforeEach(() => {
    logged = [];
    console.error = (...args) => logged.push(args.join(' '));
    globalThis.fetch = async (url) => { throw new Error(`unexpected request to ${url}`); };
});
afterEach(() => { globalThis.fetch = realFetch; console.error = realError; });

/** A stream that hands out the bytes in pieces of the given size. */
function byteStream(text, size) {
    const bytes = new TextEncoder().encode(text);
    let at = 0;
    return new ReadableStream({
        pull(controller) {
            if (at >= bytes.length) return controller.close();
            controller.enqueue(bytes.slice(at, at += size));
        }
    });
}

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const collect = async (stream) => { const events = []; for await (const event of stream) events.push(event); return events; };

const CLAUDE_STREAM = [
    ['message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], model: 'claude-opus-5-6', stop_reason: null, stop_sequence: null, usage: { input_tokens: 6100, output_tokens: 1 } } }],
    ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }],
    ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'abc' } }],
    ['content_block_stop', { type: 'content_block_stop', index: 0 }],
    ['ping', { type: 'ping' }],
    ['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }],
    ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '## Verdict\nThe Größe ' } }],
    ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '😀 mattered.' } }],
    ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 900 } }],
    ['message_stop', { type: 'message_stop' }]
];
const claudeSse = (events, newline = '\n') => events.map(([name, data]) => `event: ${name}${newline}data: ${JSON.stringify(data)}${newline}${newline}`).join('');
const chatSse = (chunks) => `: OPENROUTER PROCESSING\n\n${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('')}data: [DONE]\n\n`;
const chatDelta = (content, finish = null) => ({ choices: [{ index: 0, delta: { content }, finish_reason: finish }] });

const ask = (provider, options = {}) => streamChat({ provider, key: KEY, model: 'claude-opus-5-6', system: 'S', messages: [{ role: 'user', content: 'U' }], ...options });

test('event streams survive any chunk boundary, CRLF, comments and a missing last blank line', async () => {
    const text = ': hello\r\nevent: a\r\ndata: {"x":"ä😀"}\r\n\r\ndata: one\r\ndata:two\r\n\r\n: ping\r\n\r\nid: 4\r\nevent\r\ndata: last';
    const expected = [{ event: 'a', data: '{"x":"ä😀"}' }, { event: '', data: 'one\ntwo' }, { event: '', data: 'last' }];
    for (const newline of ['\r\n', '\n', '\r']) {
        for (const size of [1, 2, 3, 5, 7, 1000]) {
            assert.deepEqual(await collect(sseEvents(byteStream(text.replaceAll('\r\n', newline), size))), expected, `${JSON.stringify(newline)} in pieces of ${size}`);
        }
    }
    assert.deepEqual(await collect(sseEvents(byteStream('', 1))), []);
});

test('Claude: request shape, streamed text, usage and the model that answered', async () => {
    let sent;
    for (const [size, newline] of [[1, '\n'], [3, '\r\n'], [4096, '\n']]) {
        globalThis.fetch = async (url, options) => { sent = { url, ...options }; return new Response(byteStream(claudeSse(CLAUDE_STREAM, newline), size)); };
        const seen = [];
        const result = await ask('anthropic', { onText: (text) => seen.push(text) });
        assert.deepEqual(result, { text: '## Verdict\nThe Größe 😀 mattered.', stopReason: 'end', usage: { input: 6100, output: 900 }, model: 'claude-opus-5-6' });
        assert.deepEqual(seen, ['## Verdict\nThe Größe ', '## Verdict\nThe Größe 😀 mattered.']);
    }
    assert.equal(sent.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(sent.headers['x-api-key'], KEY);
    assert.equal(sent.headers['anthropic-dangerous-direct-browser-access'], 'true');
    assert.equal(sent.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
    const body = JSON.parse(sent.body);
    assert.deepEqual(body, { model: 'claude-opus-5-6', max_tokens: 16000, stream: true, system: 'S', messages: [{ role: 'user', content: 'U' }], output_config: { effort: 'medium' }, fallbacks: 'default' });
    assert.ok(!sent.url.includes(KEY) && !sent.body.includes(KEY));

    assert.deepEqual(claudeOptions('claude-haiku-5-5'), { output_config: { effort: 'medium' } });
    assert.deepEqual(claudeOptions('claude-haiku-4-5-20251001'), {});
    assert.deepEqual(claudeOptions('claude-sonnet-4-20250514'), {});
});

test('Claude: stop reasons, errors inside the stream, fallback model and a cut connection', async () => {
    const stream = (events) => { globalThis.fetch = async () => new Response(byteStream(claudeSse(events), 11)); };
    const stop = (reason) => [...CLAUDE_STREAM.slice(0, 8), ['message_delta', { type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 5 } }]];
    stream(stop('refusal'));
    assert.equal((await ask('anthropic')).stopReason, 'refused');
    stream(stop('max_tokens'));
    assert.equal((await ask('anthropic')).stopReason, 'cut');

    const switched = stop('end_turn');
    switched.splice(7, 0, ['content_block_start', { type: 'content_block_start', index: 2, content_block: { type: 'fallback', from: { model: 'claude-opus-5-6' }, to: { model: 'claude-opus-4-8' } } }]);
    stream(switched);
    assert.equal((await ask('anthropic')).model, 'claude-opus-4-8');

    stream([...CLAUDE_STREAM.slice(0, 7), ['error', { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }]]);
    let text = '';
    await assert.rejects(ask('anthropic', { onText: (t) => { text = t; } }), { name: 'AiError', kind: 'busy' });
    assert.equal(text, '## Verdict\nThe Größe ');

    stream(CLAUDE_STREAM.slice(0, 8));
    await assert.rejects(ask('anthropic'), { kind: 'interrupted' });
    stream([CLAUDE_STREAM[0], ...CLAUDE_STREAM.slice(8)]);
    await assert.rejects(ask('anthropic'), { kind: 'empty' });
});

test('Chat completions: text, usage after the last choice, refusals, cut-offs and errors inside the stream', async () => {
    let body;
    const stream = (chunks, size = 2) => { globalThis.fetch = async (url, options) => { body = JSON.parse(options.body); return new Response(byteStream(chatSse(chunks), size)); }; };
    for (const size of [1, 2, 9, 5000]) {
        stream([{ choices: [{ delta: { role: 'assistant', content: '' } }] }, chatDelta('Größe '), chatDelta('😀'), chatDelta('', 'stop'), { choices: [], usage: { prompt_tokens: 10, completion_tokens: 4 } }], size);
        assert.deepEqual(await ask('openai', { model: 'gpt-x' }), { text: 'Größe 😀', stopReason: 'end', usage: { input: 10, output: 4 }, model: 'gpt-x' });
    }
    assert.equal(body.max_completion_tokens, 16000);
    assert.deepEqual(body.messages.map((m) => m.role), ['system', 'user']);
    assert.ok(!('temperature' in body) && !('max_tokens' in body));

    stream([chatDelta('a'), chatDelta('', 'length')]);
    assert.equal((await ask('openai')).stopReason, 'cut');
    stream([chatDelta('a'), chatDelta('', 'content_filter')]);
    assert.equal((await ask('openrouter')).stopReason, 'refused');
    stream([{ choices: [{ delta: { refusal: 'I cannot' } }] }, chatDelta('', 'stop')]);
    assert.equal((await ask('openai')).stopReason, 'refused');
    stream([chatDelta('a'), { error: { code: 'server_error', message: `Provider disconnected ${KEY}` }, choices: [{ delta: { content: '' }, finish_reason: 'error' }] }]);
    await assert.rejects(ask('openrouter'), (error) => error.kind === 'busy' && !error.message.includes(KEY));
    globalThis.fetch = async () => new Response(byteStream('data: {"choices":[{"delta":{"content":"a"}}]}\n\ndata: {"cho', 4));
    await assert.rejects(ask('openai'), { kind: 'interrupted' });
});

test('Gemini: request shape, thoughts left out, usage, blocked prompts and errors inside the stream', async () => {
    let sent;
    const sse = (chunks) => chunks.map((c) => `data: ${JSON.stringify(c)}\r\n\r\n`).join('');
    const stream = (chunks, size = 3) => { globalThis.fetch = async (url, options) => { sent = { url, ...options }; return new Response(byteStream(sse(chunks), size)); }; };
    const part = (text, more = {}, finishReason) => ({ candidates: [{ content: { role: 'model', parts: [{ text, ...more }] }, ...(finishReason ? { finishReason } : {}) }] });
    const messages = [{ role: 'user', content: 'U' }, { role: 'assistant', content: 'A' }, { role: 'user', content: 'Q' }];
    const usageMetadata = { promptTokenCount: 10, candidatesTokenCount: 4, thoughtsTokenCount: 6, totalTokenCount: 20 };
    for (const size of [1, 7, 5000]) {
        stream([part('hm', { thought: true }), part('Größe '), { ...part('😀', {}, 'STOP'), usageMetadata }], size);
        assert.deepEqual(await ask('gemini', { model: 'gemini-x', messages }), { text: 'Größe 😀', stopReason: 'end', usage: { input: 10, output: 10 }, model: 'gemini-x' });
    }
    assert.equal(sent.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-x:streamGenerateContent?alt=sse');
    assert.equal(sent.headers['x-goog-api-key'], KEY);
    assert.ok(!sent.body.includes(KEY) && !sent.headers.Authorization);
    assert.deepEqual(JSON.parse(sent.body), {
        systemInstruction: { parts: [{ text: 'S' }] },
        contents: [{ role: 'user', parts: [{ text: 'U' }] }, { role: 'model', parts: [{ text: 'A' }] }, { role: 'user', parts: [{ text: 'Q' }] }],
        generationConfig: { maxOutputTokens: 16000 }
    });

    for (const [reason, expected] of [['MAX_TOKENS', 'cut'], ['SAFETY', 'refused'], ['SOMETHING_NEW', 'refused']]) {
        stream([part('a', {}, reason)]);
        assert.equal((await ask('gemini')).stopReason, expected);
    }
    stream([{ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' }, usageMetadata }]);
    assert.equal((await ask('gemini')).stopReason, 'refused');
    stream([part('a')]);
    await assert.rejects(ask('gemini'), { kind: 'interrupted' });
    stream([part('a'), { error: { code: 503, status: 'UNAVAILABLE', message: `Overloaded ${KEY}` } }]);
    await assert.rejects(ask('gemini'), (error) => error.kind === 'busy' && !error.message.includes(KEY));
});

test('stopping passes the abort on instead of reporting an error', async () => {
    const controller = new AbortController();
    globalThis.fetch = async (url, { signal }) => { controller.abort(); signal.throwIfAborted(); };
    await assert.rejects(ask('openai', { signal: controller.signal }), { name: 'AbortError' });
});

test('provider failures become plain sentences without the key or the provider text', () => {
    const cases = [
        // Real answers of the four providers to a wrong key.
        ['Anthropic', 401, { type: 'authentication_error', message: 'invalid x-api-key' }, 'key'],
        ['OpenAI', 401, { type: 'invalid_request_error', code: 'invalid_api_key', message: `Incorrect API key provided: ${KEY}.` }, 'key'],
        ['Google Gemini', 400, { code: 400, status: 'INVALID_ARGUMENT', message: 'Please pass a valid API key' }, 'key'],
        ['OpenRouter', 401, { code: 401, message: `Invalid API key: ${KEY}` }, 'key'],
        ['Google Gemini', 401, { code: 401, status: 'UNAUTHENTICATED', message: 'API key not valid. Please pass a valid API key.', details: [{ reason: 'ACCESS_TOKEN_TYPE_UNSUPPORTED' }] }, 'key', 'wait a minute'],
        ['Google Gemini', 400, { code: 400, message: 'API key not valid. Please pass a valid API key.' }, 'key'],
        // Google's wording for these three is not from a live answer.
        ['Google Gemini', 400, { code: 400, message: 'API key expired. Please renew the API key.' }, 'expired', 'Create a new one'],
        ['Google Gemini', 403, { code: 403, message: 'Your API key was reported as leaked. Please use another API key.' }, 'expired'],
        ['Google Gemini', 400, { code: 400, status: 'FAILED_PRECONDITION', message: 'User location is not supported for the API use.' }, 'denied', 'your country'],
        ['Anthropic', 402, { type: 'billing_error' }, 'credit'],
        ['Anthropic', 400, { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' }, 'credit'],
        ['OpenAI', 429, { type: 'insufficient_quota', code: 'insufficient_quota', message: 'You exceeded your current quota' }, 'credit'],
        ['Google Gemini', 429, { code: 429, message: 'You exceeded your current quota, please check your plan.' }, 'credit'],
        ['Google Gemini', 429, { code: 429, message: 'You exceeded your current quota. Please retry in 34.07s.' }, 'limited', '35 seconds'],
        ['OpenAI', 429, { code: 'rate_limit_exceeded', message: 'Rate limit reached for gpt in organization x on tokens. Please try again in 1m30.5s.' }, 'limited', '2 minutes'],
        ['OpenAI', 429, { code: 'rate_limit_exceeded', message: 'Please try again in 350ms.' }, 'limited', '1 second'],
        ['OpenRouter', 429, { code: 429, message: 'Rate limited' }, 'limited', 'in a minute'],
        ['Anthropic', 404, { type: 'not_found_error', message: 'model: claude-x' }, 'model'],
        ['OpenRouter', 400, { code: 400, message: 'foo/bar is not a valid model ID' }, 'model'],
        ['OpenAI', 403, { message: 'You have insufficient permissions. If you use a restricted API key, check that it has the necessary scopes.' }, 'denied'],
        ['OpenRouter', 403, { message: 'Your chosen model requires moderation and your input was flagged' }, 'refused'],
        ['Anthropic', 400, { type: 'invalid_request_error', message: 'max_tokens: too large' }, 'bad'],
        ['Anthropic', 529, { type: 'overloaded_error' }, 'busy'],
        ['OpenAI', 500, null, 'busy'],
        ['Anthropic', 0, { type: 'rate_limit_error' }, 'limited'],
        ['OpenRouter', 0, { code: 402, message: 'x' }, 'credit']
    ];
    for (const [provider, status, body, kind, words = ''] of cases) {
        const error = toAiError(provider, status, body, new Headers());
        assert.equal(error.kind, kind, `${provider} ${status} ${body?.message}`);
        assert.ok(error.message.includes(words), error.message);
        assert.ok(!JSON.stringify({ ...error, message: error.message, stack: error.stack }).includes(KEY));
        assert.ok(!body?.message || !error.message.includes(body.message));
    }
    assert.match(toAiError('Anthropic', 429, { type: 'rate_limit_error' }, new Headers({ 'retry-after': '12' })).message, /in 12 seconds/);
});

test('an unreachable provider and a wrong key are told apart', async () => {
    globalThis.fetch = async () => { throw new TypeError(`Failed to fetch ${KEY}`); };
    await assert.rejects(listModels('openai', KEY), (error) => error instanceof AiError && error.kind === 'network' && !error.message.includes(KEY) && !error.cause);
    // A refusal that the browser hides, because it has no CORS header: the model list tells the reason.
    const hidden = (models) => async (url) => { if (url.endsWith('/chat/completions')) throw new TypeError('Failed to fetch'); return models(); };
    globalThis.fetch = hidden(() => json({ error: { code: 'invalid_api_key', message: KEY } }, 401));
    await assert.rejects(ask('openai'), { kind: 'key' });
    globalThis.fetch = hidden(() => json({ data: [] }));
    await assert.rejects(ask('openai'), { kind: 'unclear' });
    globalThis.fetch = hidden(() => { throw new TypeError('Failed to fetch'); });
    await assert.rejects(ask('openai'), { kind: 'network' });

    globalThis.fetch = async () => json([{ error: { code: 400, message: 'Please pass a valid API key' } }], 400);
    await assert.rejects(checkKey('gemini', KEY), { kind: 'key' });
    globalThis.fetch = async () => new Response('<html>502</html>', { status: 502 });
    await assert.rejects(checkKey('anthropic', KEY), { kind: 'busy' });
    globalThis.fetch = async (url) => json(url.endsWith('/key') ? { data: { limit_remaining: 0 } } : { data: [] });
    await assert.rejects(checkKey('openrouter', KEY), { kind: 'credit' });
});

test('keys are cleaned and matched to their provider', () => {
    assert.equal(cleanKey(`  ${KEY}\n`), KEY);
    for (const bad of ['', 'short', 'two words here', 'smart“quotes”here', null]) assert.equal(cleanKey(bad), '');
    assert.equal(ownerOfKey('sk-ant-api03-x'), 'anthropic');
    assert.equal(ownerOfKey('sk-or-v1-x'), 'openrouter');
    for (const start of ['sk-proj-', 'sk-svcacct-', 'sk-admin-']) assert.equal(ownerOfKey(`${start}x`), 'openai');
    for (const start of ['AIza', 'AQ.']) assert.equal(ownerOfKey(`${start}x`), 'gemini');
    assert.equal(ownerOfKey(KEY), null);
});

test('only chat models are offered, and the default follows the preference', async () => {
    const lists = {
        anthropic: [['claude-sonnet-5-6', 3], ['claude-opus-5-5', 2], ['claude-opus-5-6', 1], ['claude-haiku-5-5', 4]].map(([id, day]) => ({ id, display_name: modelLabel(id), created_at: `2026-0${day}-01T00:00:00Z` })),
        openai: [['gpt-6.1-sol', 30], ['gpt-6.2-sol', 40], ['gpt-6.3-astra', 50], ['gpt-6.2-sol-2026-11-01', 40], ['gpt-image-2', 60], ['gpt-6-realtime', 60], ['gpt-5.5-pro', 20], ['gpt-4', 1], ['text-embedding-3-large', 1], ['whisper-1', 1], ['gpt-4.1', 5]].map(([id, created]) => ({ id, created })),
        gemini: ['models/gemini-4-carbon', 'models/gemini-4-hydrogen', 'models/gemini-3.8-flash', 'models/gemini-3-pro-image', 'models/text-embedding-004', 'models/gemini-3.1-pro-preview', 'models/gemini-9-counts-only']
            .map((name) => ({ name, displayName: name.slice(7).replaceAll('-', ' '), supportedGenerationMethods: name.endsWith('only') ? ['countTokens'] : ['generateContent', 'countTokens'] })),
        openrouter: [
            { id: 'anthropic/claude-opus-5.6', name: 'Anthropic: Claude Opus 5.6', created: 9 }, { id: 'anthropic/claude-opus-5.6:batch', created: 9 },
            { id: 'google/gemini-nano-banana-3', created: 10, architecture: { output_modalities: ['image', 'text'] } }, { id: 'tiny/model', created: 11, context_length: 8192 }, { id: 'openai/gpt-6.2-sol', created: 12, context_length: 400000 }
        ]
    };
    const expected = {
        anthropic: ['claude-opus-5-6', ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-opus-5-6']],
        openai: ['gpt-6.2-sol', ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.2-sol-2026-11-01', 'gpt-6.1-sol', 'gpt-4.1']],
        gemini: ['gemini-4-hydrogen', ['gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.1-pro-preview']],
        openrouter: ['anthropic/claude-opus-5.6', ['openai/gpt-6.2-sol', 'anthropic/claude-opus-5.6']]
    };
    for (const [provider, [preferred, ids]] of Object.entries(expected)) {
        globalThis.fetch = async (url) => { assert.ok(!url.includes(KEY)); return json(provider === 'gemini' ? { models: lists.gemini } : { data: lists[provider] }); };
        const models = await listModels(provider, KEY);
        assert.deepEqual(models.map((m) => m.id), ids, provider);
        assert.equal(defaultModel(provider, models), preferred);
        if (provider === 'gemini') assert.equal(models[0].name, 'gemini 4 carbon');
    }
    assert.equal(defaultModel('openai', [{ id: 'something-new' }]), 'something-new');
    assert.equal(defaultModel('anthropic', []), 'claude-opus-5-6');
    assert.equal(modelLabel('claude-haiku-4-5-20251001'), 'Claude Haiku 4.5');
    assert.equal(modelLabel('openai/gpt-6.2-sol'), 'openai/gpt-6.2-sol');
});

test('personal keys stay in memory, old copies are discarded and reload requires a new key', async (t) => {
    const areas = ['localStorage', 'sessionStorage'];
    const removed = [];
    for (const area of areas) {
        const original = Object.getOwnPropertyDescriptor(globalThis, area);
        t.after(() => {
            if (original) Object.defineProperty(globalThis, area, original);
            else delete globalThis[area];
        });
        Object.defineProperty(globalThis, area, { configurable: true, value: {
            getItem() { assert.fail('must not read a saved credential'); },
            setItem() { assert.fail('must not store a credential'); },
            removeItem(slot) { removed.push([area, slot]); }
        } });
    }
    saveAiConfig({ provider: 'openai', key: KEY, model: 'm' });
    setModel('m2');
    assert.deepEqual(aiConfig(), { provider: 'openai', key: KEY, model: 'm2' });
    const afterReload = await import('../../public/js/ai/keys.js?reload');
    assert.equal(afterReload.aiConfig(), null);
    assert.deepEqual(removed.sort(), areas.map((area) => [area, 'deadlock_ai']));
    removeKey();
    assert.equal(aiConfig(), null);
});

test('provider requests never follow redirects, send cookies, include a referrer or use the HTTP cache', async () => {
    for (const provider of ['anthropic', 'openai', 'gemini', 'openrouter']) {
        let sent;
        globalThis.fetch = async (url, options) => { sent = { url, ...options }; return json({ data: [] }); };
        await listModels(provider, KEY);
        assert.equal(sent.redirect, 'error');
        assert.equal(sent.credentials, 'omit');
        assert.equal(sent.referrerPolicy, 'no-referrer');
        assert.equal(sent.cache, 'no-store');
        assert(!sent.url.includes(KEY));
    }
});

test('markdown: formatting that a review uses', () => {
    const out = (text, options) => markdown(text, options).join('');
    assert.equal(out('## Verdict\nYou **lost** the *lane*.\n\n- `one`\n- two'), '<h3>Verdict</h3><p>You <strong>lost</strong> the <em>lane</em>.</p><ul><li><code>one</code></li><li>two</li></ul>');
    assert.equal(out('1. a\n2. b\n   more'), '<ol start="1"><li>a</li><li>b more</li></ol>');
    assert.equal(out('snake_case_name and 5 * 3 * 2'), '<p>snake_case_name and 5 * 3 * 2</p>');
});

test('markdown: hostile output stays text', () => {
    const hostile = '# <img src=x onerror=alert(1)>\n**<script>alert(1)</script>** `<svg onload=x>`\n- [click](javascript:alert(1)) ![x](https://evil.test/a.png) <https://evil.test>\n\n<a href="https://evil.test">x</a>';
    const tags = [...markdown(hostile).join('').matchAll(/<\/?([a-z0-9]+)([^>]*)>/g)];
    assert.deepEqual([...new Set(tags.map((t) => t[1]))].sort(), ['code', 'h3', 'li', 'p', 'strong', 'ul']);
    assert.ok(tags.every((t) => t[2] === ''));
});

test('markdown: unfinished text', () => {
    const part = (text) => markdown(text, { partial: true }).join('');
    assert.equal(part('a **bold wor'), '<p>a <strong>bold wor</strong></p>');
    assert.equal(part('a **bold*'), '<p>a <strong>bold</strong></p>');
    assert.equal(part('a **'), '<p>a</p>');
    assert.equal(part('a\n\n##'), '<p>a</p>');
    assert.equal(part('- a\n-'), '<ul><li>a</li></ul>');
    assert.equal(markdown('a **bold').join(''), '<p>a **bold</p>');
    const started = performance.now();
    markdown('**a *b `c _d '.repeat(5000));
    assert.ok(performance.now() - started < 1000);
});

// ---------- The site-provided key ----------

const { default: retired, legacyReview: analyze } = await import('../../api/analyze.mjs');

function rawMatch(id) {
    const players = Array.from({ length: 12 }, (_, i) => ({
        account_id: 1000 + i, player_slot: i + 1, team: i < 6 ? 0 : 1, hero_id: [1, 2, 3, 4, 6, 7, 8, 10, 11, 12, 13, 14][i], assigned_lane: [1, 1, 4, 4, 6, 6][i % 6],
        net_worth: 20000, stats: [180, 540, 1200].map((t) => ({ time_stamp_s: t, net_worth: t * 15 }))
    }));
    return { match_info: { match_id: id, start_time: 1797994878, duration_s: 1200, winning_team: 0, match_mode: 1, game_mode: 1, players } };
}

/** Answers for the Deadlock API and Claude. claude: (body) => Response. Returns the bodies sent to Claude. */
function mockServices(claude = () => new Response(byteStream(claudeSse(CLAUDE_STREAM), 50), { headers: { 'content-type': 'text/event-stream' } })) {
    const sent = [];
    globalThis.fetch = async (input, options) => {
        const url = new URL(input.url ?? input);
        const match = url.pathname.match(/\/matches\/(\d+)\/metadata/);
        if (match) return match[1] === '404' ? json({}, 404) : json(rawMatch(Number(match[1])));
        if (url.hostname === 'api.deadlock-api.com') return json([]);
        if (url.pathname === '/v1/messages') { sent.push(JSON.parse(options.body)); return claude(sent.at(-1)); }
        throw new Error(`unexpected request to ${url}`);
    };
    return sent;
}

let visitors = 0;
async function call(query, { method = 'GET', headers = {}, handler = analyze } = {}) {
    const res = { headers: {}, setHeader(name, value) { this.headers[name.toLowerCase()] = value; }, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ method, query, headers: { host: 'deadlock.chat', 'x-real-ip': `10.0.0.${visitors += 1}`, ...headers } }, res);
    return res;
}

function configure(t, model) {
    delete process.env.ANTHROPIC_BASE_URL;
    process.env.ANTHROPIC_API_KEY = KEY;
    process.env.SITE_AI_ENABLED = 'true';
    if (model) process.env.ANTHROPIC_MODEL = model;
    else delete process.env.ANTHROPIC_MODEL;
    t.after(() => { delete process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_MODEL; delete process.env.SITE_AI_ENABLED; });
}

test('retired Vercel entry point cannot use the Worker settings to authorize a charge', async (t) => {
    configure(t);
    let requests = 0;
    globalThis.fetch = async () => { requests++; throw new Error('No external access expected'); };
    const status = await call({ status: '1' }, { handler: retired });
    assert.deepEqual(status.body, { available: false, model: null });
    for (const method of ['GET', 'POST', 'OPTIONS']) {
        const review = await call({ match_id: '159225071' }, { handler: retired, method });
        assert.equal(review.code, 410);
        assert.equal(review.headers['cache-control'], 'no-store');
        assert(!JSON.stringify(review.body).includes(KEY));
    }
    assert.equal(requests, 0);
});

test('analyze: a key alone cannot turn on spending', async (t) => {
    configure(t);
    const sent = mockServices();
    delete process.env.SITE_AI_ENABLED;
    for (const flag of [undefined, 'false', '1']) {
        if (flag !== undefined) process.env.SITE_AI_ENABLED = flag;
        assert.deepEqual((await call({ status: '1' })).body, { available: false, model: null });
        assert.equal((await call({ match_id: '105' })).code, 503);
    }
    assert.equal(sent.length, 0);
});

test('analyze: without a key it says so', async (t) => {
    configure(t);
    delete process.env.ANTHROPIC_API_KEY;
    const status = await call({ status: '1' });
    assert.deepEqual([status.code, status.body], [200, { available: false, model: null }]);
    const review = await call({ match_id: '5' });
    assert.equal(review.code, 503);
    assert.match(review.body.error, /does not provide a key/);
    assert.equal(review.headers['cache-control'], 'no-store');
});

test('analyze: refuses other sites, other methods and anything but the two ids', async (t) => {
    configure(t);
    for (const headers of [{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { origin: 'https://evil.test' }, { origin: 'null' }]) assert.equal((await call({ match_id: '5' }, { headers })).code, 403);
    for (const method of ['POST', 'OPTIONS', 'HEAD']) assert.equal((await call({ match_id: '5' }, { method })).code, 405);
    const bad = [{}, { match_id: '' }, { match_id: '-5' }, { match_id: '05' }, { match_id: '5e3' }, { match_id: ['5', '6'] }, { match_id: '1'.repeat(13) }, { match_id: '5', account_id: '' }, { match_id: '5', account_id: 'x' },
        { match_id: '5', prompt: 'hi' }, { match_id: '5', model: 'x' }, { status: '2' }, { status: '1', match_id: '5' }];
    for (const query of bad) {
        const res = await call(query);
        assert.equal(res.code, 400, JSON.stringify(query));
        assert.equal(res.headers['cache-control'], 'no-store');
        assert.equal(res.headers['access-control-allow-origin'], undefined);
    }
});

test('analyze: writes a review from its own data, once per match', async (t) => {
    configure(t);
    const sent = mockServices();
    assert.deepEqual((await call({ status: '1' }, { headers: { 'sec-fetch-site': 'same-origin' } })).body, { available: true, model: 'claude-opus-5-6' });
    const query = { match_id: '101', account_id: '1000' };
    const [first, second] = await Promise.all([call(query, { headers: { origin: 'https://deadlock.chat' } }), call(query)]);
    assert.equal(first.code, 200);
    assert.deepEqual(first.body, { text: '## Verdict\nThe Größe 😀 mattered.', model: 'claude-opus-5-6' });
    assert.deepEqual(second.body, first.body);
    assert.equal(first.headers['cache-control'], 'public, s-maxage=604800');
    await call(query);
    assert.equal(sent.length, 1);
    const [body] = sent;
    assert.match(body.messages[0].content, /Coach the Infernus player on Team 1/);
    assert.deepEqual([body.max_tokens, body.output_config, body.fallbacks, body.stream], [16000, { effort: 'low' }, 'default', true]);
    assert.ok(!('temperature' in body) && !('thinking' in body));

    const stranger = await call({ match_id: '101', account_id: '42' });
    assert.deepEqual([stranger.code, stranger.body.error], [400, 'That player was not in this match.']);
    assert.equal((await call({ match_id: '404' })).code, 404);
});

test('analyze: another model can be configured', async (t) => {
    configure(t, 'claude-haiku-5-5');
    const sent = mockServices();
    assert.equal((await call({ match_id: '102' })).code, 200);
    assert.equal(sent[0].model, 'claude-haiku-5-5');
    assert.ok(!('fallbacks' in sent[0]));
});

test('analyze: provider failures and refusals are not explained, cached or kept', async (t) => {
    configure(t);
    const refusal = [...CLAUDE_STREAM.slice(0, 1), ['message_delta', { type: 'message_delta', delta: { stop_reason: 'refusal' }, usage: { output_tokens: 1 } }], ['message_stop', { type: 'message_stop' }]];
    const cases = [
        [() => json({ type: 'error', error: { type: 'authentication_error', message: `bad key ${KEY}` } }, 401), 502],
        [() => json({ type: 'error', error: { type: 'rate_limit_error', message: 'org secret-org' } }, 429, { 'x-should-retry': 'false' }), 503],
        [() => new Response(byteStream(claudeSse(refusal), 50), { headers: { 'content-type': 'text/event-stream' } }), 502]
    ];
    for (const [answer, code] of cases) {
        mockServices(answer);
        const res = await call({ match_id: '103' });
        assert.equal(res.code, code);
        assert.equal(res.headers['cache-control'], 'no-store');
        assert.ok(!/secret|bad key/i.test(JSON.stringify(res.body)));
    }
    assert.ok(logged.length === 3 && !logged.join().includes(KEY));
    mockServices();
    assert.equal((await call({ match_id: '103' })).code, 200);
});

test('analyze: limits reviews per visitor and at the same time', async (t) => {
    configure(t);
    mockServices();
    const headers = { 'x-real-ip': '10.9.9.9' };
    for (let i = 0; i < 5; i += 1) assert.equal((await call({ match_id: String(200 + i) }, { headers })).code, 200);
    const limited = await call({ match_id: '205' }, { headers });
    assert.equal(limited.code, 429);
    assert.ok(Number(limited.headers['retry-after']) > 0);
    assert.equal((await call({ match_id: '200' }, { headers })).code, 200, 'a finished review is still answered');
    assert.equal((await call({ match_id: '205' })).code, 200, 'other visitors are not limited');

    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    mockServices(async () => { await gate; return new Response(byteStream(claudeSse(CLAUDE_STREAM), 50), { headers: { 'content-type': 'text/event-stream' } }); });
    const running = [301, 302, 303, 304].map((id) => call({ match_id: String(id) }));
    const extra = await call({ match_id: '305' });
    assert.deepEqual([extra.code, extra.headers['retry-after']], [503, '60']);
    release();
    assert.deepEqual((await Promise.all(running)).map((r) => r.code), [200, 200, 200, 200]);
    assert.equal((await call({ match_id: '305' })).code, 200);
});

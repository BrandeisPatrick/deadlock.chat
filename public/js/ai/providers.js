/**
 * Talks to the AI providers straight from the browser, with the user's own key.
 *
 * Plain fetch on purpose: no SDK and no third-party script may run next to the key.
 * The key travels in a request header only, so it cannot end up in a URL or a log.
 */
import { claudeOptions, DEFAULT_CLAUDE_MODEL, FALLBACK_BETA, MAX_TOKENS } from './claude.js';
import { AiError, errorIn, toAiError } from './errors.js';
import { sseEvents } from './sse.js';

const bearer = (key) => ({ Authorization: `Bearer ${key}` });
const claudeHeaders = (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });

/** Models that do something other than chat, or that the endpoints used here do not serve. */
const NOT_CHAT = /audio|realtime|transcri|tts|image|banana|video|embedding|moderation|search|instruct|codex|robotics|computer-use|omni|live|cyber|-pro(-\d{4}|$)/;

/**
 * name, makes       shown when choosing a provider
 * keyUrl            where the user creates a key
 * looksLike         start of a key that can only belong to this provider
 * usable(model)     keeps models that can write a review
 * preferred         default model: the first pattern with a match wins, newest model first
 * evergreen         used when the list cannot be loaded: a name the provider keeps pointing at a current model
 */
export const PROVIDERS = {
    anthropic: {
        name: 'Anthropic', makes: 'Claude models', keyUrl: 'https://platform.claude.com/settings/keys', looksLike: /^sk-ant-/,
        base: 'https://api.anthropic.com/v1', headers: claudeHeaders, modelQuery: '?limit=1000',
        usable: () => true,
        preferred: [new RegExp(`^${DEFAULT_CLAUDE_MODEL}$`), /^claude-opus-/, /^claude-sonnet-/],
        evergreen: DEFAULT_CLAUDE_MODEL
    },
    openai: {
        name: 'OpenAI', makes: 'GPT models', keyUrl: 'https://platform.openai.com/api-keys', looksLike: /^sk-(proj|svcacct|admin)-/,
        base: 'https://api.openai.com/v1', headers: bearer,
        usable: ({ id }) => /^(gpt-|chat-|o\d)/.test(id) && !NOT_CHAT.test(id) && !/^gpt-(3\.5|4)(-|$)/.test(id),
        // The tier below the flagship: strong enough for this task at a quarter of the price.
        preferred: [/^gpt-[\d.]+-sol$/, /^gpt-[\d.]+$/, /^gpt-/],
        evergreen: 'chat-latest',
        extra: { max_completion_tokens: MAX_TOKENS, stream_options: { include_usage: true } }
    },
    gemini: {
        name: 'Google Gemini', makes: 'Gemini models', keyUrl: 'https://aistudio.google.com/apikey', looksLike: /^(AIza|AQ\.)/,
        // Google's own API, not its OpenAI-compatible one: users report that the latter rejects the new "AQ." keys.
        base: 'https://generativelanguage.googleapis.com/v1beta', headers: (key) => ({ 'x-goog-api-key': key }), modelQuery: '?pageSize=1000',
        usable: ({ id, supportedGenerationMethods: methods }) => id.startsWith('gemini-') && !NOT_CHAT.test(id.replace(/-pro\b/, '')) && (methods?.includes('generateContent') ?? true),
        // The workhorse tier: keys without billing often cannot use the larger models.
        preferred: [/^gemini-([\d.]+-)?(helium|hydrogen)$/, /^gemini-flash-latest$/, /^gemini-[\d.]+-flash$/, /^gemini-(?!.*preview)/],
        evergreen: 'gemini-flash-latest'
    },
    openrouter: {
        name: 'OpenRouter', makes: 'Many providers, one key', keyUrl: 'https://openrouter.ai/settings/keys', looksLike: /^sk-or-/,
        base: 'https://openrouter.ai/api/v1', headers: bearer,
        usable: (m) => !m.id.endsWith(':batch') && (m.architecture?.output_modalities ?? ['text']).join() === 'text' && (m.context_length ?? Infinity) >= 32_000,
        preferred: [/^anthropic\/claude-opus-5\.6$/, /^~anthropic\/claude-opus-latest$/, /^anthropic\/claude-/],
        evergreen: '~anthropic/claude-opus-latest',
        // Some models default to their highest effort, which could spend the whole limit on thinking.
        extra: { max_tokens: MAX_TOKENS, reasoning: { effort: 'medium' } }
    }
};

/** Removes what a paste can add. Returns '' when the text cannot be a key. */
export function cleanKey(text) {
    const key = String(text ?? '').trim();
    return /^[\x21-\x7e]{8,}$/.test(key) ? key : '';
}

/** The provider a key certainly belongs to, or null. Used to stop a key going to the wrong company. */
export function ownerOfKey(key) {
    return Object.keys(PROVIDERS).find((id) => PROVIDERS[id].looksLike.test(key)) ?? null;
}

/** Sends one request. Failures become AiError; an abort is passed on. */
async function request(provider, path, key, { body, signal, beta } = {}) {
    const { name, base, headers } = PROVIDERS[provider];
    let response;
    try {
        response = await fetch(`${base}${path}`, {
            method: body ? 'POST' : 'GET',
            // A provider redirect must never forward a key to another host.
            redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
            headers: { ...headers(key), ...(body ? { 'Content-Type': 'application/json' } : {}), ...(beta ? { 'anthropic-beta': beta } : {}) },
            body: body && JSON.stringify(body),
            signal
        });
    } catch (error) {
        if (signal?.aborted) throw error;
        throw new AiError(globalThis.navigator?.onLine === false ? 'offline' : 'network', name);
    }
    if (response.ok) return response;
    throw toAiError(name, response.status, errorIn(await response.json().catch(() => null)), response.headers);
}

/** Version as a number: "claude-opus-5-6" -> 5.6. A name without one is kept current by its provider. */
function version(id) {
    const found = id.match(/\d+(?:[.-]\d(?!\d))?/);
    return found ? Number(found[0].replace('-', '.')) : Infinity;
}

const newestFirst = (a, b) => b.created - a.created || version(b.id) - version(a.id) || a.id.length - b.id.length || a.id.localeCompare(b.id);

/** Models that can write a review: [{ id, name }], newest first. */
export async function listModels(provider, key, { signal } = {}) {
    const { name, usable, modelQuery = '' } = PROVIDERS[provider];
    const response = await request(provider, `/models${modelQuery}`, key, { signal });
    const body = await response.json().catch(() => null);
    // Google calls the list "models" and the id "name".
    const rows = body?.data ?? body?.models?.map((row) => ({ ...row, id: row.name.replace(/^models\//, ''), name: row.displayName }));
    if (!Array.isArray(rows)) throw new AiError('busy', name);
    return rows
        .filter(usable)
        .map((row) => ({ id: row.id, name: row.display_name ?? row.name ?? row.id, created: row.created ?? (Date.parse(row.created_at) / 1000 || 0) }))
        .sort(newestFirst)
        .map(({ id, name: label }) => ({ id, name: label }));
}

/** models: as returned by listModels. */
export function defaultModel(provider, models) {
    for (const pattern of PROVIDERS[provider].preferred) {
        const match = models.find((m) => pattern.test(m.id));
        if (match) return match.id;
    }
    return models[0]?.id ?? PROVIDERS[provider].evergreen;
}

/** Resolves with the models the key can use; rejects with an AiError that says what is wrong. */
export async function checkKey(provider, key, { signal } = {}) {
    // OpenRouter lists its models to anyone, so the key needs a check of its own.
    if (provider === 'openrouter') {
        const { data } = await (await request(provider, '/key', key, { signal })).json().catch(() => ({}));
        if (data?.limit_remaining !== null && data?.limit_remaining <= 0) throw new AiError('credit', PROVIDERS[provider].name);
    }
    return listModels(provider, key, { signal });
}

const CLAUDE_STOPS = { end_turn: 'end', stop_sequence: 'end', max_tokens: 'cut', model_context_window_exceeded: 'cut', refusal: 'refused' };
const CHAT_STOPS = { stop: 'end', length: 'cut', content_filter: 'refused' };
/** Every other finish reason of Gemini means that it was blocked or went wrong. */
const GEMINI_STOPS = { STOP: 'end', MAX_TOKENS: 'cut', CONTINUATION: 'cut' };

function parse(data, name) {
    try { return JSON.parse(data); } catch { throw new AiError('interrupted', name); }
}

async function claudeChat({ name, key, model, system, messages, signal, onDelta }) {
    const body = { model, max_tokens: MAX_TOKENS, stream: true, system, messages, ...claudeOptions(model) };
    const response = await request('anthropic', '/messages', key, { body, signal, beta: body.fallbacks && FALLBACK_BETA });
    const usage = {};
    let stopReason = null;
    let servedBy = model;
    for await (const { data } of sseEvents(response.body)) {
        const event = parse(data, name);
        if (event.type === 'error') throw toAiError(name, 0, event.error);
        if (event.type === 'message_start') {
            usage.input = event.message?.usage?.input_tokens;
            servedBy = event.message?.model ?? model;
        }
        // Another model took over after the first one declined.
        if (event.content_block?.type === 'fallback') servedBy = event.content_block.to?.model ?? servedBy;
        if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') onDelta(event.delta.text);
        if (event.type === 'message_delta') {
            usage.output = event.usage?.output_tokens;
            if (event.delta?.stop_reason) stopReason = CLAUDE_STOPS[event.delta.stop_reason] ?? 'cut';
        }
    }
    return { stopReason, usage, model: servedBy };
}

async function geminiChat({ name, key, model, system, messages, signal, onDelta }) {
    const body = {
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map(({ role, content }) => ({ role: role === 'assistant' ? 'model' : 'user', parts: [{ text: content }] })),
        generationConfig: { maxOutputTokens: MAX_TOKENS }
    };
    const path = `/models/${encodeURIComponent(model.replace(/^models\//, ''))}:streamGenerateContent?alt=sse`;
    const response = await request('gemini', path, key, { body, signal });
    const usage = {};
    let stopReason = null;
    for await (const { data } of sseEvents(response.body)) {
        const chunk = parse(data, name);
        const error = errorIn(chunk);
        if (error) throw toAiError(name, 0, error);
        const answer = chunk.candidates?.[0];
        for (const part of answer?.content?.parts ?? []) if (part.text && !part.thought) onDelta(part.text);
        if (answer?.finishReason) stopReason = GEMINI_STOPS[answer.finishReason] ?? 'refused';
        if (chunk.promptFeedback?.blockReason) stopReason = 'refused';
        const used = chunk.usageMetadata;
        if (used) Object.assign(usage, { input: used.promptTokenCount, output: (used.candidatesTokenCount ?? 0) + (used.thoughtsTokenCount ?? 0) });
    }
    return { stopReason, usage, model };
}

async function openAiChat({ provider, name, key, model, system, messages, signal, onDelta }) {
    const body = { model, stream: true, messages: [{ role: 'system', content: system }, ...messages], ...PROVIDERS[provider].extra };
    const response = await request(provider, '/chat/completions', key, { body, signal });
    const usage = {};
    let stopReason = null;
    for await (const { data } of sseEvents(response.body)) {
        if (data === '[DONE]') break;
        const chunk = parse(data, name);
        const error = errorIn(chunk);
        if (error) throw toAiError(name, 0, error);
        const choice = chunk.choices?.[0];
        if (choice?.delta?.content) onDelta(choice.delta.content);
        if (choice?.delta?.refusal) stopReason = 'refused';
        if (choice?.finish_reason) stopReason = stopReason ?? CHAT_STOPS[choice.finish_reason] ?? 'cut';
        if (chunk.usage) Object.assign(usage, { input: chunk.usage.prompt_tokens, output: chunk.usage.completion_tokens });
    }
    return { stopReason, usage, model };
}

/**
 * OpenAI leaves the CORS header out of some refusals (a wrong key, for one), so the browser
 * reports them as a network failure. The model list does carry the header and gives the reason.
 */
async function realReason(error, provider, key, signal) {
    if (error.kind !== 'network') return error;
    try { await request(provider, '/models', key, { signal }); } catch (second) { return second; }
    return new AiError('unclear', PROVIDERS[provider].name);
}

/**
 * Streams one answer.
 *
 * messages: [{ role: 'user' | 'assistant', content: string }]
 * onText:   called with the whole text so far, each time it grows
 * Returns { text, stopReason, usage: { input, output }, model } where stopReason is 'end' (complete),
 * 'cut' (length limit) or 'refused'. Text is only trustworthy when it is 'end'. model is the one that answered.
 * Rejects with an AiError, or with the abort error when signal aborts.
 */
export async function streamChat({ provider, key, model, system, messages, onText, signal }) {
    const { name } = PROVIDERS[provider];
    let text = '';
    const onDelta = (part) => { text += part; onText?.(text); };
    const chat = { anthropic: claudeChat, gemini: geminiChat }[provider] ?? openAiChat;
    let result;
    try {
        result = await chat({ provider, name, key, model, system, messages, signal, onDelta });
    } catch (error) {
        if (signal?.aborted) throw error;
        if (error instanceof AiError) throw await realReason(error, provider, key, signal);
        throw new AiError(globalThis.navigator?.onLine === false ? 'offline' : 'interrupted', name);
    }
    // A stream that just stops was cut by the network, not finished by the model.
    if (!result.stopReason) throw new AiError('interrupted', name);
    if (result.stopReason === 'end' && !text.trim()) throw new AiError('empty', name);
    return { text, ...result };
}

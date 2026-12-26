/** Server-funded match reviews. No browser keys, submitted prompts, SDK retries or fallback models. */
import heroes from '../public/data/heroes.json' with { type: 'json' };
import items from '../public/data/items.json' with { type: 'json' };
import ranks from '../public/data/ranks.json' with { type: 'json' };
import abilityRows from '../public/data/abilities.json' with { type: 'json' };
import { normalizeMeta } from '../public/js/lib/match.js';
import { buildDossier } from '../public/js/lib/dossier.js';
import { buildAnalysisPrompt } from '../public/js/ai/prompt.js';
export { Budget } from './budget.mjs';

const MODEL = 'claude-haiku-4-5-20251001';
const MAX_INPUT_BYTES = 60_000;
const MAX_OUTPUT_TOKENS = 1024;
const encoder = new TextEncoder();
const byHero = new Map(heroes.map((hero) => [hero.id, hero]));
const byItem = new Map(items.map((item) => [item.id, item]));
const abilities = new Map(abilityRows.map((ability) => [ability.id, ability.text]));
const lookup = {
    hero: (id) => byHero.get(id) ?? { id, name: `Hero ${id}`, abilities: [] },
    item: (id) => byItem.get(id),
    rank: (badge) => {
        const tier = ranks.find((rank) => rank.tier === Math.floor(badge / 10));
        return tier && { name: `${tier.name} ${badge % 10}` };
    }
};

function allowedOrigin(value) {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && url.origin === value && !url.hostname.includes('*');
    } catch { return false; }
}

function enabled(env) {
    return env.SITE_AI_ENABLED === 'true' && env.PROVIDER_LIMIT_VERIFIED === '25' &&
        typeof env.ANTHROPIC_API_KEY === 'string' && /^[\x21-\x7e]{1,256}$/.test(env.ANTHROPIC_API_KEY) &&
        typeof env.CLIENT_SALT === 'string' && /^[a-f0-9]{64}$/.test(env.CLIENT_SALT) &&
        typeof env.BUDGET?.get === 'function' && typeof env.BUDGET.idFromName === 'function';
}

// Cloudflare sets this at ingress. Never take a forwarded or caller-selected substitute.
function clientAddress(headers) {
    const ip = headers.get('CF-Connecting-IP');
    if (!ip || !/^[\da-f:.]{2,45}$/i.test(ip)) return null;
    try {
        if (ip.includes(':')) return new URL(`https://[${ip}]`).hostname;
        if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip) && new URL(`https://${ip}`).hostname === ip) return ip;
    } catch { /* malformed address */ }
    return null;
}

async function reserve(env, address, matchId, slot) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(env.CLIENT_SALT), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    async function digest(label) {
        const bytes = await crypto.subtle.sign('HMAC', key, encoder.encode(label));
        return Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('');
    }
    const budget = env.BUDGET.get(env.BUDGET.idFromName('site-v1'));
    return budget.reserve(await digest(`client:${address}`), await digest(`review:${matchId}:${slot ?? 'teams'}`));
}

class TooLarge extends Error {}

/** Enforce actual bytes even for chunked, decompressed or dishonestly labelled bodies. */
async function boundedText(message, limit) {
    if (Number(message.headers.get('Content-Length')) > limit) throw new TooLarge();
    const reader = message.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let text = '', bytes = 0;
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) return text + decoder.decode();
            bytes += value.byteLength;
            if (bytes > limit) throw new TooLarge();
            text += decoder.decode(value, { stream: true });
        }
    } finally {
        reader.cancel().catch(() => {});
    }
}

const isSlot = (slot) => Number.isInteger(slot) && slot >= 1 && slot <= 12;
const positive = (n) => Number.isSafeInteger(n) && n > 0;

function parseRequest(text) {
    // Only two numeric/null members. Reject duplicate keys before JSON.parse discards them.
    if (text.split(':').length !== 3) return null;
    const value = JSON.parse(text);
    if (!value || !Object.hasOwn(value, 'matchId') || !Object.hasOwn(value, 'slot')) return null;
    const { matchId, slot } = value;
    if (!positive(matchId) || matchId > 999_999_999_999 || !(slot === null || isSlot(slot))) return null;
    return { matchId, slot };
}

function modelInput(raw, matchId, slot) {
    const info = raw?.match_info;
    if (!info || info.match_id !== matchId || !positive(info.start_time) || !positive(info.duration_s) ||
        ![0, 1].includes(info.winning_team) || !Array.isArray(info.players) || info.players.length > 12) return null;
    const roster = new Set(info.players.map((p) => p.player_slot));
    if (roster.size !== info.players.length || ![...roster].every(isSlot) || (slot !== null && !roster.has(slot))) return null;
    if (![0, 1].every((team) => info.players.some((p) => p.team === team))) return null;

    const match = normalizeMeta(raw);
    if (!match.bans.every(positive) || match.objectives.some((o) => ![0, 1].includes(o.team)) ||
        match.rounds?.some((r) => ![0, 1].includes(r.winner))) return null;
    // Only bundled game labels may contribute text. Do not request profiles, history or avatars.
    for (const p of match.players) {
        if (!positive(p.heroId) || ![0, 1].includes(p.team) ||
            [p.lane, p.kills, p.deaths, p.assists, p.lastHits, p.denies, p.mvp].some((v) => v != null && !Number.isSafeInteger(v))) return null;
        delete p.accountId;
        for (const death of p.trajectory?.deaths ?? []) {
            delete death.x;
            delete death.y;
        }
    }
    const dossier = buildDossier({ match, lookup });
    dossier.match.id = '[withheld]';
    if (dossier.players.some((p) => p.lane == null)) dossier.lanes = [];
    for (const p of dossier.players) {
        delete p.accountId;
        delete p.avatar;
        delete p.name;
        p.focus = p.slot === slot;
    }
    const { system, user } = buildAnalysisPrompt(dossier, { abilities });
    return JSON.stringify({ model: MODEL, max_tokens: MAX_OUTPUT_TOKENS, system, messages: [{ role: 'user', content: user }] });
}

async function askClaude(body, env) {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(40_000),
        headers: { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01', 'x-api-key': env.ANTHROPIC_API_KEY },
        body
    });
    if (response.status !== 200) return null;
    const answer = JSON.parse(await boundedText(response, 32_768));
    if (answer.model !== MODEL || answer.stop_reason !== 'end_turn' || !Array.isArray(answer.content) ||
        !answer.content.every((block) => block.type === 'text' && typeof block.text === 'string')) return null;
    const text = answer.content.map((block) => block.text).join('').trim();
    if (!text || encoder.encode(text).byteLength > 16_000 || text.includes(env.ANTHROPIC_API_KEY) || text.includes(env.CLIENT_SALT)) return null;
    return { text, model: MODEL };
}

async function handle(request, env) {
    const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' });
    const fail = (status, error) => Response.json({ error }, { status, headers });
    const url = new URL(request.url);
    if (url.protocol !== 'https:' || url.href !== url.origin + '/review') return fail(404, 'not_found');
    if (!allowedOrigin(env.ALLOWED_ORIGIN)) return fail(503, 'unavailable');
    if (request.headers.get('Origin') !== env.ALLOWED_ORIGIN) return fail(403, 'forbidden');
    headers.set('Access-Control-Allow-Origin', env.ALLOWED_ORIGIN);
    if (['Cookie', 'Authorization', 'Proxy-Authorization', 'X-API-Key', 'API-Key', 'X-Goog-Api-Key'].some((key) => request.headers.has(key))) return fail(403, 'forbidden');

    if (request.method === 'OPTIONS') {
        if (request.headers.get('Access-Control-Request-Method') !== 'POST' ||
            request.headers.get('Access-Control-Request-Headers')?.toLowerCase() !== 'content-type') return fail(403, 'forbidden');
        headers.set('Access-Control-Allow-Methods', 'POST');
        headers.set('Access-Control-Allow-Headers', 'Content-Type');
        return new Response(null, { status: 204, headers });
    }
    if (request.method !== 'POST') return fail(400, 'bad_request');
    if (!enabled(env)) return fail(503, 'unavailable');
    const address = clientAddress(request.headers);
    if (!address) return fail(403, 'forbidden');
    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('Content-Type')) ||
        request.headers.has('Content-Encoding')) return fail(400, 'bad_request');
    let input;
    try {
        input = parseRequest(await boundedText(request, 128));
    } catch (error) {
        if (error instanceof TooLarge) return fail(413, 'too_large');
    }
    if (!input) return fail(400, 'bad_request');
    const { matchId, slot } = input;

    let body;
    try {
        const response = await fetch(`https://api.deadlock-api.com/v1/matches/${matchId}/metadata`, {
            redirect: 'error', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(12_000)
        });
        if (response.status === 404) return fail(404, 'not_found');
        if (response.status !== 200) return fail(502, 'upstream');
        body = modelInput(JSON.parse(await boundedText(response, 4 * 1024 * 1024)), matchId, slot);
        if (!body) return fail(404, 'not_found');
        if (encoder.encode(body).byteLength > MAX_INPUT_BYTES) return fail(413, 'too_large');
    } catch (error) {
        return error instanceof TooLarge ? fail(413, 'too_large') : fail(502, 'upstream');
    }

    // A failed or ambiguous reservation never authorizes a provider call. No refunds.
    let result;
    try { result = await reserve(env, address, matchId, slot); } catch { return fail(503, 'unavailable'); }
    if (result?.ok !== true) {
        if (result?.ok !== false || !['daily', 'monthly', 'duplicate', 'busy'].includes(result.reason) ||
            !positive(result.retryAfter)) return fail(503, 'unavailable');
        headers.set('Retry-After', String(result.retryAfter));
        headers.set('Access-Control-Expose-Headers', 'Retry-After');
        return fail(429, result.reason);
    }
    try {
        const answer = await askClaude(body, env);
        if (answer) return Response.json(answer, { headers });
    } catch { /* Never return or log provider details. */ }
    return fail(502, 'upstream');
}

export default { fetch: handle };

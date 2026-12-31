/** Server-funded match reviews (/review) and questions for the coach (/ask). No browser keys, SDK retries or fallback models. */
import heroes from '../public/data/heroes.json' with { type: 'json' };
import items from '../public/data/items.json' with { type: 'json' };
import ranks from '../public/data/ranks.json' with { type: 'json' };
import abilityRows from '../public/data/abilities.json' with { type: 'json' };
import { normalizeMeta } from '../public/js/lib/match.js';
import { buildDossier } from '../public/js/lib/dossier.js';
import { normalizeHistory } from '../public/js/lib/history.js';
import { buildReplay } from '../public/js/lib/replay.js';
import { earlier, gradeMatch, isStandard } from '../public/js/lib/tiers.js';
import { matchRecord, sceneOf } from './record.mjs';
import { readReview, reviewFacts, reviewRequest } from './review.mjs';
import { answerQuestion, MAX_QUESTION_BYTES, parseQuestion } from './ask.mjs';
import { capOf, HOLD, HOLD_QUESTION } from './budget.mjs';
export { Budget } from './budget.mjs';

const MODEL = 'claude-sonnet-5-6';
/** Micro-dollars per token. */
const PRICE = { input: 2, output: 10 };
/** Of the whole request. The hold in budget.mjs counts on it. Less important parts of the match record make room when it gets longer. */
const MAX_INPUT_BYTES = 20_000;
/** Includes the tokens the model thinks with. */
const MAX_OUTPUT_TOKENS = 3000;
/** A second answer is only asked for when the first one fails the check of its numbers and names. */
const ATTEMPTS = 2;
const API = 'https://api.deadlock-api.com/v1';
/** A Worker sends no name of its own, and the API's firewall refuses players and their matches to clients without one. */
const CLIENT = { 'User-Agent': 'deadlock-stats-coach/1.0' };
const encoder = new TextEncoder();
const byHero = new Map(heroes.map((hero) => [hero.id, hero]));
const byItem = new Map(items.map((item) => [item.id, item]));
const abilities = new Map(abilityRows.map((ability) => [ability.id, ability.text]));
const names = [...new Set([...heroes, ...items].map((row) => row.name).concat(heroes.flatMap((hero) => (hero.abilities ?? []).map((a) => a.name))))]
    .filter(Boolean).sort((a, b) => b.length - a.length);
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
    return env.SITE_AI_ENABLED === 'true' && env.PROVIDER_LIMIT_VERIFIED === '50' && capOf(env) > 0 &&
        /^\d{4}-\d\d-\d\d$/.test(env.BUDGET_ENDS) && Date.now() < Date.parse(env.BUDGET_ENDS) &&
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

/** The budget as this visitor sees it, for one review, or for a question when there is none. Only keyed digests reach it. */
async function budgetFor(env, address, review) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(env.CLIENT_SALT), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    async function digest(label) {
        const bytes = await crypto.subtle.sign('HMAC', key, encoder.encode(label));
        return Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('');
    }
    const budget = env.BUDGET.get(env.BUDGET.idFromName('site-v1'));
    const ids = review ? [await digest(`client:${address}`), await digest(`review:${review.matchId}:${review.slot}`)] : [await digest(`asker:${address}`), await digest(`question:${crypto.randomUUID()}`)];
    const kind = review ? [] : ['question'];
    return { reserve: () => budget.reserve(...ids, ...kind), settle: (cost) => budget.settle(...ids, cost, ...kind) };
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
    // Only two numeric members. Reject duplicate keys before JSON.parse discards them.
    if (text.split(':').length !== 3) return null;
    const value = JSON.parse(text);
    if (!value || !Object.hasOwn(value, 'matchId') || !Object.hasOwn(value, 'slot')) return null;
    const { matchId, slot } = value;
    if (!positive(matchId) || matchId > 999_999_999_999 || !isSlot(slot)) return null;
    return { matchId, slot };
}

/** Public JSON from the community API, [] when it knows of nothing, or null when it failed. Never throws, for data an answer can do without. */
async function optional(path, limit, signal = AbortSignal.timeout(8_000)) {
    try {
        const response = await fetch(API + path, { headers: CLIENT, redirect: 'error', cache: 'no-store', credentials: 'omit', signal });
        if (response.status === 404) return [];
        return response.status === 200 ? JSON.parse(await boundedText(response, limit)) : null;
    } catch { return null; }
}

/** The same letters as on the match page: this match against the player's own last ones on the hero. */
async function ownGame(match, slot) {
    const p = match.players.find((o) => o.slot === slot);
    if (!p || !positive(p.accountId) || !isStandard(match)) return null;
    const rows = await optional(`/players/${p.accountId}/match-history`, 12 * 1024 * 1024);
    // A history that does not hold this match is not complete enough to say anything about earlier ones.
    if (!Array.isArray(rows) || !rows.some((row) => row?.match_id === match.matchId)) return null;
    let past = earlier(normalizeHistory(rows), { heroId: p.heroId, matchId: match.matchId, startMs: match.startMs });
    if (past.length) {
        const query = new URLSearchParams({ account_ids: p.accountId, match_ids: past.map((m) => m.matchId).sort((a, b) => a - b).join(','), only_filtered_players: 'true', include_player_final_stats: 'true', limit: past.length });
        const found = await optional(`/matches/metadata?${query}`, 4 * 1024 * 1024);
        const stats = new Map((Array.isArray(found) ? found : []).map((row) => [row.match_id, row.players?.find((o) => o.account_id === p.accountId)?.final_stats]));
        past = past.map((m) => ({ ...m, damage: stats.get(m.matchId)?.player_damage, objective: stats.get(m.matchId)?.boss_damage }));
    }
    return { past, grades: gradeMatch({ ...p, damage: p.heroDamage, objective: p.objectiveDamage, durationS: match.durationS }, past) };
}

async function modelInput(raw, matchId, slot) {
    const info = raw?.match_info;
    if (!info || info.match_id !== matchId || !positive(info.start_time) || !positive(info.duration_s) ||
        ![0, 1].includes(info.winning_team) || !Array.isArray(info.players) || info.players.length > 12) return null;
    const roster = new Set(info.players.map((p) => p.player_slot));
    if (roster.size !== info.players.length || ![...roster].every(isSlot) || !roster.has(slot)) return null;
    if (![0, 1].every((team) => info.players.some((p) => p.team === team))) return null;

    const match = normalizeMeta(raw);
    if (!match.bans.every(positive) || match.objectives.some((o) => ![0, 1].includes(o.team)) ||
        match.rounds?.some((r) => ![0, 1].includes(r.winner))) return null;
    const own = await ownGame(match, slot).catch(() => null);
    // Only bundled game labels may contribute text. Do not request profiles or avatars.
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
        // When each death was over. Without the time, the player counts as back at once.
        const away = new Map((info.players.find((o) => o.player_slot === p.slot).death_details ?? []).map((d) => [d?.game_time_s, d?.death_duration_s]));
        p.deathLog = p.deathLog.map((d) => ({ ...d, back: d.at + (positive(away.get(d.at)) ? away.get(d.at) : 0) }));
    }
    const scene = sceneOf(dossier.players, dossier.players.find((p) => p.focus), positions(info), isStandard(match));
    const review = reviewFacts(dossier, { own, abilities, scene, record: matchRecord(dossier, { info, scene }) });
    if (!review) return null;
    let body;
    for (let least = 0; least <= 10; least++) {
        const { system, messages, format } = reviewRequest(review, least);
        body = JSON.stringify({ model: MODEL, max_tokens: MAX_OUTPUT_TOKENS, system, messages, output_config: { effort: 'medium', format } });
        if (encoder.encode(body).byteLength <= MAX_INPUT_BYTES) break;
    }
    return { review, body };
}

/** Everybody's place at every second, or null. A review can do without. */
function positions(info) {
    try { return buildReplay(info); } catch { return null; }
}

/** The text of one answer, '' when it did not follow the form, or null when it stopped early. Throws when the provider failed. spend(cost) hears what it cost, or hold when that is not known. */
async function askClaude(body, env, signal, spend, hold) {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', redirect: 'error', credentials: 'omit', signal,
        headers: { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01', 'x-api-key': env.ANTHROPIC_API_KEY },
        body
    });
    // An error of the provider is not billed.
    if (response.status !== 200) {
        spend(0);
        throw new Error('upstream');
    }
    const answer = JSON.parse(await boundedText(response, 131_072));
    const { input_tokens: read, output_tokens: written } = answer.usage ?? {};
    spend([read, written].every((n) => Number.isSafeInteger(n) && n >= 0) ? read * PRICE.input + written * PRICE.output : hold);
    if (answer.model === MODEL && answer.stop_reason === 'schema_enforcement_failed') return '';
    if (answer.model !== MODEL || answer.stop_reason !== 'end_turn' || !Array.isArray(answer.content)) return null;
    const blocks = answer.content.filter((block) => block.type !== 'thinking' && block.type !== 'redacted_thinking');
    return blocks.length && blocks.every((block) => block.type === 'text' && typeof block.text === 'string') ? blocks.map((block) => block.text).join('') : null;
}

async function checkedReview({ review: facts, body }, env, settle) {
    const signal = AbortSignal.timeout(40_000);
    let cost = 0, heard = 0, asked = 0;
    try {
        for (; asked < ATTEMPTS;) {
            asked++;
            const answer = await askClaude(body, env, signal, (more) => { cost += more; heard++; }, HOLD);
            if (answer === null) return null;
            const { review } = readReview(answer, facts, names);
            const text = JSON.stringify(review);
            if (review && !text.includes(env.ANTHROPIC_API_KEY) && !text.includes(env.CLIENT_SALT)) return { review, model: MODEL };
        }
        return null;
    } finally {
        // Without an answer the price is unknown, so the hold stays.
        if (heard === asked) await settle(Math.min(HOLD, cost)).catch(() => {});
    }
}

/** An answer for the page, or null when Claude gave none that can be shown. */
async function checkedAnswer(turns, env, settle) {
    const signal = AbortSignal.timeout(100_000);
    let cost = 0, heard = 0, asked = 0;
    const ask = (question) => {
        asked++;
        return askClaude(JSON.stringify({ model: MODEL, ...question }), env, signal, (more) => { cost += more; heard++; }, HOLD_QUESTION);
    };
    try {
        const answer = await answerQuestion(turns, { ask, get: optional });
        const text = JSON.stringify(answer);
        return text.includes(env.ANTHROPIC_API_KEY) || text.includes(env.CLIENT_SALT) ? null : answer;
    } finally {
        if (heard === asked) await settle(Math.min(HOLD_QUESTION, cost)).catch(() => {});
    }
}

async function handle(request, env) {
    const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' });
    const fail = (status, error) => Response.json({ error }, { status, headers });
    const url = new URL(request.url);
    const asking = url.href === url.origin + '/ask';
    if (url.protocol !== 'https:' || (!asking && url.href !== url.origin + '/review')) return fail(404, 'not_found');
    // One address of the site, or a few with a space between them.
    const origins = String(env.ALLOWED_ORIGIN ?? '').split(' '), origin = request.headers.get('Origin');
    if (!origins.every(allowedOrigin)) return fail(503, 'unavailable');
    if (!origins.includes(origin)) return fail(403, 'forbidden');
    headers.set('Access-Control-Allow-Origin', origin);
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
        input = asking ? parseQuestion(await boundedText(request, MAX_QUESTION_BYTES)) : parseRequest(await boundedText(request, 128));
    } catch (error) {
        if (error instanceof TooLarge) return fail(413, 'too_large');
    }
    if (!input) return fail(400, 'bad_request');
    const { matchId, slot } = input;

    let prepared;
    if (!asking) {
        try {
            const response = await fetch(`${API}/matches/${matchId}/metadata`, {
                headers: CLIENT, redirect: 'error', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(12_000)
            });
            if (response.status === 404) return fail(404, 'not_found');
            if (response.status !== 200) return fail(502, 'upstream');
            prepared = await modelInput(JSON.parse(await boundedText(response, 4 * 1024 * 1024)), matchId, slot);
            if (!prepared) return fail(404, 'not_found');
            if (encoder.encode(prepared.body).byteLength > MAX_INPUT_BYTES) return fail(413, 'too_large');
        } catch (error) {
            return error instanceof TooLarge ? fail(413, 'too_large') : fail(502, 'upstream');
        }
    }

    // A failed or ambiguous reservation never authorizes a provider call. No refunds.
    let result, budget;
    try {
        budget = await budgetFor(env, address, asking ? null : input);
        result = await budget.reserve();
    } catch { return fail(503, 'unavailable'); }
    if (result?.ok !== true) {
        if (result?.ok !== false || !['daily', 'today', 'spent', 'duplicate', 'busy'].includes(result.reason) ||
            !positive(result.retryAfter)) return fail(503, 'unavailable');
        headers.set('Retry-After', String(result.retryAfter));
        headers.set('Access-Control-Expose-Headers', 'Retry-After');
        return fail(429, result.reason);
    }
    try {
        if (asking) {
            const answer = await checkedAnswer(input, env, budget.settle);
            if (answer) return Response.json({ answer, left: result.left }, { headers });
            if (input.some((turn) => turn.images.length)) return fail(422, 'unreadable');
            return fail(502, 'upstream');
        }
        const answer = await checkedReview(prepared, env, budget.settle);
        if (answer) return Response.json(answer, { headers });
    } catch { /* Never return or log provider details. */ }
    return fail(502, 'upstream');
}

export default { fetch: handle };

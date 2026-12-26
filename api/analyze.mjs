/**
 * Retired Vercel route. Never reuse the Worker operator settings here.
 * The former implementation remains available to the offline regression suite.
 *   /api/analyze?status=1                      -> { available, model }
 *   /api/analyze?match_id=1&account_id=2       -> { text, model }   account_id is optional
 *
 * The caller can only name a match and one of its players. The data, the prompt and the
 * model are chosen here, so the key cannot be used for anything but match reviews.
 *
 * What keeps the bill down, strongest first: the spend limit set at the provider, which is the
 * only hard cap; the CDN, which answers repeats for a week; and the limits below. Those live in
 * memory and server instances do not share them, so they only slow down a single eager visitor.
 */
import { readFile } from 'node:fs/promises';
import Anthropic from '@anthropic-ai/sdk';
import { claudeOptions, DEFAULT_CLAUDE_MODEL, FALLBACK_BETA, MAX_TOKENS } from '../public/js/ai/claude.js';
import { buildAnalysisPrompt } from '../public/js/ai/prompt.js';
import { getMatch } from '../public/js/core/deadlock.js';
import { gatherMatch } from '../public/js/core/gather.js';

const ID = /^[1-9]\d{0,11}$/;
const WEEK_S = 7 * 24 * 60 * 60;
/** The function is stopped after 60 s (vercel.json); this leaves time to answer properly first. */
const DEADLINE_MS = 54_000;
/** Longest wait for names, ranks and hero numbers. The review is written without the parts that are late. */
const GATHER_MS = 18_000;
const WINDOW_MS = 10 * 60 * 1000;
const REVIEWS_PER_WINDOW = 5;
const MAX_ACTIVE = 4;
const KEPT_REVIEWS = 50;

const recent = new Map(); // ip -> times of its latest reviews
const reviews = new Map(); // "match:account" -> promise; joins identical requests and keeps the latest answers
let active = 0;
let gameData;

class Refusal extends Error {
    constructor(status, message, retryAfterS) {
        super(message);
        this.status = status;
        this.retryAfterS = retryAfterS;
    }
}

function loadGameData() {
    gameData ??= (async () => {
        const read = async (name) => JSON.parse(await readFile(new URL(`../public/data/${name}.json`, import.meta.url), 'utf8'));
        const [heroRows, itemRows, ranks, abilityRows] = await Promise.all(['heroes', 'items', 'ranks', 'abilities'].map(read));
        const heroes = new Map(heroRows.map((h) => [h.id, h]));
        const items = new Map(itemRows.map((i) => [i.id, i]));
        return {
            abilities: new Map(abilityRows.map((a) => [a.id, a.text])),
            lookup: {
                hero: (id) => heroes.get(id) ?? { id, name: `Hero ${id}`, abilities: [] },
                item: (id) => items.get(id),
                rank: (badge) => {
                    const tier = ranks.find((r) => r.tier === Math.floor(badge / 10));
                    return tier && { name: `${tier.name} ${badge % 10}` };
                }
            }
        };
    })().catch((error) => { gameData = undefined; throw error; });
    return gameData;
}

/** Browsers say where a request comes from. Tools can leave it out, which the limits below have to handle. */
function fromAnotherSite(headers) {
    const site = headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') return true;
    if (!headers.origin) return false;
    try { return new URL(headers.origin).host !== (headers['x-forwarded-host'] ?? headers.host); } catch { return true; }
}

/** Vercel overwrites these headers, so a visitor cannot choose them. */
function visitorIp(req) {
    return req.headers['x-real-ip'] ?? req.headers['x-forwarded-for']?.split(',')[0].trim() ?? req.socket?.remoteAddress ?? 'unknown';
}

function countVisit(ip, now = Date.now()) {
    for (const [key, times] of recent) {
        if (now - times.at(-1) > WINDOW_MS) recent.delete(key);
    }
    const times = (recent.get(ip) ?? []).filter((at) => now - at < WINDOW_MS);
    if (times.length >= REVIEWS_PER_WINDOW) {
        const waitS = Math.ceil((WINDOW_MS - (now - times[0])) / 1000);
        throw new Refusal(429, `You have asked for ${REVIEWS_PER_WINDOW} reviews in a few minutes. Try again in ${Math.ceil(waitS / 60)} min, or use your own key.`, waitS);
    }
    recent.set(ip, [...times, now]);
}

const after = (ms, value) => new Promise((resolve) => setTimeout(resolve, ms, value).unref());
const LATE = Symbol('late');

async function gather(matchId, accountId, lookup) {
    const match = await Promise.race([getMatch(matchId), after(GATHER_MS, LATE)]).catch((error) => {
        // Anything but a failed request means the record exists and has no players in it yet.
        throw error.name === 'ApiError' ? error : new Refusal(404, 'There is no player data for this match yet.');
    });
    if (match === LATE) throw new Refusal(504, 'The match data took too long to load. Try again in a moment.');
    if (accountId && !match.data.players.some((p) => p.accountId === accountId)) throw new Refusal(400, 'That player was not in this match.');

    let partial;
    const work = gatherMatch(matchId, { lookup, focusId: accountId, onPartial: (dossier) => { partial = dossier; } });
    const done = await Promise.race([work, after(GATHER_MS, LATE)]);
    return done === LATE ? partial : done.dossier;
}

async function writeReview(matchId, accountId) {
    const startedAt = Date.now();
    const { lookup, abilities } = await loadGameData();
    const { system, user } = buildAnalysisPrompt(await gather(matchId, accountId, lookup), { abilities });

    const model = process.env.ANTHROPIC_MODEL || DEFAULT_CLAUDE_MODEL;
    // Low effort, unlike the browser's medium: thinking time is hard to predict, and the
    // answer has to be finished within the time left after collecting the data.
    const options = claudeOptions(model, 'low');
    const left = DEADLINE_MS - (Date.now() - startedAt);
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: left });
    const message = await client.beta.messages.stream(
        { model, max_tokens: MAX_TOKENS, system, messages: [{ role: 'user', content: user }], ...options, ...(options.fallbacks ? { betas: [FALLBACK_BETA] } : {}) },
        { signal: AbortSignal.timeout(left) }
    ).finalMessage();

    const text = message.content.filter((block) => block.type === 'text').map((block) => block.text).join('').trim();
    if (message.stop_reason === 'refusal') throw new Refusal(502, 'The model declined to review this match.');
    if (message.stop_reason !== 'end_turn' || !text) throw new Refusal(502, 'The model did not finish the review. Try again.');
    return { text, model: message.model };
}

/** One review per match and player, however many people ask for it at once. */
function review(matchId, accountId, ip) {
    const key = `${matchId}:${accountId ?? ''}`;
    if (reviews.has(key)) return reviews.get(key);
    if (active >= MAX_ACTIVE) throw new Refusal(503, 'Several reviews are being written right now. Try again in a minute.', 60);
    countVisit(ip);
    active += 1;
    const work = writeReview(matchId, accountId).finally(() => { active -= 1; });
    reviews.set(key, work);
    work.then(
        () => { if (reviews.size > KEPT_REVIEWS) reviews.delete(reviews.keys().next().value); },
        () => reviews.delete(key)
    );
    return work;
}

/** What the visitor is told. Provider messages can hold account details, so they are not passed on. */
function describe(error) {
    if (error instanceof Refusal) return error;
    if (error.name === 'ApiError') {
        if (error.kind === 'missing') return new Refusal(404, 'There is no data for this match.');
        return new Refusal(error.kind === 'timeout' ? 504 : 502, 'The match data did not load. Try again in a moment.');
    }
    if (error instanceof Anthropic.APIUserAbortError || error instanceof Anthropic.APIConnectionTimeoutError) {
        return new Refusal(504, 'The review took too long. Try again, or use your own key, which has no time limit.');
    }
    if (error instanceof Anthropic.RateLimitError || error.status === 529) return new Refusal(503, 'The AI service is busy. Try again in a minute.', 60);
    return new Refusal(502, 'The AI service did not answer. Try again later, or use your own key.');
}

/** Old clients can check availability. No request can start a paid review here. */
export default function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'GET' && req.query?.status === '1') return res.status(200).json({ available: false, model: null });
    return res.status(410).json({ error: 'This review endpoint has been retired.' });
}

/** Archived behaviour, exercised only with simulated services in tests/unit/ai.test.mjs. */
export async function legacyReview(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return res.status(405).json({ error: 'Method not allowed' });
    }
    if (fromAnotherSite(req.headers)) return res.status(403).json({ error: 'Reviews can only be requested from this site.' });

    const { status, match_id: matchId, account_id: accountId, ...unknown } = req.query;
    // Unknown parameters are refused because each new address would get past the CDN and be paid for again.
    if (Object.keys(unknown).length) return res.status(400).json({ error: 'Pass match_id and, if you like, account_id. Nothing else.' });

    // A key inherited from another deployment must never enable spending by itself.
    const available = process.env.SITE_AI_ENABLED === 'true' && Boolean(process.env.ANTHROPIC_API_KEY?.trim());
    if (status === '1' && !matchId && !accountId) {
        res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
        return res.status(200).json({ available, model: available ? process.env.ANTHROPIC_MODEL || DEFAULT_CLAUDE_MODEL : null });
    }
    if (status !== undefined || !ID.test(matchId) || (accountId !== undefined && !ID.test(accountId))) {
        return res.status(400).json({ error: 'match_id and account_id must be whole numbers.' });
    }
    if (!available) return res.status(503).json({ error: 'This site does not provide a key for reviews. Add your own key in settings.' });

    try {
        const result = await review(Number(matchId), accountId ? Number(accountId) : null, visitorIp(req));
        res.setHeader('Cache-Control', `public, s-maxage=${WEEK_S}`);
        return res.status(200).json(result);
    } catch (error) {
        const { status: code, message, retryAfterS } = describe(error);
        if (code >= 500) console.error('Review failed:', error.name, error.status ?? '');
        if (retryAfterS) res.setHeader('Retry-After', String(retryAfterS));
        return res.status(code).json({ error: message });
    }
}

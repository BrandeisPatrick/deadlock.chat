import { DurableObject } from 'cloudflare:workers';

/** All money is counted in whole micro-dollars. */
const USD = 1_000_000;
/** The most this site may ever spend before its owner decides again. A lower BUDGET_USD is allowed, a higher one is not. */
const MOST_USD = 50;
/** One busy day cannot use up the budget. */
const DAY_SHARE = 1 / 20;
/**
 * Held for a review before it is asked for, at $2 per million tokens in and $10 out:
 *   the request   20,000 bytes at most (coach.mjs), at two bytes a token or more           = 10,000 in  = 20,000 micro-dollars
 *   the answer    3,000 tokens at most, thinking included                                               = 30,000 micro-dollars
 * That is 50,000, at most twice.
 */
export const HOLD = 100_000;
/**
 * Held for a question (ask.mjs), at $2 per million tokens in and $10 out:
 *   pictures      3 of at most 4,784 tokens                                                = 14,352 in
 *   conversation  8,000 bytes, a token has at least one                                    =  8,000 in
 *   the rest      2,000 to read (prompt and form), 12,500 to answer (the same, 8,500 with all facts, and the 4,000 of the reading)
 *   reading       14,352 + 8,000 + 2,000 = 24,352 in, 4,000 out                            =  88,704 micro-dollars
 *   answering     14,352 + 8,000 + 12,500 = 34,852 in, 8,000 out = 149,704, at most twice  = 299,408 micro-dollars
 * That is 388,112. What Claude thinks counts as out, so the limits on tokens hold for it too.
 */
export const HOLD_QUESTION = 400_000;
const MAX_RECORDS = 600;
const DAY = 86_400_000;
const MINUTE = 60_000;
/** What one visitor may do. Questions have a digest of their own per visitor, so neither kind counts against the other. */
const KINDS = {
    review: { hold: HOLD, daily: 3, gap: MINUTE, once: true },
    question: { hold: HOLD_QUESTION, daily: 30, gap: 10_000, once: false }
};
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const amount = value => Number.isSafeInteger(value) && value >= 0;
const unavailable = () => ({ ok: false, reason: 'busy', retryAfter: 60 });

/** The cap in micro-dollars, or 0 when the setting is missing or wrong. */
export function capOf(env) {
    const usd = /^\d{1,2}(?:\.\d{1,2})?$/.test(env?.BUDGET_USD) ? Number(env.BUDGET_USD) : 0;
    return usd <= MOST_USD ? Math.round(usd * USD) : 0;
}

// One SQLite-backed Durable Object for the whole site. Use its transactional
// KV interface so the total and both kinds of limits share one commit.
// 'ledger' is { total, rows }: total is everything spent or held since the start and never resets.
// A row is [time, visitor, review or question, micro-dollars] and is kept for a day.
export class Budget extends DurableObject {
    async change(work) {
        const decision = await this.ctx.storage.transaction(async tx => {
            const saved = await tx.get('ledger');
            const ledger = saved === undefined ? { total: 0, rows: [] } : saved;
            const now = Date.now();
            if (!amount(ledger?.total) || !Array.isArray(ledger.rows) || ledger.rows.length > MAX_RECORDS || !(now >= 0) ||
                !ledger.rows.every(row => Array.isArray(row) && row.length === 4 && amount(row[0]) && row[0] <= now && digest(row[1]) && digest(row[2]) && amount(row[3]))) return unavailable();
            return work(ledger, now, next => tx.put('ledger', next));
        });
        if (decision.ok) await this.ctx.storage.sync();
        return decision;
    }

    /** Holds the price of one review or question, or says why not. The hold stays when nothing is heard of it again. */
    async reserve(clientId, key, kind = 'review') {
        const cap = capOf(this.env);
        if (!digest(clientId) || !digest(key) || !Object.hasOwn(KINDS, kind) || !cap) return unavailable();
        const { hold, daily, gap, once } = KINDS[kind];
        try {
            return await this.change(async ({ total, rows }, now, save) => {
                const day = Math.floor(now / DAY) * DAY;
                const keep = rows.filter(([at]) => at + DAY > now || at >= day);
                let next = now, reason;
                const limit = (until, cause) => { if (until > next) { next = until; reason = cause; } };
                const mine = keep.filter(row => row[1] === clientId);
                for (const [at, , seen] of mine) {
                    limit(at + gap, 'busy');
                    if (once && seen === key) limit(at + DAY, 'duplicate');
                }
                const today = keep.filter(([at]) => at >= day);
                const used = mine.filter(([at]) => at >= day).length;
                if (used >= daily) limit(day + DAY, 'daily');
                if (today.reduce((sum, row) => sum + row[3], 0) + hold > Math.max(hold, cap * DAY_SHARE)) limit(day + DAY, 'today');
                if (total + hold > cap) return { ok: false, reason: 'spent', retryAfter: 86_400 };
                if (reason) return { ok: false, reason, retryAfter: Math.ceil((next - now) / 1000) };
                if (keep.length >= MAX_RECORDS) return unavailable();
                await save({ total: total + hold, rows: [...keep, [now, clientId, key, hold]] });
                return kind === 'question' ? { ok: true, left: daily - used - 1 } : { ok: true };
            });
        } catch {
            // Never substitute an in-memory allowance if persistence fails.
            return unavailable();
        }
    }

    /** Replaces the hold by what the review or question really cost. */
    async settle(clientId, key, cost, kind = 'review') {
        if (!digest(clientId) || !digest(key) || !Object.hasOwn(KINDS, kind) || !amount(cost)) return unavailable();
        const { hold } = KINDS[kind];
        try {
            return await this.change(async ({ total, rows }, now, save) => {
                const at = rows.findLastIndex(row => row[1] === clientId && row[2] === key && row[3] === hold);
                if (at < 0) return unavailable();
                await save({ total: total - hold + cost, rows: rows.with(at, [...rows[at].slice(0, 3), cost]) });
                return { ok: true };
            });
        } catch { return unavailable(); }
    }
}

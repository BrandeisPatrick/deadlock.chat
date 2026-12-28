import { DurableObject } from 'cloudflare:workers';

/** All money is counted in whole micro-dollars. */
const USD = 1_000_000;
/** The most this site may ever spend before its owner decides again. A lower BUDGET_USD is allowed, a higher one is not. */
const MOST_USD = 50;
/** One busy day cannot use up the budget. */
const DAY_SHARE = 1 / 20;
/** Held for a review before it is asked for: more than two answers at full length can cost. */
export const HOLD = 100_000;
const VISITOR_DAILY = 3;
const MAX_RECORDS = 600;
const DAY = 86_400_000;
const MINUTE = 60_000;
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
// A row is [time, visitor, review, micro-dollars] and is kept for a day.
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

    /** Holds the price of one review, or says why not. The hold stays when nothing is heard of it again. */
    async reserve(clientId, reviewKey) {
        const cap = capOf(this.env);
        if (!digest(clientId) || !digest(reviewKey) || !cap) return unavailable();
        try {
            return await this.change(async ({ total, rows }, now, save) => {
                const day = Math.floor(now / DAY) * DAY;
                const keep = rows.filter(([at]) => at + DAY > now || at >= day);
                let next = now, reason;
                const limit = (until, cause) => { if (until > next) { next = until; reason = cause; } };
                const mine = keep.filter(row => row[1] === clientId);
                for (const [at, , review] of mine) {
                    limit(at + MINUTE, 'busy');
                    if (review === reviewKey) limit(at + DAY, 'duplicate');
                }
                const today = keep.filter(([at]) => at >= day);
                if (mine.filter(([at]) => at >= day).length >= VISITOR_DAILY) limit(day + DAY, 'daily');
                if (today.reduce((sum, row) => sum + row[3], 0) + HOLD > Math.max(HOLD, cap * DAY_SHARE)) limit(day + DAY, 'today');
                if (total + HOLD > cap) return { ok: false, reason: 'spent', retryAfter: 86_400 };
                if (reason) return { ok: false, reason, retryAfter: Math.ceil((next - now) / 1000) };
                if (keep.length >= MAX_RECORDS) return unavailable();
                await save({ total: total + HOLD, rows: [...keep, [now, clientId, reviewKey, HOLD]] });
                return { ok: true };
            });
        } catch {
            // Never substitute an in-memory allowance if persistence fails.
            return unavailable();
        }
    }

    /** Replaces the hold by what the review really cost. */
    async settle(clientId, reviewKey, cost) {
        if (!digest(clientId) || !digest(reviewKey) || !amount(cost)) return unavailable();
        try {
            return await this.change(async ({ total, rows }, now, save) => {
                const at = rows.findLastIndex(row => row[1] === clientId && row[2] === reviewKey && row[3] === HOLD);
                if (at < 0) return unavailable();
                await save({ total: total - HOLD + cost, rows: rows.with(at, [...rows[at].slice(0, 3), cost]) });
                return { ok: true };
            });
        } catch { return unavailable(); }
    }
}

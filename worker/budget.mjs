import { DurableObject } from 'cloudflare:workers';

const MONTH_CENTS = 2500;
const REVIEW_CENTS = 10;
const MAX_RECORDS = 2 * MONTH_CENTS / REVIEW_CENTS;
const DAY = 86_400_000;
const MINUTE = 60_000;
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const unavailable = () => ({ ok: false, reason: 'busy', retryAfter: 60 });

// One SQLite-backed Durable Object for the whole site. Use its transactional
// KV interface so the global spend and both client limits share one commit.
// A reservation is final even if the caller loses the reply or Claude fails.
export class Budget extends DurableObject {
    async reserve(clientId, reviewKey) {
        if (!digest(clientId) || !digest(reviewKey)) return unavailable();
        try {
            const storage = this.ctx.storage;
            const decision = await storage.transaction(async tx => {
                const saved = await tx.get('reservations');
                const records = saved === undefined ? [] : saved;
                // At a month boundary up to 250 prior-day reservations can overlap
                // 250 new reservations. Rejected requests never grow the log.
                if (!Array.isArray(records) || records.length > MAX_RECORDS || (saved !== undefined && !records.length)) return unavailable();

                const now = Date.now();
                const date = new Date(now);
                const month = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
                const nextMonth = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
                const day = Math.floor(now / DAY) * DAY;
                if (!Number.isFinite(month) || !Number.isFinite(nextMonth) || now < 0) return unavailable();

                let cents = 0, today = 0;
                let next = now, reason;
                function limit(until, cause) {
                    if (until > next) { next = until; reason = cause; }
                }
                const keep = [];
                for (const row of records) {
                    if (!Array.isArray(row) || row.length !== 3) return unavailable();
                    const [at, client, review] = row;
                    if (!Number.isSafeInteger(at) || at < 0 || at > now || !digest(client) || !digest(review)) return unavailable();
                    // The reservation is also the duplicate guard, including when
                    // a response is lost. Keep it until the UTC month ends or
                    // 24 hours have elapsed, whichever is later.
                    if (at >= month) cents += REVIEW_CENTS;
                    const expires = at >= month ? Math.max(nextMonth, at + DAY) : at + DAY;
                    if (expires <= now) continue;
                    keep.push(row);
                    if (client !== clientId) continue;
                    if (at >= day) today++;
                    limit(at + MINUTE, 'busy');
                    if (review === reviewKey) limit(expires, 'duplicate');
                }
                if (today >= 2) limit(day + DAY, 'daily');
                if (cents + REVIEW_CENTS > MONTH_CENTS) limit(nextMonth, 'monthly');
                if (reason) return { ok: false, reason, retryAfter: Math.ceil((next - now) / 1000) };

                if (keep.length >= MAX_RECORDS) return unavailable();
                keep.push([now, clientId, reviewKey]);
                await tx.put('reservations', keep);
                return { ok: true };
            });
            if (decision.ok) await storage.sync();
            return decision;
        } catch {
            // Never substitute an in-memory allowance if persistence fails.
            return unavailable();
        }
    }
}

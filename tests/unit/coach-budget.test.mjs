import assert from 'node:assert/strict';
import './cloudflare-runtime.mjs';
import test from 'node:test';
import { serialize } from 'node:v8';

const { Budget, HOLD, HOLD_QUESTION, capOf } = await import('../../worker/budget.mjs');

// Model optimistic transactions. If a competing writer committed while the
// callback was awaiting storage, discard the draft and run the callback again.
class Storage {
    data = new Map();
    conflicts = 0;
    check(step) {
        if (this.failure === step) throw new Error('Storage unavailable');
    }
    async transaction(work) {
        for (;;) {
            const snapshot = this.data;
            const draft = new Map();
            const result = await work({
                get: async key => {
                    this.check('read');
                    return structuredClone(snapshot.get(key));
                },
                put: async (key, value) => {
                    this.check('write');
                    draft.set(key, structuredClone(value));
                }
            });
            if (this.data !== snapshot) { this.conflicts++; continue; }
            this.check('commit');
            if (draft.size) this.data = new Map([...snapshot, ...draft]);
            return result;
        }
    }
    async sync() { this.check('sync'); }
}

const id = n => n.toString(16).padStart(64, '0');
const ok = { ok: true };
const denied = (reason, retryAfter) => ({ ok: false, reason, retryAfter });
function fixture(t, start = '2028-02-29T12:00:00Z', usd = '50') {
    let now = Date.parse(start);
    t.mock.method(Date, 'now', () => now);
    const storage = new Storage();
    const restart = (BUDGET_USD = usd) => new Budget({ storage }, { BUDGET_USD });
    return { budget: restart(), restart, storage, saved: () => storage.data.get('ledger'), advance: ms => { now += ms; } };
}

const DAY = 86_400_000;

test('the cap is at most 50 dollars, and a missing or wrong setting means no money at all', async t => {
    for (const [value, cap] of [['50', 50e6], ['0.25', 250_000], ['5', 5e6], ['50.01', 0], ['99', 0], ['500', 0], ['-1', 0], ['1e1', 0], ['', 0], [undefined, 0], [null, 0], ['no', 0]]) {
        assert.equal(capOf({ BUDGET_USD: value }), cap, String(value));
        if (!cap) assert.deepEqual(await fixture(t).restart(value ?? '').reserve(id(1), id(101)), denied('busy', 60));
    }
});

test('concurrent duplicates spend once, and visitors have limits of their own', async t => {
    const { budget, storage, saved, advance, restart } = fixture(t);
    const burst = await Promise.all(Array.from({ length: 16 }, () => budget.reserve(id(1), id(101))));
    assert.ok(storage.conflicts > 0);
    assert.equal(burst.filter(r => r.ok).length, 1);
    for (const r of burst.filter(r => !r.ok)) assert.deepEqual(r, denied('duplicate', 86_400));
    assert.deepEqual(await budget.reserve(id(2), id(101)), ok);
    advance(59_001);
    assert.deepEqual(await restart().reserve(id(1), id(102)), denied('busy', 1));
    advance(999);
    assert.deepEqual(await restart().reserve(id(1), id(102)), ok);
    assert.equal(saved().total, 3 * HOLD);
});

test('different matches racing for the same visitor cannot take a fourth daily slot', async t => {
    const { budget, storage, advance, restart } = fixture(t, '2028-04-10T23:50:00Z');
    for (const n of [101, 102]) {
        assert.deepEqual(await budget.reserve(id(1), id(n)), ok);
        advance(60_000);
    }
    const burst = await Promise.all(Array.from({ length: 16 }, (_, i) => budget.reserve(id(1), id(103 + i))));
    assert.ok(storage.conflicts > 0);
    assert.equal(burst.filter(r => r.ok).length, 1);
    for (const r of burst.filter(r => !r.ok)) assert.deepEqual(r, denied('daily', 480));
    advance(479_999);
    assert.deepEqual(await restart().reserve(id(1), id(200)), denied('daily', 1));
    advance(1);
    assert.deepEqual(await restart().reserve(id(1), id(200)), ok);
});

test('the same review stays blocked for 24 hours, also across midnight, and settling does not free it', async t => {
    const { budget, saved, advance, restart } = fixture(t, '2028-02-29T23:58:58Z');
    assert.deepEqual(await budget.reserve(id(1), id(101)), ok);
    assert.deepEqual(await budget.settle(id(1), id(101), 11_000), ok);
    advance(DAY - 1);
    assert.deepEqual(await restart().reserve(id(1), id(101)), denied('duplicate', 1));
    advance(1);
    assert.deepEqual(await restart().reserve(id(1), id(101)), ok);
    assert.equal(saved().total, 11_000 + HOLD);
});

test('a hold becomes the real price once, and stays in full when nothing is heard', async t => {
    const { budget, saved } = fixture(t);
    await budget.reserve(id(1), id(101));
    await budget.reserve(id(2), id(102));
    assert.equal(saved().total, 2 * HOLD);
    assert.deepEqual(await budget.settle(id(1), id(101), 12_345), ok);
    assert.equal(saved().total, 12_345 + HOLD);
    for (const args of [[id(1), id(101), 5], [id(3), id(101), 5], [id(2), id(102), -1], [id(2), id(102), 1.5], [id(2), id(102), NaN], [id(2), 'x', 5]]) assert.equal((await budget.settle(...args)).ok, false);
    assert.equal(saved().total, 12_345 + HOLD);
});

test('one day can use a twentieth of the budget, then reviews wait for the next UTC day', async t => {
    const { budget, storage, saved, advance, restart } = fixture(t, '2027-12-31T23:59:00Z');
    for (let i = 1; i <= 24; i++) assert.deepEqual(await budget.reserve(id(i), id(i)), ok);
    const burst = await Promise.all(Array.from({ length: 16 }, (_, i) => budget.reserve(id(100 + i), id(999))));
    assert.ok(storage.conflicts > 0);
    assert.equal(burst.filter(r => r.ok).length, 1);
    for (const r of burst.filter(r => !r.ok)) assert.deepEqual(r, denied('today', 60));
    assert.equal(saved().total, 2_500_000);
    // What was held but not spent is free again the same day.
    await budget.settle(id(1), id(1), 0);
    assert.deepEqual(await budget.reserve(id(200), id(200)), ok);
    advance(60_000);
    assert.deepEqual(await restart().reserve(id(201), id(201)), ok);
});

test('the total never passes the cap, never resets by itself, and grows only when the owner raises it', async t => {
    const { budget, storage, saved, advance, restart } = fixture(t, undefined, '0.25');
    assert.deepEqual(await budget.reserve(id(1), id(1)), ok);
    await budget.settle(id(1), id(1), 90_000);
    advance(DAY);
    const burst = await Promise.all(Array.from({ length: 16 }, (_, i) => budget.reserve(id(100 + i), id(999))));
    assert.ok(storage.conflicts > 0);
    assert.equal(burst.filter(r => r.ok).length, 1);
    for (const r of burst.filter(r => !r.ok)) assert.deepEqual(r, denied('spent', 86_400));
    assert.equal(saved().total, 190_000);
    advance(400 * DAY);
    assert.deepEqual(await restart().reserve(id(5), id(5)), denied('spent', 86_400));
    assert.equal(saved().total, 190_000);
    assert.deepEqual(await restart('0.40').reserve(id(5), id(5)), ok);
});

test('a month at full speed stops under 50 dollars with a small ledger', async t => {
    const { budget, storage, saved, advance } = fixture(t, '2028-01-01T00:00:00Z');
    let n = 0, reviews = 0, last;
    for (let day = 0; day < 40; day++) {
        for (;;) {
            n++;
            last = await budget.reserve(id(n), id(n));
            if (!last.ok) break;
            reviews++;
            await budget.settle(id(n), id(n), 11_000);
        }
        assert.ok(saved().total <= 50e6);
        assert.ok(serialize(storage.data.get('ledger')).byteLength < 128 * 1024);
        if (last.reason === 'spent') break;
        assert.equal(last.reason, 'today');
        advance(DAY);
    }
    assert.equal(last.reason, 'spent');
    assert.ok(reviews > 4500 && saved().total > 49.8e6);
});

test('no admission during a storage failure, no refund after an uncertain commit', async t => {
    const { budget, restart, storage } = fixture(t);
    const busy = denied('busy', 60);
    assert.deepEqual(await new Budget({}, { BUDGET_USD: '50' }).reserve(id(1), id(101)), busy);
    for (const step of ['read', 'write', 'commit']) {
        storage.failure = step;
        assert.deepEqual(await budget.reserve(id(1), id(101)), busy);
        assert.equal(storage.data.size, 0);
    }
    storage.failure = 'sync';
    assert.deepEqual(await budget.reserve(id(1), id(101)), busy);
    storage.failure = null;
    assert.deepEqual(await restart().reserve(id(1), id(101)), denied('duplicate', 86_400));
});

test('raw identifiers, broken storage records and a clock moving backwards fail closed', async t => {
    const { budget, storage, saved, advance } = fixture(t);
    const busy = denied('busy', 60);
    for (const bad of ['192.0.2.1', '159225071:7', 'a'.repeat(63), 'z'.repeat(64), null, [id(1)]]) {
        assert.deepEqual(await budget.reserve(bad, id(101)), busy);
        assert.deepEqual(await budget.reserve(id(1), bad), busy);
    }
    assert.equal(storage.data.size, 0);
    assert.deepEqual(await budget.reserve(id(1), id(101)), ok);
    advance(-DAY);
    assert.deepEqual(await budget.reserve(id(2), id(101)), busy);
    const row = [Date.now(), id(1), id(101), HOLD];
    for (const bad of [null, {}, [], { total: 0 }, { total: NaN, rows: [] }, { total: -1, rows: [] }, { total: 0, rows: [[]] }, { total: 0, rows: [row.with(0, NaN)] }, { total: 0, rows: [row.with(1, 'x')] }, { total: 0, rows: [row.with(3, -5)] }]) {
        storage.data.set('ledger', bad);
        assert.deepEqual(await budget.reserve(id(2), id(101)), busy);
        assert.deepEqual(await budget.settle(id(1), id(101), 5), busy);
        assert.equal(saved(), bad);
    }
});

test('questions have a hold and visitor limits of their own, and share the money with reviews', async t => {
    const { budget, saved, advance, restart } = fixture(t, '2028-02-12T00:00:00Z');
    const ask = (visitor, n) => budget.reserve(id(visitor), id(n), 'question');
    assert.deepEqual(await ask(1, 101), { ok: true, left: 29 });
    assert.deepEqual(saved(), { total: HOLD_QUESTION, rows: [[Date.now(), id(1), id(101), HOLD_QUESTION]] });
    assert.deepEqual(await ask(1, 102), denied('busy', 10));
    // A price only replaces a hold of its own kind.
    assert.equal((await budget.settle(id(1), id(101), 5)).ok, false);
    assert.deepEqual(await budget.settle(id(1), id(101), 40_000, 'question'), ok);
    assert.deepEqual(await budget.settle(id(1), id(101), 40_000, 'question'), denied('busy', 60));
    assert.equal(saved().total, 40_000);
    // The same question again is fine. The Worker gives reviews another visitor digest, here 2.
    advance(10_000);
    assert.deepEqual(await ask(1, 101), { ok: true, left: 28 });
    assert.deepEqual(await budget.reserve(id(2), id(201)), ok);
    assert.equal(saved().total, 40_000 + HOLD_QUESTION + HOLD);
    for (const kind of ['', 'reviews', 'toString', null, 5]) assert.deepEqual(await budget.reserve(id(3), id(301), kind), denied('busy', 60));
    // $5 in all: a day may use 25 cents, one question, and a review waits for the next day too.
    const small = restart('5');
    assert.equal((await small.reserve(id(4), id(401), 'question')).reason, 'today');
    advance(DAY);
    assert.equal((await small.reserve(id(4), id(401), 'question')).ok, true);
    assert.equal((await small.reserve(id(5), id(501))).reason, 'today');
    assert.equal((await restart('0.80').reserve(id(6), id(601), 'question')).reason, 'spent');
});

test('concurrent questions of one visitor get one place, and a ledger with only reviews is still read', async t => {
    const { budget, storage, saved } = fixture(t);
    storage.data.set('ledger', { total: 1_234_567, rows: [[Date.now() - 5_000, id(1), id(101), 12_000]] });
    const burst = await Promise.all(Array.from({ length: 8 }, (_, n) => budget.reserve(id(9), id(900 + n), 'question')));
    assert.equal(burst.filter(r => r.ok).length, 1);
    assert.deepEqual([saved().total, saved().rows.length], [1_234_567 + HOLD_QUESTION, 2]);
});

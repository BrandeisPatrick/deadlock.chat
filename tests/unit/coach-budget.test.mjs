import assert from 'node:assert/strict';
import './cloudflare-runtime.mjs';
import test from 'node:test';
import { serialize } from 'node:v8';

const { Budget } = await import('../../worker/budget.mjs');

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
function fixture(t, start = '2028-02-29T12:00:00Z') {
    let now = Date.parse(start);
    t.mock.method(Date, 'now', () => now);
    const storage = new Storage();
    const restart = () => new Budget({ storage }, {});
    return { budget: restart(), restart, storage, advance: ms => { now += ms; } };
}

test('concurrent duplicates spend once, with independent limits for a second visitor', async t => {
    const { budget, storage, advance, restart } = fixture(t);
    const burst = await Promise.all(Array.from({ length: 16 }, () => budget.reserve(id(1), id(101))));
    assert.ok(storage.conflicts > 0);
    assert.equal(burst.filter(r => r.ok).length, 1);
    for (const r of burst.filter(r => !r.ok)) assert.deepEqual(r, denied('duplicate', 86_400));
    assert.deepEqual(await budget.reserve(id(2), id(101)), ok);
    advance(59_001);
    assert.deepEqual(await restart().reserve(id(1), id(102)), denied('busy', 1));
    advance(999);
    assert.deepEqual(await restart().reserve(id(1), id(102)), ok);
    advance(600_000);
    assert.deepEqual(await budget.reserve(id(1), id(103)), denied('daily', 43_200 - 660));
    assert.equal(storage.data.get('reservations').length, 3);
});

test('different matches racing for the same client cannot take a third daily slot', async t => {
    const { budget, storage, advance, restart } = fixture(t, '2028-04-10T23:55:00Z');
    assert.deepEqual(await budget.reserve(id(1), id(101)), ok);
    advance(60_000);
    const burst = await Promise.all(Array.from({ length: 16 }, (_, i) => budget.reserve(id(1), id(102 + i))));
    assert.ok(storage.conflicts > 0);
    assert.equal(burst.filter(r => r.ok).length, 1);
    for (const r of burst.filter(r => !r.ok)) assert.deepEqual(r, denied('daily', 240));
    advance(239_999);
    assert.deepEqual(await restart().reserve(id(1), id(200)), denied('daily', 1));
    advance(1);
    assert.deepEqual(await restart().reserve(id(1), id(200)), ok);
});

test('a repeated match and slot stay blocked through the full UTC month, even after restart', async t => {
    const { budget, advance, restart, storage } = fixture(t, '2028-02-01T00:00:00Z');
    assert.deepEqual(await budget.reserve(id(1), id(101)), ok);
    advance(21 * 86_400_000);
    assert.deepEqual(await restart().reserve(id(1), id(101)), denied('duplicate', 8 * 86_400));
    advance(8 * 86_400_000 - 1);
    assert.deepEqual(await restart().reserve(id(1), id(101)), denied('duplicate', 1));
    advance(1);
    assert.deepEqual(await restart().reserve(id(1), id(101)), ok);
    assert.equal(storage.data.get('reservations').length, 1);
});

test('the same review stays blocked for at least 24 hours across a month reset, including leap day', async t => {
    const { budget, advance } = fixture(t, '2028-02-29T23:58:58Z');
    assert.deepEqual(await budget.reserve(id(1), id(101)), ok);
    advance(60_000);
    assert.deepEqual(await budget.reserve(id(1), id(102)), ok);
    advance(2_000);
    assert.deepEqual(await budget.reserve(id(1), id(103)), denied('busy', 58));
    assert.deepEqual(await budget.reserve(id(1), id(102)), denied('duplicate', 86_398));
    advance(86_337_999);
    assert.deepEqual(await budget.reserve(id(1), id(101)), denied('duplicate', 1));
    advance(1);
    assert.deepEqual(await budget.reserve(id(1), id(101)), ok);
    advance(60_000);
    assert.deepEqual(await budget.reserve(id(1), id(102)), ok);
    advance(86_400_000);
    assert.deepEqual(await budget.reserve(id(1), id(102)), denied('duplicate', 29 * 86_400 + 2));
});

test('only one concurrent caller gets the final ten cents, with a bounded log across UTC months', async t => {
    const { budget, advance, storage, restart } = fixture(t, '2027-12-31T23:59:59.500Z');
    for (let i = 1; i <= 249; i++) assert.deepEqual(await budget.reserve(id(i), id(i)), ok);
    const burst = await Promise.all(Array.from({ length: 16 }, (_, i) => budget.reserve(id(250 + i), id(999))));
    assert.ok(storage.conflicts > 0);
    assert.equal(burst.filter(r => r.ok).length, 1);
    for (const r of burst.filter(r => !r.ok)) assert.deepEqual(r, denied('monthly', 1));
    assert.deepEqual(await restart().reserve(id(300), id(1)), denied('monthly', 1));
    advance(500);
    for (let i = 301; i <= 550; i++) assert.deepEqual(await budget.reserve(id(i), id(i)), ok);
    assert.deepEqual(await restart().reserve(id(551), id(1)), denied('monthly', 31 * 86_400));
    assert.equal(storage.data.size, 1);
    assert.equal(storage.data.get('reservations').length, 500);
    assert.ok(serialize(storage.data.get('reservations')).byteLength < 128 * 1024);
    advance(31 * 86_400_000);
    assert.deepEqual(await restart().reserve(id(551), id(1)), ok);
    assert.equal(storage.data.get('reservations').length, 1);
});

test('no admission during a storage failure, no refund after an uncertain commit', async t => {
    const { budget, restart, storage } = fixture(t);
    const busy = denied('busy', 60);
    assert.deepEqual(await new Budget({}, {}).reserve(id(1), id(101)), busy);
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
    const { budget, storage, advance } = fixture(t);
    const busy = denied('busy', 60);
    for (const bad of ['192.0.2.1', '159225071:7', 'a'.repeat(63), 'z'.repeat(64), null, [id(1)]]) {
        assert.deepEqual(await budget.reserve(bad, id(101)), busy);
        assert.deepEqual(await budget.reserve(id(1), bad), busy);
    }
    assert.equal(storage.data.size, 0);
    assert.deepEqual(await budget.reserve(id(1), id(101)), ok);
    advance(-86_400_000);
    assert.deepEqual(await budget.reserve(id(2), id(101)), busy);
    for (const bad of [null, {}, [], [[]], [[NaN, id(1), id(101)]], [[Date.now(), 'invalid', id(101)]]]) {
        storage.data.set('reservations', bad);
        assert.deepEqual(await budget.reserve(id(2), id(101)), busy);
        assert.equal(storage.data.get('reservations'), bad);
    }
});

import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { ackCoverage, issueAck, matchRef, parseAckHeader, REF_LENGTH, setAckKeyForTests, verifyAck, type AckContext } from './duplicateAck.js';

const ctx: AckContext = { userId: 7, module: 'contacts', recordId: null };
const now = new Date('2026-12-04T10:00:00Z');

// A fixed key, set before the refs below are computed.
setAckKeyForTests(Buffer.alloc(32, 1));

describe('duplicate acknowledgement tokens', () => {
    after(() => setAckKeyForTests(null));

    const a = matchRef('contacts.mobile', 'contacts', 'c1', '+919811234567');
    const b = matchRef('contacts.mobile', 'leads', 'l1', '+919811234567');
    const c = matchRef('contacts.email', 'contacts', 'c2', 'a@x.in');

    it('gives each match a stable 22-character ref that hides the id', () => {
        assert.equal(a.length, REF_LENGTH);
        assert.equal(a, matchRef('contacts.mobile', 'contacts', 'c1', '+919811234567'));
        assert.notEqual(a, b);
        assert.ok(!a.includes('c1'));
    });

    it('round-trips the refs it covers', () => {
        const issued = issueAck(ctx, [a, b, a], now);
        assert.ok(issued);
        assert.equal(issued.expiresAt, '2026-12-04T10:15:00.000Z');
        assert.deepEqual([...(verifyAck(issued.token, ctx, now) ?? [])].sort(), [a, b].sort());
    });

    it('rejects a tampered, expired or foreign token', () => {
        const { token } = issueAck(ctx, [a], now)!;
        const [v, body, sig] = token.split('.');
        const forged = Buffer.from(Buffer.from(body, 'base64url').toString().replace('"u":7', '"u":8')).toString('base64url');
        assert.equal(verifyAck(`${v}.${forged}.${sig}`, { ...ctx, userId: 8 }, now), null);
        assert.equal(verifyAck(`${v}.${body}.${sig.slice(0, -2)}AA`, ctx, now), null);
        assert.equal(verifyAck(token, ctx, new Date(now.getTime() + 15 * 60_000)), null);
        assert.equal(verifyAck(token, { ...ctx, userId: 8 }, now), null);
        assert.equal(verifyAck(token, { ...ctx, module: 'leads' }, now), null);
        assert.equal(verifyAck(token, { ...ctx, recordId: 'c9' }, now), null);
        assert.equal(verifyAck('garbage', ctx, now), null);
    });

    it('covers only the refs it was issued for: a new match needs a new acknowledgement', () => {
        const { token } = issueAck(ctx, [a, b], now)!;
        const covered = ackCoverage([token], ctx, now);
        assert.ok(covered.has(a) && covered.has(b));
        assert.ok(!covered.has(c));
    });

    it('adds up several tokens (conversion: one for the organization, one for the contact)', () => {
        const first = issueAck(ctx, [a], now)!.token;
        const second = issueAck(ctx, [c], now)!.token;
        const other = issueAck({ ...ctx, module: 'organizations' }, [b], now)!.token;
        assert.deepEqual([...ackCoverage([first, second, other, 'junk'], ctx, now)].sort(), [a, c].sort());
    });

    it('issues nothing for no refs or more than 120', () => {
        assert.equal(issueAck(ctx, [], now), null);
        const many = Array.from({ length: 121 }, (_, i) => matchRef('contacts.mobile', 'contacts', `c${i}`, 'k'));
        assert.equal(issueAck(ctx, many, now), null);
        assert.ok(issueAck(ctx, many.slice(0, 120), now));
        assert.ok(issueAck(ctx, many.slice(0, 120), now)!.token.length < 4096);
    });
});

describe('parseAckHeader', () => {
    it('ignores blank, oversized and extra entries', () => {
        assert.deepEqual(parseAckHeader(undefined), []);
        assert.deepEqual(parseAckHeader(' a , ,b '), ['a', 'b']);
        assert.deepEqual(parseAckHeader(['a', 'b,c']), ['a', 'b', 'c']);
        assert.deepEqual(parseAckHeader(`${'x'.repeat(5000)},ok`), ['ok']);
        assert.deepEqual(parseAckHeader('1,2,3,4,5,6,7'), ['1', '2', '3', '4', '5']);
        const big = 'y'.repeat(4000);
        assert.deepEqual(parseAckHeader([big, big, big, big].join(',')).length, 3);
    });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isPending, isWanted, OPEN_MS, PING_WAITS_MS, replaces, type WantedFacts } from './location.rules.js';

const now = new Date('2026-12-28T06:00:00Z');
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
const wanted = (over: Partial<WantedFacts>) => isWanted({ signal: 'granted', inFront: true, noticed: true, openNow: true, lastAt: ago(5), pingedAt: null, everyMinutes: 15, now, ...over });

describe('when a place is recorded', () => {
    it('is once the last one is old enough', () => {
        assert.equal(wanted({}), false);
        assert.equal(wanted({ lastAt: ago(15) }), true);
        assert.equal(wanted({ lastAt: null }), true);
    });

    it('is at once for a ping, which one answer settles', () => {
        assert.equal(wanted({ pingedAt: ago(1) }), true);
        assert.equal(wanted({ pingedAt: ago(1), lastAt: ago(0.5) }), false);
        assert.equal(isPending(ago(PING_WAITS_MS / 60_000 + 1), null, now), false);
    });

    it('is never before the person knows of it, against their answer, or outside business hours, a ping included', () => {
        const pinged = { pingedAt: ago(1), lastAt: null };
        assert.equal(wanted({ ...pinged, noticed: false }), false);
        assert.equal(wanted({ ...pinged, openNow: false }), false);
        for (const signal of ['denied', 'prompt', 'insecure'] as const) assert.equal(wanted({ ...pinged, signal }), false, signal);
        assert.equal(wanted({ ...pinged, inFront: false }), false);
    });
});

describe('what is believed about a browser', () => {
    const stored = (over: object = {}) => ({ signal: 'granted' as const, seenAt: ago(0.25), inFront: true, ...over });

    it('is written down when it changes, and once a minute', () => {
        assert.equal(replaces(null, { signal: 'prompt', inFront: true }, now), true);
        assert.equal(replaces(stored(), { signal: 'granted', inFront: true }, now), false);
        assert.equal(replaces(stored(), { signal: 'granted', inFront: false }, now), true);
        assert.equal(replaces(stored({ seenAt: ago(1) }), { signal: 'granted', inFront: true }, now), true);
    });

    it('is what the device that gives its location says, while it is open', () => {
        assert.equal(replaces(stored(), { signal: 'denied', inFront: true }, now), false);
        assert.equal(replaces(stored({ seenAt: ago(OPEN_MS / 60_000 + 1) }), { signal: 'denied', inFront: true }, now), true);
    });
});

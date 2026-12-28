import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { howOften, mayKnow, signedInAsQuerySchema, timesOf, type SignInAsEntry } from './pulse.signedInAs.js';
import type { PulseListedPerson } from './pulse.types.js';

const at = (time: string) => new Date(`2026-12-28T${time}:00.000Z`);
const entry = (id: number, time: string, said: object | null, over: Partial<SignInAsEntry> = {}): SignInAsEntry => ({
    id: BigInt(id),
    createdAt: at(time),
    changedBy: 'arjun',
    actorId: 1,
    sessionId: 'own',
    changesJson: said && JSON.stringify(said),
    ...over,
});
const asPriya = (sessionId: string, more: object = {}) => ({ asUsername: 'priya', asUserId: 7, sessionId, ...more });

describe('when somebody was signed in as somebody else', () => {
    it('ends when they went back, the newest first', () => {
        const times = timesOf(
            [entry(1, '05:00', asPriya('s1', { expiresAt: at('06:00').toISOString() })), entry(5, '07:00', asPriya('s2', { expiresAt: at('08:00').toISOString() }))],
            [entry(3, '05:12', asPriya('s1', { durationSeconds: 720 })), entry(9, '07:30', asPriya('s2'))],
        );
        assert.deepEqual(
            times.map(({ sessionId, by, as, from, to, endsBy }) => [sessionId, by, as, from, to, endsBy]),
            [
                ['s2', 'arjun', 'priya', at('07:00'), at('07:30'), at('07:30')],
                ['s1', 'arjun', 'priya', at('05:00'), at('05:12'), at('05:12')],
            ],
        );
    });

    it('has no end of its own when they never went back: only when it was over at the latest', () => {
        const [short, long] = timesOf([entry(2, '05:00', asPriya('s2', { expiresAt: at('05:20').toISOString() })), entry(1, '05:00', asPriya('s1'))], [entry(3, '05:12', asPriya('another'))]);
        assert.deepEqual([short.to, short.endsBy], [null, at('05:20')]);
        // Without a word of when: an hour, the longest there is.
        assert.deepEqual([long.to, long.endsBy], [null, at('06:00')]);
    });

    it('leaves out an entry that says nothing', () => {
        assert.deepEqual(timesOf([entry(1, '05:00', null), entry(2, '05:00', { asUsername: 'priya' }), entry(3, '05:00', null, { changesJson: '{' })], []), []);
    });
});

describe('who may know of it', () => {
    const time = { by: 'Arjun', as: 'priya' };
    it('is who sees both people', () => {
        assert.equal(mayKnow({ kind: 'everyone', above: ['sanjay'] })(time), true);
        assert.equal(mayKnow({ kind: 'people', usernames: ['priya', 'arjun'] })(time), true);
    });
    it('is nobody below either of them', () => {
        assert.equal(mayKnow({ kind: 'everyone', above: ['arjun'] })(time), false);
        assert.equal(mayKnow({ kind: 'everyone', above: ['Priya'] })(time), false);
        // A manager doesn't learn that an admin was in the account of somebody of theirs.
        assert.equal(mayKnow({ kind: 'people', usernames: ['priya'] })(time), false);
        assert.equal(mayKnow({ kind: 'nobody' })(time), false);
    });
});

describe('who it was how often', () => {
    const person = (username: string, name: string): [string, PulseListedPerson] => [username, { username, name, photoUrl: null, active: true }];
    it('counts a person however their username is written, the most first, then by name', () => {
        const people = new Map([person('arjun', 'Arjun Mehta'), person('zoya', 'Zoya Khan'), person('meera', 'Meera Iyer')]);
        assert.deepEqual(
            howOften(['zoya', 'arjun', 'meera', 'Arjun'], people).map(({ name, count }) => [name, count]),
            [
                ['Arjun Mehta', 2],
                ['Meera Iyer', 1],
                ['Zoya Khan', 1],
            ],
        );
    });
});

describe('what is asked for', () => {
    it('is the last 30 days without anything else', () => {
        const { period, offset, by, as } = signedInAsQuerySchema.parse({});
        assert.deepEqual([period, offset, by, as], ['last_30_days', 0, undefined, undefined]);
        assert.equal(signedInAsQuerySchema.safeParse({ period: 'custom' }).success, false);
        assert.equal(signedInAsQuerySchema.safeParse({ offset: -1 }).success, false);
    });
});

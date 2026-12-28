import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Prisma } from '../../generated/prisma/client.js';
import { byOwner, countsOf, neglectedFor, neglectedQuerySchema } from './pulse.neglected.js';
import type { PulseNeglectedOwner } from './pulse.types.js';
import { cutoffDayOf, neglectedOf, type Neglected } from './pulse.untouched.js';

const TODAY = '2026-12-26';
const ANYBODYS = { shows: () => true, unowned: true };
const found = (over: object = {}) => ({ module: 'leads' as const, id: 'L1', owner: 'Asha', touchedAt: new Date('2026-11-30T20:00:00Z'), nextFollowupDate: null, plannedAt: null, stage: ' New ', amount: null, ...over });
const record = (over: Partial<Neglected> = {}): Neglected => ({ module: 'leads', id: 'L1', owners: ['asha'], since: '2026-12-01', missed: null, stage: 'New', amount: null, ...over });
const person = (username: string, active = true): PulseNeglectedOwner => ({ username, name: username.toUpperCase(), photoUrl: null, active });

describe('since when nothing has happened on a record', () => {
    it('is the business day of the last that happened', () => {
        const { since, missed, owners, stage, amount } = neglectedOf(found(), 'Asia/Kolkata');
        assert.deepEqual([since, missed, owners, stage, amount], ['2026-12-01', null, ['asha'], 'New', null]);
    });

    it('is the day of the follow-up that went by, when that is later', () => {
        const { since, missed } = neglectedOf(found({ nextFollowupDate: new Date('2026-12-05T00:00:00Z'), plannedAt: new Date('2026-12-08T04:30:00Z') }), 'Asia/Kolkata');
        assert.deepEqual([since, missed], ['2026-12-08', '2026-12-08']);
    });

    it('stays the last that happened when the follow-up was before it', () => {
        const { since, missed } = neglectedOf(found({ nextFollowupDate: new Date('2026-11-20T00:00:00Z') }), 'Asia/Kolkata');
        assert.deepEqual([since, missed], ['2026-12-01', '2026-11-20']);
    });

    it('knows everybody it belongs to, and what it is worth', () => {
        const { owners, amount } = neglectedOf(found({ module: 'opportunities', owner: 'Asha, RAVI', amount: new Prisma.Decimal('45000.50') }), 'Asia/Kolkata');
        assert.deepEqual([owners, amount], [['asha', 'ravi'], 45000.5]);
        assert.deepEqual(neglectedOf(found({ owner: null }), 'Asia/Kolkata').owners, []);
    });
});

describe('the list', () => {
    it('has a record from the day it is untouched for so many days', () => {
        assert.equal(cutoffDayOf(TODAY, 14), '2026-12-13');
        const records = [record({ id: 'a', since: '2026-12-12' }), record({ id: 'b', since: '2026-12-13' })];
        assert.deepEqual(neglectedFor(records, 14, ANYBODYS, TODAY).map(({ id }) => id), ['a']);
    });

    it('begins with the longest, and on the same day with what is worth the most', () => {
        const records = [record({ id: 'a' }), record({ id: 'b', amount: 900 }), record({ id: 'c', since: '2026-10-01' }), record({ id: 'd', amount: 5000 })];
        assert.deepEqual(neglectedFor(records, 14, ANYBODYS, TODAY).map(({ id }) => id), ['c', 'd', 'b', 'a']);
    });

    it('has only what belongs to the people the viewer sees, and nobody’s records only for who sees everyone', () => {
        const records = [record({ id: 'a' }), record({ id: 'b', owners: ['ravi', 'meera'] }), record({ id: 'c', owners: [] })];
        assert.deepEqual(neglectedFor(records, 14, { shows: (name) => name === 'meera', unowned: false }, TODAY).map(({ id }) => id), ['b']);
        assert.equal(neglectedFor(records, 14, ANYBODYS, TODAY).length, 3);
    });

    it('counts each kind', () => {
        assert.deepEqual(countsOf([record(), record({ missed: '2026-12-01' }), record({ module: 'opportunities', missed: '2026-12-01' })]), { leads: 2, opportunities: 1, missed: 2, unplanned: 1 });
    });

    it('counts a shared record for each of its owners, who has the most first, and leaves out who isn’t seen', () => {
        const owners = byOwner([record({ owners: ['asha', 'ravi'] }), record({ owners: ['ravi', 'hidden'] })], new Map([['asha', person('asha')], ['ravi', person('ravi', false)]]));
        assert.deepEqual(owners.map(({ username, count, active }) => [username, count, active]), [['ravi', 2, false], ['asha', 1, true]]);
    });
});

describe('what can be asked for', () => {
    it('is two weeks without any days, and only days on offer', () => {
        const { days, offset } = neglectedQuerySchema.parse({});
        assert.deepEqual([days, offset], [14, 0]);
        assert.equal(neglectedQuerySchema.parse({ days: '90' }).days, 90);
        for (const bad of [{ days: '15' }, { days: 'x' }, { kind: 'contacts' }, { offset: '-1' }]) assert.equal(neglectedQuerySchema.safeParse(bad).success, false);
    });
});

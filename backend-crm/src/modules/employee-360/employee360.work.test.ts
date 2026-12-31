import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { byOwner, countsOf, dueWithin, openNow, passesOn, sizeOf, weekEnd, type OpenCount, type OpenItem } from './employee360.work.js';

/** A Monday. */
const TODAY = '2026-12-28';
const item = (id: string, over: Partial<OpenItem> = {}): OpenItem => ({ module: 'activities', id, kind: 'activity', owners: ['amit'], organizationId: null, day: TODAY, at: null, until: null, late: false, type: null, repeats: false, deal: null, ...over });
const ids = (items: readonly OpenItem[]) => items.map(({ id }) => id);
/** Alike things as the database counts them: what is late has no day. */
const line = (count: number, over: Partial<OpenCount> = {}): OpenCount => ({ kind: 'activity', owners: ['amit'], late: false, repeats: false, day: TODAY, count, ...over });

describe('open work', () => {
    it('is work for each owner of a shared record', () => {
        const people = byOwner([item('A1', { owners: ['amit', 'neha'] }), item('A2'), item('A3', { owners: [] })]);
        assert.deepEqual(ids(people.get('amit')!), ['A1', 'A2']);
        assert.deepEqual(ids(people.get('neha')!), ['A1']);
        assert.equal(people.size, 2);
    });

    it('is what is due within 30 days, every open ticket, and what has no date', () => {
        const items = [
            item('late', { day: '2026-11-02', late: true }),
            item('last', { day: '2027-01-27' }),
            item('later', { day: '2027-01-28' }),
            item('ticket', { module: 'tickets', kind: 'ticket', day: '2027-03-01' }),
            item('undated', { module: 'quotations', kind: 'quote', day: null }),
            item('again', { repeats: true }),
        ];
        assert.deepEqual(ids(openNow(items, TODAY)), ['late', 'last', 'ticket', 'undated']);
    });

    it('is counted as late, today and until Sunday', () => {
        const items = [item('1', { day: '2026-12-27', late: true }), item('2', { late: true }), item('3'), item('4', { day: '2027-01-03' }), item('5', { day: '2027-01-04' }), item('6', { day: null })];
        assert.deepEqual(countsOf(items, TODAY), { all: 6, late: 2, today: 1, week: 2 });
        assert.deepEqual(['2026-12-28', '2027-01-02', '2027-01-03'].map(weekEnd), ['2027-01-03', '2027-01-03', '2027-01-03']);
    });
});

describe('open work as the database counts it', () => {
    const lines = [
        line(4, { late: true, day: null }),
        line(2),
        line(3, { day: '2027-01-03' }),
        line(5, { day: '2027-01-04' }),
        line(7, { day: '2027-01-28' }),
        line(1, { kind: 'ticket', day: '2027-03-01' }),
        line(6, { kind: 'quote', day: null }),
        line(9, { repeats: true }),
        line(8, { owners: ['amit', 'neha'], day: '2027-01-05' }),
    ];

    it('stands for as many things as each line counts', () => {
        assert.equal(sizeOf(lines), 45);
        assert.equal(sizeOf([]), 0);
        assert.deepEqual(countsOf([item('A1'), item('A2', { late: true })], TODAY), { all: 2, late: 1, today: 1, week: 1 });
    });

    it('is told by person, open now and by day like the things themselves', () => {
        const people = byOwner(lines);
        assert.equal(sizeOf(people.get('neha')!), 8);
        const open = openNow(people.get('amit')!, TODAY);
        assert.equal(sizeOf(open), 29);
        assert.deepEqual(countsOf(open, TODAY), { all: 29, late: 4, today: 2, week: 5 });
    });

    it('is counted while somebody is away, without what is shared', () => {
        const away = (from: string, to: string) => sizeOf(dueWithin(lines, { from, to }, TODAY).filter(passesOn));
        assert.equal(away('2027-01-04', '2027-01-09'), 5);
        assert.equal(away('2026-12-28', '2027-01-04'), 23);
    });
});

describe('what falls due while somebody is away', () => {
    const items = [item('late', { day: '2026-12-20', late: true }), item('before', { day: '2027-01-03' }), item('first', { day: '2027-01-04' }), item('last', { day: '2027-01-09' }), item('after', { day: '2027-01-10' }), item('undated', { day: null })];

    it('is what is due on those days', () => {
        assert.deepEqual(ids(dueWithin(items, { from: '2027-01-04', to: '2027-01-09' }, TODAY)), ['first', 'last']);
    });

    it('is also what is late once they have begun', () => {
        assert.deepEqual(ids(dueWithin(items, { from: '2026-12-28', to: '2027-01-04' }, TODAY)), ['late', 'before', 'first']);
    });
});

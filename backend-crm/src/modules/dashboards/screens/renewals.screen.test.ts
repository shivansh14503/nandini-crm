import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addDays } from '../../../utils/zonedTime.js';
import { agesFrom, agesOf, contractStands, dealStands, monthsAhead, monthsOf, peopleOf, renewalDays, windowsFor, windowsOf, type EndingGroup, type UnbilledGroup } from './renewals.screen.js';

/** The Renewals screen: which window, month and age a record falls in, and what they come to. */

const TODAY = '2026-12-22';
const ending = (day: string, count: number, amount: number, owner = 'asha', unvalued = 0): EndingGroup => ({ day, owner, count, amount, unvalued });
const toBill = (age: UnbilledGroup['age'], count: number, amount: number, owner = 'asha'): UnbilledGroup => ({ age, owner, count, amount });

describe('renewal windows', () => {
    it('cover 90 days back to 90 days ahead, no day twice and none left out', () => {
        assert.deepEqual(renewalDays(TODAY), [
            { key: 'ended', from: '2026-09-23', to: '2026-12-21' },
            { key: 'd30', from: '2026-12-22', to: '2027-01-21' },
            { key: 'd60', from: '2027-01-22', to: '2027-02-20' },
            { key: 'd90', from: '2027-02-21', to: '2027-03-22' },
        ]);
    });

    it('put a contract that ends today, or on the last day of a window, in that window', () => {
        const windowOf = (days: number) => windowsOf([ending(addDays(TODAY, days), 1, 100)], renewalDays(TODAY)).find((window) => window.count === 1)?.key;
        assert.deepEqual([-91, -90, -1].map(windowOf), [undefined, 'ended', 'ended']);
        assert.deepEqual([0, 30, 31, 60, 61, 90, 91].map(windowOf), ['d30', 'd30', 'd60', 'd60', 'd90', 'd90', undefined]);
    });

    it('add up what the contracts are worth, and count those without a value apart', () => {
        const [ended, d30, d60] = windowsOf([ending('2026-12-22', 3, 0.1, 'asha', 1), ending('2027-01-21', 1, 0.2, 'ravi'), ending('2027-01-22', 1, 0, 'ravi', 1)], renewalDays(TODAY));
        assert.deepEqual([d30.count, d30.amount, d30.unvalued], [4, 0.3, 1]);
        assert.deepEqual([d60.count, d60.amount, d60.unvalued], [1, 0, 1]);
        assert.deepEqual([ended.count, ended.amount, ended.unvalued], [0, 0, 0]);
    });

    it('give way to the days a dashlet asks for, when they are days contracts end on', () => {
        const clock = { now: new Date(`${TODAY}T06:00:00Z`), timeZone: 'Asia/Kolkata', day: TODAY };
        const within = (field: string) => ({ tests: null, within: { field, from: '2027-01-01', to: '2027-06-30' }, kept: null, columns: [] });
        assert.deepEqual(windowsFor({ clock, records: { contracts: within('endDate') } }), [{ key: 'own', from: '2027-01-01', to: '2027-06-30' }]);
        const [own] = windowsOf([ending('2027-01-01', 2, 5), ending('2027-06-30', 1, 7), ending('2027-07-01', 9, 9)], windowsFor({ clock, records: { contracts: within('endDate') } }));
        assert.deepEqual([own.count, own.amount], [3, 12]);
        assert.deepEqual(windowsFor({ clock, records: { contracts: within('createdAt'), opportunities: within('endDate') } }), renewalDays(TODAY));
        assert.deepEqual(windowsFor({ clock, records: {} }), renewalDays(TODAY));
    });
});

describe('the year of renewals', () => {
    it('starts today and is twelve months long, the first one what is left of it', () => {
        const months = monthsAhead(TODAY);
        assert.equal(months.length, 12);
        assert.deepEqual(months.slice(0, 2), [
            { from: '2026-12-22', to: '2026-12-31' },
            { from: '2027-01-01', to: '2027-01-31' },
        ]);
        assert.deepEqual(months.at(-1), { from: '2027-11-01', to: '2027-11-30' });
    });

    it('is twelve months from the first and from the last day of a month too', () => {
        const first = monthsAhead('2027-03-01');
        assert.deepEqual([first.length, first[0], first.at(-1)], [12, { from: '2027-03-01', to: '2027-03-31' }, { from: '2028-02-01', to: '2028-02-29' }]);
        const last = monthsAhead('2026-12-31');
        assert.deepEqual([last.length, last[0], last.at(-1)], [12, { from: '2026-12-31', to: '2026-12-31' }, { from: '2027-11-01', to: '2027-11-30' }]);
    });

    it('leaves out what has ended already', () => {
        const months = monthsOf([ending('2026-12-21', 5, 500), ending('2026-12-22', 1, 10), ending('2026-12-31', 1, 20), ending('2027-11-30', 2, 40)], TODAY);
        assert.deepEqual(months[0], { from: '2026-12-22', to: '2026-12-31', count: 2, amount: 30 });
        assert.deepEqual([months[1].count, months.at(-1)!.count, months.at(-1)!.amount], [0, 2, 40]);
    });
});

describe('deals to bill', () => {
    it('are a week old up to 7 days after the win, and a month old up to 30', () => {
        assert.deepEqual(agesFrom(TODAY), { week: '2026-12-15', month: '2026-11-22' });
    });

    it('always say all four ages, in the order of the bar', () => {
        assert.deepEqual(agesOf([toBill('older', 1, 5000), toBill('open', 2, 100.1), toBill('open', 1, 100.2, 'ravi')]), [
            { key: 'open', count: 3, amount: 200.3 },
            { key: 'week', count: 0, amount: 0 },
            { key: 'month', count: 0, amount: 0 },
            { key: 'older', count: 1, amount: 5000 },
        ]);
    });
});

describe('how a row stands', () => {
    it('is over from the day after the End Date, and close for the first 30 days', () => {
        const stands = (days: number) => contractStands({ day: addDays(TODAY, days), amount: null }, TODAY);
        assert.deepEqual(stands(-1), { state: 'ended', tone: 'bad', day: '2026-12-21', amount: null });
        assert.deepEqual([0, 30, 31].map((days) => [stands(days).state, stands(days).tone]), [
            ['ends', 'warn'],
            ['ends', 'warn'],
            ['ends', 'plain'],
        ]);
    });

    it('is a problem for a deal won over 30 days ago, not for one still open', () => {
        const tone = (day: string | null) => dealStands({ day, amount: 1 }, TODAY).tone;
        assert.deepEqual([null, TODAY, addDays(TODAY, -30), addDays(TODAY, -31)].map(tone), ['plain', 'plain', 'plain', 'warn']);
        assert.deepEqual(dealStands({ day: null, amount: 250.5 }, TODAY), { state: 'unbilled', tone: 'plain', day: null, amount: 250.5 });
    });
});

describe('whose they are', () => {
    const NAMES: Record<string, string> = { asha: 'Asha Rao', ravi: 'Ravi Kumar', zoya: 'Zoya Khan', arun: 'Arun Das' };
    const get = (username: string) => ({ username, name: NAMES[username] ?? username, photoUrl: null, away: false });
    const everyone = { contracts: () => true, opportunities: () => true };
    const people = (contracts: EndingGroup[], deals: UnbilledGroup[], inFull: Parameters<typeof peopleOf>[3] = everyone) =>
        peopleOf(contracts, deals, get, inFull).map(({ person, ending: ends, unbilled }) => [person?.name ?? null, ends.count, ends.amount, unbilled.count, unbilled.amount]);

    it('goes by both amounts together, then by name, with nobody’s last', () => {
        const contracts = [ending(TODAY, 1, 100), ending(TODAY, 9, 9000, ' '), ending(TODAY, 2, 0, 'zoya', 2)];
        const deals = [toBill('open', 1, 300, 'ravi'), toBill('week', 1, 250), toBill('week', 1, 0, 'arun')];
        assert.deepEqual(people(contracts, deals), [
            ['Asha Rao', 1, 100, 1, 250],
            ['Ravi Kumar', 0, 0, 1, 300],
            ['Arun Das', 0, 0, 1, 0],
            ['Zoya Khan', 2, 0, 0, 0],
            [null, 9, 9000, 0, 0],
        ]);
    });

    it('counts a shared record for each of its owners, however their names were typed', () => {
        assert.deepEqual(people([ending(TODAY, 1, 100, 'Asha, ravi'), ending('2027-01-05', 1, 50, 'ASHA ')], []), [
            ['Asha Rao', 2, 150, 0, 0],
            ['Ravi Kumar', 1, 100, 0, 0],
        ]);
    });

    it('leaves out whoever’s work the viewer doesn’t see in full, in each list for itself', () => {
        const [contracts, deals] = [[ending(TODAY, 1, 100, 'asha, ravi'), ending(TODAY, 1, 40, ' ')], [toBill('week', 1, 250), toBill('open', 1, 300, 'ravi')]];
        assert.deepEqual(people(contracts, deals, { contracts: (name) => name === 'asha', opportunities: (name) => name === 'ravi' }), [
            ['Ravi Kumar', 0, 0, 1, 300],
            ['Asha Rao', 1, 100, 0, 0],
            [null, 1, 40, 0, 0],
        ]);
    });
});

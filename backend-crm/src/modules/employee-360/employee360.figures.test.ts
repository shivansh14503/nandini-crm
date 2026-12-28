import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PersonWork } from '../pulse/pulse.work.js';
import { productsOf } from './employee360.deals.js';
import { chartMonths, hadWork, inMonth, monthAfter, monthSpans, onTimeOf, onTimeTogether, topicsOf, usualReply, wonShare, type SolvedTicket } from './employee360.figures.js';

const TODAY = '2026-12-28';
const plain = (text: string) => text;

describe('months', () => {
    it('are counted over the turn of the year', () => {
        assert.equal(monthAfter('2026-12', 1), '2027-01');
        assert.equal(monthAfter('2027-01', -1), '2026-12');
        assert.deepEqual(chartMonths('2027-02-10'), ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
    });

    it('are held against as much of the month before', () => {
        assert.deepEqual(monthSpans(TODAY), { now: { from: '2026-12-01', to: TODAY }, before: { from: '2026-11-01', to: '2026-11-30' }, beforeSoFar: { from: '2026-11-01', to: '2026-11-28' } });
        assert.equal(monthSpans('2026-12-31').beforeSoFar.to, '2026-11-30');
        assert.equal(monthSpans('2027-03-30').beforeSoFar.to, '2027-02-28');
    });

    it('hold nothing for who brought in nothing', () => {
        assert.equal(inMonth(undefined, '2026-12', 'won'), 0);
        assert.equal(inMonth(new Map([['2026-12:won', 5000]]), '2026-12', 'won'), 5000);
    });
});

describe('what was done on time', () => {
    const work = (days: [day: string, total: number, onTime: number][]): PersonWork => ({ late: 0, days: new Map(days.map(([day, total, onTime]) => [day, { total, onTime, done: total } as never])) });

    it('is a share of what was due up to yesterday, beside last month’s', () => {
        const theirs = work([
            ['2026-11-10', 4, 1],
            ['2026-12-10', 3, 3],
            ['2026-12-27', 5, 3],
            [TODAY, 9, 0],
        ]);
        assert.deepEqual(onTimeOf(theirs, TODAY), { now: 75, before: 25, due: 8 });
        assert.deepEqual(onTimeOf(undefined, TODAY), { now: null, before: null, due: 0 });
    });

    it('is counted together for several people', () => {
        const team = [work([['2026-12-10', 1, 1]]), undefined, work([['2026-12-10', 3, 0]])];
        assert.deepEqual(onTimeTogether(team, TODAY), { now: 25, before: null, due: 4 });
    });

    it('tells who has such work', () => {
        assert.ok(hadWork(work([['2026-11-10', 1, 1]])));
        assert.ok(!hadWork(work([])));
        assert.ok(!hadWork(undefined));
    });
});

describe('deals by product', () => {
    const deals = new Map([
        ['amit', [{ category: 'Tally AMC', won: 4, closed: 10 }, { category: 'Cloud', won: 3, closed: 4 }, { category: 'Training', won: 1, closed: 1 }]],
        ['neha', [{ category: 'tally amc', won: 5, closed: 6 }]],
        ['ravi', [{ category: 'Tally AMC', won: 1, closed: 4 }]],
    ]);

    it('are held against the others, the most first, and one deal says nothing', () => {
        assert.deepEqual(productsOf(deals, 'Amit', ['neha', 'ravi'], plain), [
            { key: 'tally amc', label: 'Tally AMC', won: 4, closed: 10, others: 60 },
            { key: 'cloud', label: 'Cloud', won: 3, closed: 4, others: null },
        ]);
        assert.deepEqual(productsOf(deals, 'nobody', ['amit'], plain), []);
    });

    it('have no share without a closed one', () => {
        assert.equal(wonShare([]), null);
        assert.equal(wonShare([{ category: 'Cloud', won: 1, closed: 3 }]), 33);
    });
});

describe('tickets by topic', () => {
    const ticket = (owner: string, minutes: number | null, over: Partial<SolvedTicket> = {}): SolvedTicket => ({ owners: [owner], day: '2026-12-10', late: false, topic: 'GST', minutes, ...over });
    const topics = (solved: SolvedTicket[]) => topicsOf(solved, 'Shashi', new Set(['palak']), plain, '2026-09-29');

    it('take the usual time, beside that of the others', () => {
        const solved = [...[10, 20, 500].map((minutes) => ticket('shashi', minutes)), ...[30, 40, 50].map((minutes) => ticket('palak', minutes)), ticket('other', 900)];
        assert.deepEqual(topics(solved), [{ key: 'gst', label: 'GST', solved: 3, minutes: 20, others: 40 }]);
    });

    it('need three tickets, of 90 days, with a topic and a time', () => {
        assert.deepEqual(topics([ticket('shashi', 10), ticket('shashi', 20)]), []);
        assert.deepEqual(topics([ticket('shashi', 10), ticket('shashi', 20), ticket('shashi', null), ticket('shashi', 30, { day: '2026-09-28' }), ticket('shashi', 30, { topic: '' })]), []);
        assert.equal(topics([10, 20, 30].map((minutes) => ticket('shashi', minutes)).concat(ticket('palak', 5)))[0].others, null);
    });

    it('have a usual first reply', () => {
        const replies = [{ owners: ['shashi'], minutes: 10 }, { owners: ['shashi', 'palak'], minutes: 30 }, { owners: ['palak'], minutes: 90 }];
        assert.equal(usualReply(replies, new Set(['shashi'])), 20);
        assert.equal(usualReply(replies, new Set(['nobody'])), null);
    });
});

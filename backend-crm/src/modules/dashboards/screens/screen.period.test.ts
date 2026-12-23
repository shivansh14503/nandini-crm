import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Period } from '../dashboard.filters.js';
import { bucketUnit, cutDays, figureOf, screenPeriod, seriesOf, sumDays, wholeMonths } from './screen.period.js';

/** The days, comparisons and bars of the dashboard screens. */

/** Tuesday 22 December 2026; the financial year starts in April. */
const TODAY = '2026-12-22';
const on = (preset: Period['preset'], today = TODAY) => screenPeriod({ preset }, today, 4);

describe('dashboard screen period', () => {
    it('cuts a month into days, a quarter into weeks and a year into months', () => {
        assert.equal(on('this_month').dto.unit, 'day');
        assert.equal(on('this_month').dto.buckets.length, 31);
        assert.equal(on('this_quarter').dto.unit, 'week');
        assert.equal(on('this_year').dto.unit, 'month');
        assert.equal(on('this_year').dto.buckets.length, 12);
        assert.equal(bucketUnit({ from: '2020-01-01', to: '2026-12-31' }), 'year');
    });

    it('starts weeks on Monday, with a shorter first and last one', () => {
        const weeks = on('this_quarter').dto.buckets;
        assert.deepEqual([weeks[0].from, weeks[0].to], ['2026-10-01', '2026-10-04']);
        assert.deepEqual([weeks[1].from, weeks[1].to], ['2026-10-05', '2026-10-11']);
        assert.deepEqual([weeks.at(-1)!.from, weeks.at(-1)!.to], ['2026-12-28', '2026-12-31']);
        assert.deepEqual(cutDays({ from: '2026-12-21', to: '2026-12-28' }, 'week'), [
            { from: '2026-12-21', to: '2026-12-27' },
            { from: '2026-12-28', to: '2026-12-28' },
        ]);
    });

    it('says which bars are over, which one runs and which are ahead', () => {
        const states = on('this_month').dto.buckets.map((bucket) => bucket.state);
        assert.equal(states.filter((state) => state === 'done').length, 21);
        assert.equal(states[21], 'running');
        assert.equal(states.filter((state) => state === 'ahead').length, 9);
        assert.ok(on('last_month').dto.buckets.every((bucket) => bucket.state === 'done'));
    });

    it('compares a running period as far as today, and draws all of the one before', () => {
        const month = on('this_month');
        assert.deepEqual(month.dto.previous, { from: '2026-11-01', to: '2026-11-22' });
        assert.deepEqual(month.before, { from: '2026-11-01', to: '2026-11-30' });
        assert.deepEqual(month.reach, { from: '2026-11-01', to: '2026-12-31' });
        // November has no 31st.
        assert.deepEqual(month.dto.buckets[29].before, { from: '2026-11-30', to: '2026-11-30' });
        assert.equal(month.dto.buckets[30].before, null);
    });

    it('cuts a running range of the viewer’s own too, and compares one ahead with nothing', () => {
        const own = screenPeriod({ preset: 'custom', from: '2026-12-20', to: '2026-12-29' }, TODAY, 4);
        assert.deepEqual(own.dto.previous, { from: '2026-12-10', to: '2026-12-12' });
        assert.deepEqual(own.before, { from: '2026-12-10', to: '2026-12-19' });
        const ahead = screenPeriod({ preset: 'custom', from: '2027-01-01', to: '2027-01-05' }, TODAY, 4);
        assert.equal(ahead.dto.previous, null);
        assert.ok(ahead.dto.buckets.every((bucket) => bucket.state === 'ahead' && bucket.before === null));
    });

    it('has nothing to hold days ahead against, also while they begin today', () => {
        for (const preset of ['tomorrow', 'next_week', 'next_month', 'next_quarter', 'next_7_days', 'next_30_days', 'next_90_days'] as const) {
            const { dto, before, reach } = on(preset);
            assert.deepEqual([dto.previous, before, reach], [null, null, { from: dto.from, to: dto.to }], preset);
            assert.ok(dto.buckets.every((bucket) => bucket.before === null && bucket.state !== 'done'), preset);
        }
        assert.deepEqual([on('tomorrow').dto.from, on('tomorrow').dto.to, on('tomorrow').dto.buckets.length], ['2026-12-23', '2026-12-23', 1]);
        assert.deepEqual(on('next_7_days').dto.buckets.map(({ state }) => state), ['running', ...Array(6).fill('ahead')]);
        // Weeks run from Monday to Sunday, quarters with the financial year.
        assert.deepEqual([on('next_week').dto.from, on('next_quarter').dto.to], ['2026-12-28', '2027-03-31']);
        // Nothing is drawn of what hasn't begun.
        assert.deepEqual(figureOf(on('next_month'), new Map([['2026-12-22', 5]])), { value: 0, previous: null });
        assert.equal(seriesOf(on('next_month'), new Map()).previous, null);
    });

    it('compares yesterday with the day before, and last week with the whole one before', () => {
        assert.deepEqual(on('yesterday').dto.previous, { from: '2026-12-20', to: '2026-12-20' });
        assert.deepEqual([on('last_week').dto.from, on('last_week').dto.to, on('last_week').dto.previous], ['2026-12-14', '2026-12-20', { from: '2026-12-07', to: '2026-12-13' }]);
    });

    it('gives the last bar what is left of a longer period before', () => {
        const november = on('last_month');
        assert.deepEqual(november.before, { from: '2026-10-01', to: '2026-10-31' });
        assert.deepEqual(november.dto.buckets.at(-1)!.before, { from: '2026-10-30', to: '2026-10-31' });
    });

    it('holds a month against the same month of the year before', () => {
        const year = on('this_year').dto.buckets;
        assert.deepEqual(year[0].before, { from: '2025-04-01', to: '2025-04-30' });
        assert.deepEqual(year[10], { from: '2027-02-01', to: '2027-02-28', state: 'ahead', before: { from: '2026-02-01', to: '2026-02-28' } });
    });

    it('covers with "all time" the days there are records on, and compares it with nothing', () => {
        const all = screenPeriod({ preset: 'all' }, TODAY, 4, { from: '2025-03-10', to: '2026-12-01' });
        assert.deepEqual([all.dto.from, all.dto.to, all.dto.previous, all.dto.unit], ['2025-03-10', TODAY, null, 'month']);
        const none = screenPeriod({ preset: 'all' }, TODAY, 4);
        assert.deepEqual([none.dto.from, none.dto.to], [TODAY, TODAY]);
    });

    it('covers with "all time" a record dated ahead too', () => {
        const all = screenPeriod({ preset: 'all' }, TODAY, 4, { from: '2026-12-01', to: '2027-02-10' });
        assert.equal(all.dto.to, '2027-02-10');
        assert.deepEqual(all.dto.buckets.at(-1), { from: '2027-02-08', to: '2027-02-10', state: 'ahead', before: null });
    });

    it('knows a period made of whole months', () => {
        assert.deepEqual(wholeMonths({ from: '2026-10-01', to: '2026-12-31' }), ['2026-10', '2026-11', '2026-12']);
        assert.equal(wholeMonths({ from: '2026-12-01', to: '2026-12-30' }), null);
        assert.equal(wholeMonths({ from: '2026-12-02', to: '2026-12-31' }), null);
    });
});

describe('dashboard screen figures', () => {
    const daily = new Map([
        ['2026-11-02', 100],
        ['2026-11-25', 40],
        ['2026-12-01', 0.1],
        ['2026-12-02', 0.2],
        ['2026-12-22', 50],
    ]);

    it('adds the days up without drifting', () => {
        assert.equal(sumDays(daily, { from: '2026-12-01', to: '2026-12-02' }), 0.3);
    });

    it('compares with the days that have passed only', () => {
        assert.deepEqual(figureOf(on('this_month'), daily), { value: 50.3, previous: 100 });
    });

    it('draws bars that add up to the figure, and none for a day ahead', () => {
        const month = on('this_month');
        const { values, previous } = seriesOf(month, daily);
        assert.equal(values.reduce<number>((sum, value) => sum + (value ?? 0), 0), 50.3);
        assert.equal(values[2], 0);
        assert.equal(values[22], null);
        assert.equal(previous![1], 100);
        assert.equal(previous![24], 40);
        assert.equal(previous![30], null);
        assert.equal(seriesOf(screenPeriod({ preset: 'all' }, TODAY, 4, { from: '2026-11-01', to: TODAY }), daily).previous, null);
    });
});

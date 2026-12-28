import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { byYear, perLakh, sumOf, yearStarts } from './customer360.years.js';

const YEARS = ['2022-04-01', '2023-04-01', '2024-04-01', '2025-04-01', '2026-04-01'];
const won = (day: string | null, amount: number) => ({ day, amount });

describe('the company’s years', () => {
    it('are the last five, this one last', () => {
        assert.deepEqual(yearStarts('2026-12-26', 4), YEARS);
        assert.deepEqual(yearStarts('2027-03-31', 4), YEARS);
        assert.equal(yearStarts('2027-04-01', 4).at(-1), '2027-04-01');
    });

    it('begin in the month the company says', () => {
        assert.equal(yearStarts('2026-12-26', 1).at(-1), '2026-01-01');
        assert.equal(yearStarts('2026-12-26', 12).at(-1), '2026-12-01');
        assert.equal(yearStarts('2026-10-01', 11).at(-1), '2025-11-01');
    });
});

describe('business and tickets by year', () => {
    it('go by the day of the deal and of the ticket', () => {
        const years = byYear(YEARS, [won('2025-03-31', 100), won('2025-04-01', 40), won('2026-03-31', 2.5), won('2026-12-26', 7)], ['2025-03-31', '2025-04-01', '2025-04-01']);
        assert.deepEqual(years, [
            { from: '2024-04-01', business: 100, tickets: 1 },
            { from: '2025-04-01', business: 42.5, tickets: 2 },
            { from: '2026-04-01', business: 7, tickets: 0 },
        ]);
    });

    it('begin with the first year that has something in it, and keep empty ones after it', () => {
        assert.deepEqual(
            byYear(YEARS, [won('2024-05-01', 10)], ['2023-05-01']).map(({ from }) => from),
            YEARS.slice(1),
        );
        // Before the five years, or without a date: in no year.
        assert.deepEqual(byYear(YEARS, [won('2020-05-01', 10), won(null, 10)], []), []);
    });

    it('leave out what the role doesn’t open', () => {
        assert.deepEqual(byYear(YEARS, null, ['2026-05-01']), [{ from: '2026-04-01', business: null, tickets: 1 }]);
        assert.deepEqual(byYear(YEARS, [won('2026-05-01', 10)], null), [{ from: '2026-04-01', business: 10, tickets: null }]);
        assert.deepEqual(byYear(YEARS, null, null), []);
    });

    it('add rupees without a drift', () => {
        assert.equal(sumOf([won(null, 0.1), won(null, 0.2)]), 0.3);
    });
});

describe('tickets for every ₹1 lakh', () => {
    const year = (business: number | null, tickets: number | null) => ({ from: '2026-04-01', business, tickets });

    it('is said of this year, and of the one before', () => {
        assert.deepEqual(perLakh([year(200_000, 5), year(400_000, 26)]), { now: 6.5, before: 2.5 });
        assert.deepEqual(perLakh([year(400_000, 26)]), { now: 6.5, before: null });
        assert.deepEqual(perLakh([year(0, 5), year(400_000, 0)]), { now: 0, before: null });
    });

    it('isn’t said without business this year, or without both', () => {
        for (const years of [[], [year(200_000, 5), year(0, 3)], [year(null, 3)], [year(200_000, null)]]) assert.equal(perLakh(years), null);
    });
});

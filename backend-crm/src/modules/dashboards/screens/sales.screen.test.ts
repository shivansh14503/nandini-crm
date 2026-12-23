import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { actualsOf, categoriesOf, groupByCategory, peopleInFull, quoteStands, splitValue, stagesOf, type CategoryLine, type CategoryPart, type StageCount } from './sales.screen.js';
import { addMoney } from './screen.period.js';

/** The Sales screen's own arithmetic: a won deal's value over its categories, the people shown with a figure, the open pipeline by stage, who won what for a goal, and when a quotation has lapsed. */

const line = (category: string | null, taxable: number): CategoryLine => ({ category, taxable });
const paise = (amount: number) => Math.round(amount * 100);
const sumOf = (parts: readonly { amount: number | null }[]) => parts.reduce((sum, { amount }) => sum + paise(amount ?? 0), 0);

describe('the value of a won deal by category', () => {
    it('follows the taxable amounts of its lines, the largest part first', () => {
        // Rs 1,41,600 with GST over Rs 1,20,000 of lines, the last one a typed product.
        assert.deepEqual(splitValue(141_600, [line('AMC', 40_000), line('CRM', 45_000), line(null, 20_000), line('CRM', 15_000)]), [
            { category: 'CRM', amount: 70_800 },
            { category: 'AMC', amount: 47_200 },
            { category: '', amount: 23_600 },
        ]);
    });

    it('gives the largest part what the rounding leaves, over or under', () => {
        // Sixths of a rupee: 0.67 + 0.17 + 0.17 is a paisa too much.
        assert.deepEqual(splitValue(1, [line('AMC', 1), line('CRM', 4), line('GST', 1)]).map(({ amount }) => amount), [0.66, 0.17, 0.17]);
        // Ninths: 0.78 + 0.11 + 0.11 comes out even; sevenths: 0.71 + 0.14 + 0.14 is a paisa short.
        assert.deepEqual(splitValue(1, [line('AMC', 1), line('CRM', 7), line('GST', 1)]).map(({ amount }) => amount), [0.78, 0.11, 0.11]);
        assert.deepEqual(splitValue(1, [line('AMC', 1), line('CRM', 5), line('GST', 1)]).map(({ amount }) => amount), [0.72, 0.14, 0.14]);
    });

    it('adds up to the value to the paisa, whatever the value and the lines', () => {
        for (let i = 1; i <= 3000; i++) {
            const value = (i * 7919 * 104_729) % 1_000_000_007 / 100;
            const lines = Array.from({ length: 1 + (i % 9) }, (_, n) => line(['CRM', 'AMC', 'GST Software', null, 'Fax'][(i + n) % 5], (((i + 3) * (n + 11) * 6007) % 900_001) / 100));
            const parts = splitValue(value, lines);
            assert.equal(sumOf(parts), paise(value), `${value} over ${JSON.stringify(lines)}`);
            assert.ok(parts.every(({ amount }) => amount === paise(amount) / 100), 'whole paise');
        }
    });

    it('is the same whatever order the lines come in', () => {
        const lines = [line('CRM', 100), line('AMC', 100), line('GST Software', 100)];
        const split = splitValue(200, lines);
        assert.deepEqual(split.map(({ category }) => category), ['AMC', 'CRM', 'GST Software']);
        assert.deepEqual(splitValue(200, [...lines].reverse()), split);
        assert.equal(sumOf(split), 20_000);
    });

    it('is not set without lines', () => {
        assert.deepEqual(splitValue(45_000, []), [{ category: '', amount: 45_000 }]);
    });

    it('is shared equally by lines that add up to nothing', () => {
        assert.deepEqual(splitValue(30_000, [line('CRM', 0), line('AMC', 0), line('CRM', 0)]), [
            { category: 'CRM', amount: 20_000 },
            { category: 'AMC', amount: 10_000 },
        ]);
    });

    it('takes a category written another way for the same one', () => {
        assert.deepEqual(splitValue(900, [line('CRM', 100), line('crm ', 200)]), [{ category: 'CRM', amount: 900 }]);
        assert.deepEqual(splitValue(900, [line('  ', 100), line(null, 200)]), [{ category: '', amount: 900 }]);
    });
});

describe('the categories a won deal counts in', () => {
    it('adds the ones it only names, once and without an amount', () => {
        assert.deepEqual(categoriesOf(45_000, [], ['CRM']), [
            { category: '', amount: 45_000 },
            { category: 'CRM', amount: null },
        ]);
        assert.deepEqual(categoriesOf(500, [line('CRM', 1)], ['crm ', 'AMC', 'amc', ' ']), [
            { category: 'CRM', amount: 500 },
            { category: 'AMC', amount: null },
        ]);
    });

    const deal = (...parts: CategoryPart[]) => ({ parts });
    const part = (category: string, amount: number | null): CategoryPart => ({ category, amount });
    const deals = {
        now: [deal(part('CRM', 70_800.1), part('AMC', 47_200.2)), deal(part('', 45_000), part('CRM', null)), deal(part('CRM', 0.7))],
        before: [deal(part('AMC', 10))],
    };

    it('bring in what was won, each deal once in each of its parts', () => {
        const groups = groupByCategory(deals, false);
        assert.deepEqual(Object.fromEntries(groups), {
            CRM: { now: { count: 2, amount: 70_800.8 }, before: { count: 0, amount: 0 } },
            AMC: { now: { count: 1, amount: 47_200.2 }, before: { count: 1, amount: 10 } },
            '': { now: { count: 1, amount: 45_000 }, before: { count: 0, amount: 0 } },
        });
        // The bars add up to the tile.
        assert.equal([...groups.values()].reduce((sum, { now }) => addMoney(sum, now.amount), 0), 163_001);
    });

    it('count the deals that only name them too, without giving them money', () => {
        const crm = groupByCategory(deals, true).get('CRM');
        assert.deepEqual(crm?.now, { count: 3, amount: 70_800.8 });
    });

    it('leave out a category that is only named when it is money that is counted', () => {
        assert.deepEqual([...groupByCategory({ now: [deal(part('', 45_000), part('Fax', null))], before: [] }, false).keys()], ['']);
    });
});

describe('the people of a figure', () => {
    const counted = (count: number, amount: number) => ({ now: { count, amount }, before: { count: 0, amount: 0 } });

    it('are the ones whose work the viewer sees in full, and nobody', () => {
        // The viewer sees all of Asha's deals, and one of Divya's that they created themselves.
        const groups = new Map([['asha', counted(2, 100.1)], ['Asha, divya', counted(1, 50.2)], ['divya', counted(1, 9)], ['', counted(3, 7)]]);
        const shown = peopleInFull(groups, (username) => username === 'asha');
        assert.deepEqual(Object.fromEntries(shown), { asha: counted(3, 150.3), '': counted(3, 7) });
        assert.deepEqual([...peopleInFull(groups, () => true).keys()], ['asha', 'divya', '']);
    });
});

describe('the open pipeline by stage', () => {
    const option = (value: string, sortOrder: number, isActive = true, label = value) => ({ value, label, sortOrder, isActive });
    const OPTIONS = [
        option('Demo', 2),
        option('Closed Won', 5),
        option('Qualification', 1, true, 'New'),
        option('Negotiation', 3),
        option('On Hold', 4, false),
        option('Closed Lost', 6),
        option('Pilot', 7, false),
    ];
    const held = (stage: string, count: number, amount: number): StageCount => ({ stage, count, amount });
    const labelOf = (stage: string) => OPTIONS.find((other) => other.value === stage)?.label ?? stage;

    it('shows the stages of the dropdown in their order, empty ones too, and never one that closes a deal', () => {
        const stages = stagesOf(OPTIONS, [held('Negotiation', 2, 300)], [], labelOf);
        assert.deepEqual(stages.map(({ key, label, count }) => [key, label, count]), [
            ['Qualification', 'New', 0],
            ['Demo', 'Demo', 0],
            ['Negotiation', 'Negotiation', 2],
        ]);
        assert.deepEqual(stages[0], { key: 'Qualification', label: 'New', count: 0, amount: 0, quiet: { count: 0, amount: 0 } });
    });

    it('puts stages the dropdown lost last, so that the stages hold every open deal', () => {
        const open = [held('Verbal Yes', 3, 90), held('Demo', 1, 10), held('', 1, 5), held('On Hold', 2, 20.5)];
        const stages = stagesOf(OPTIONS, open, [], labelOf);
        assert.deepEqual(stages.map(({ key, label }) => [key, label]), [
            ['Qualification', 'New'],
            ['Demo', 'Demo'],
            ['Negotiation', 'Negotiation'],
            ['', 'Not set'],
            ['On Hold', 'On Hold'],
            ['Verbal Yes', 'Verbal Yes'],
        ]);
        assert.deepEqual([stages.reduce((sum, { count }) => sum + count, 0), stages.reduce((sum, { amount }) => addMoney(sum, amount), 0)], [7, 125.5]);
    });

    it('knows a stage written another way, and which of its deals went quiet', () => {
        const [, demo] = stagesOf(OPTIONS, [held('demo ', 4, 400)], [held('DEMO', 1, 150)], labelOf);
        assert.deepEqual(demo, { key: 'Demo', label: 'Demo', count: 4, amount: 400, quiet: { count: 1, amount: 150 } });
    });
});

describe('what people won for their goals', () => {
    it('counts a shared deal for each of its people, in the month it was won', () => {
        const won = actualsOf([
            { owner: 'asha', month: '2026-12', amount: 100.1 },
            { owner: 'Ravi, ASHA ', month: '2026-12', amount: 50.2 },
            { owner: 'asha', month: '2026-11', amount: 7 },
            { owner: null, month: '2026-12', amount: 1000 },
        ]);
        assert.deepEqual([won('Asha', '2026-12'), won('ravi', '2026-12'), won('asha', '2026-11'), won('asha', '2026-10')], [150.3, 50.2, 7, 0]);
    });
});

describe('a quotation by its Valid Until', () => {
    it('is about to expire up to the day itself and has lapsed after it', () => {
        assert.deepEqual(quoteStands({ day: '2026-12-22' }, '2026-12-22'), { state: 'expires', tone: 'warn', day: '2026-12-22' });
        assert.deepEqual(quoteStands({ day: '2026-12-29' }, '2026-12-22'), { state: 'expires', tone: 'warn', day: '2026-12-29' });
        assert.deepEqual(quoteStands({ day: '2026-12-21' }, '2026-12-22'), { state: 'lapsed', tone: 'bad', day: '2026-12-21' });
    });
});

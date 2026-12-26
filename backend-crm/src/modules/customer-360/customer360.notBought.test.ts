import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { marketOf, notBoughtOf, type NotBoughtRead } from './customer360.notBought.js';

/** A row as SQL Server groups them: `null` for all of them. */
const row = (nature: string | null, category: string | null, customers: number) => ({ nature, category, anyNature: Number(nature === null), anyCategory: Number(category === null), customers });
const MARKET = marketOf(
    [
        row(null, null, 40),
        row(null, 'TallyPrime', 38),
        row(null, 'Tally On Cloud', 20),
        row('Manufacturing', null, 15),
        row('Manufacturing', 'TallyPrime', 14),
        row('Manufacturing', 'Tally On Cloud', 9),
        row('Manufacturing', 'Tally Training', 5),
        row('Manufacturing', 'CredFlow', 5),
        row('Manufacturing', 'Zoho', 1),
        row('Manufacturing', 'Data Warehouse', 6),
        row('Trading', null, 3),
        row('Trading', 'Tally Training', 3),
        // Customers without a Nature of Business.
        { nature: null, category: null, anyNature: 0, anyCategory: 1, customers: 22 },
    ],
    ['TallyPrime', 'Tally On Cloud', 'Tally Training', 'CredFlow', 'Zoho', null],
);
const CATEGORIES = ['Zoho', 'Tally Training', 'Tally On Cloud', 'TallyPrime', 'Data Warehouse', 'CredFlow'].map((value) => ({ value, label: value }));
const read = (more: Partial<NotBoughtRead> = {}) => notBoughtOf({ nature: 'Manufacturing', bought: new Set(['tallyprime']), offered: new Map(), categories: CATEGORIES, ...more }, MARKET);
const names = (found: ReturnType<typeof read>) => found?.products.map(({ category, customers }) => [category, customers]);

describe('what similar customers bought', () => {
    it('is listed without what the customer has, the most bought first', () => {
        const found = read();
        assert.deepEqual(names(found), [
            ['Tally On Cloud', 9],
            ['CredFlow', 5],
            ['Tally Training', 5],
        ]);
    });

    it('is out of the others with the same Nature of Business, however it is written', () => {
        assert.deepEqual([read()?.nature, read()?.customers], ['Manufacturing', 14]);
        assert.equal(read({ nature: ' manufacturing ' })?.customers, 14);
        // Who bought nothing yet isn't one of the fifteen.
        assert.equal(read({ bought: new Set() })?.customers, 15);
    });

    it('is out of all customers when too few are similar, or nothing is known', () => {
        for (const nature of ['Trading', 'Education', '', null]) {
            const found = read({ nature });
            assert.deepEqual([found?.nature, found?.customers, names(found)], [null, 39, [['Tally On Cloud', 20]]], String(nature));
        }
    });

    it('leaves out what a single customer bought, and what is no longer sold', () => {
        const listed = names(read())!.flat();
        assert.equal(listed.includes('Zoho'), false);
        assert.equal(listed.includes('Data Warehouse'), false);
    });

    it('says what is offered already', () => {
        const offered = { as: 'quotation', record: { module: 'quotations', id: 'Q1' } } as const;
        assert.deepEqual(
            read({ offered: new Map([['tally on cloud', offered]]) })?.products.map((product) => product.offered),
            [offered, null, null],
        );
    });

    it('is nothing when there is nothing to say', () => {
        assert.equal(read({ bought: new Set(CATEGORIES.map(({ value }) => value.toLowerCase())) }), null);
        assert.equal(notBoughtOf({ nature: null, bought: new Set(), offered: new Map(), categories: CATEGORIES }, marketOf([row(null, null, 4), row(null, 'TallyPrime', 4)], ['TallyPrime'])), null);
        assert.equal(notBoughtOf({ nature: null, bought: new Set(), offered: new Map(), categories: CATEGORIES }, marketOf([], [])), null);
    });
});

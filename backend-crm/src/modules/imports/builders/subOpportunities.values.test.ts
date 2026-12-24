import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { requestedLineOf, subOpportunityLineCells } from './subOpportunities.values.js';

const lines = [
    { id: 'l1', productName: 'TallyPrime Silver' },
    { id: 'l2', productName: 'Data Migration' },
    { id: 'l3', productName: 'Tally Cloud' },
    { id: 'l4', productName: 'Tally Cloud' },
];
const billing = new Map([
    ['l1', { billBy: 'quantity' as const, left: 3 }],
    ['l2', { billBy: 'amount' as const, left: 25_000 }],
    ['l3', { billBy: 'quantity' as const, left: 0 }],
    ['l4', { billBy: 'quantity' as const, left: 2 }],
]);
const request = (values: Record<string, string>, left = billing) => requestedLineOf(subOpportunityLineCells(values), lines, left);

describe('sub-opportunities import: the line a row bills (CRM-693)', () => {
    it('no Product bills everything left', () => {
        assert.equal(request({}), undefined);
    });

    it('a Quantity or Amount needs its Product', () => {
        assert.throws(() => request({ lineQuantity: '1' }), /Product is required/);
        assert.throws(() => request({ lineAmount: '500' }), /Product is required/);
    });

    it('finds the product by name in any case and spacing; blank bills what is left of it', () => {
        assert.deepEqual(request({ lineProduct: ' tallyprime   silver ', lineQuantity: '2' }), [{ parentLineItemId: 'l1', quantity: 2 }]);
        assert.deepEqual(request({ lineProduct: 'TallyPrime Silver' }), [{ parentLineItemId: 'l1', quantity: 3 }]);
        assert.throws(() => request({ lineProduct: 'Printer' }), /'Printer' is not on this opportunity/);
    });

    it('a service is billed by amount, any other line by quantity', () => {
        assert.deepEqual(request({ lineProduct: 'Data Migration', lineAmount: '10,000' }), [{ parentLineItemId: 'l2', amount: 10_000 }]);
        assert.deepEqual(request({ lineProduct: 'Data Migration' }), [{ parentLineItemId: 'l2', amount: 25_000 }]);
        assert.throws(() => request({ lineProduct: 'Data Migration', lineQuantity: '1' }), /fill Amount instead of Quantity/);
        assert.throws(() => request({ lineProduct: 'TallyPrime Silver', lineAmount: '1' }), /fill Quantity instead of Amount/);
    });

    it('refuses a part that is not above 0', () => {
        for (const cell of ['0', '-1', 'two']) assert.throws(() => request({ lineProduct: 'TallyPrime Silver', lineQuantity: cell }));
    });

    it('takes the line with something left when a product is on two; refuses none left or several', () => {
        assert.deepEqual(request({ lineProduct: 'Tally Cloud' }), [{ parentLineItemId: 'l4', quantity: 2 }]);
        assert.throws(() => request({ lineProduct: 'Tally Cloud' }, new Map([...billing, ['l4', { billBy: 'quantity' as const, left: 0 }]])), /Nothing is left to bill/);
        assert.throws(() => request({ lineProduct: 'Tally Cloud' }, new Map([...billing, ['l3', { billBy: 'quantity' as const, left: 1 }]])), /on 2 lines/);
    });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isClosedWon, lineSerialIssues, opportunityTallySerial, serialRequiredMessage, serialsToStore } from './opportunity.tallySerials.js';

const gold = { productId: 'p-gold', productName: 'TallyPrime Gold' };
const amc = { productId: 'p-amc', productName: 'Tally AMC' };

describe('lineSerialIssues (CRM-390 / CRM-391)', () => {
    it('checks a typed serial: 9 digits starting with 7', () => {
        const issues = lineSerialIssues([{ ...gold, tallySerialNo: '712345678' }, { ...amc, tallySerialNo: '61234' }], { salesStage: 'Demo', required: new Set() });
        assert.deepEqual(issues, [{ path: ['lineItems', '1', 'tallySerialNo'], message: 'Tally Serial No must be exactly 9 digits (you entered 5).' }]);
    });

    it('lets a serial saved before the rule keep saving', () => {
        assert.deepEqual(lineSerialIssues([{ ...gold, tallySerialNo: 'TS-0042' }], { salesStage: 'Closed Won', required: new Set(['p-gold']), saved: new Set(['TS-0042']) }), []);
    });

    it('asks for the serial at Closed Won only, and only for products that need one', () => {
        const lines = [gold, amc];
        assert.deepEqual(lineSerialIssues(lines, { salesStage: 'Negotiation', required: new Set(['p-gold']) }), []);
        assert.deepEqual(lineSerialIssues(lines, { salesStage: ' Closed Won ', required: new Set(['p-gold']) }), [
            { path: ['lineItems', '0', 'tallySerialNo'], message: serialRequiredMessage('TallyPrime Gold') },
        ]);
        assert.equal(serialRequiredMessage('TallyPrime Gold'), 'Tally Serial No is required for TallyPrime Gold when Sales Stage is Closed Won.');
    });
});

describe('serialsToStore (CRM-392)', () => {
    const won = { salesStage: 'Closed Won', isDeleted: false, organizationId: 'org-1' };

    it('stores each line serial once, in line order, with its product', () => {
        const stored = serialsToStore({
            ...won,
            lineItems: [
                { ...amc, tallySerialNo: '722222222', sortOrder: 1 },
                { ...gold, tallySerialNo: ' 711111111 ', sortOrder: 0 },
                { ...amc, tallySerialNo: '711111111', sortOrder: 2 },
                { ...amc, tallySerialNo: '', sortOrder: 3 },
            ],
        });
        assert.deepEqual(stored, [
            { serialNo: '711111111', productId: 'p-gold', productName: 'TallyPrime Gold' },
            { serialNo: '722222222', productId: 'p-amc', productName: 'Tally AMC' },
        ]);
    });

    it('stores nothing unless the live opportunity is Closed Won with an organization', () => {
        const lineItems = [{ ...gold, tallySerialNo: '711111111' }];
        assert.deepEqual(serialsToStore({ ...won, salesStage: 'PO', lineItems }), []);
        assert.deepEqual(serialsToStore({ ...won, isDeleted: true, lineItems }), []);
        assert.deepEqual(serialsToStore({ ...won, organizationId: null, lineItems }), []);
        assert.equal(isClosedWon('Closed Won '), true);
    });

    it('keeps the serial of an opportunity saved before CRM-390 without line items', () => {
        assert.deepEqual(serialsToStore({ ...won, tallySerialNo: '733333333', lineItems: [] }), [{ serialNo: '733333333', productId: null, productName: null }]);
        // With lines, the lines' serials count (the migration moved the old value onto the first one).
        assert.deepEqual(serialsToStore({ ...won, tallySerialNo: '733333333', lineItems: [gold] }), []);
    });
});

describe('opportunityTallySerial', () => {
    it("is the first line's serial, else the legacy value", () => {
        assert.equal(opportunityTallySerial({ tallySerialNo: '700000000', lineItems: [{ tallySerialNo: '' }, { tallySerialNo: '711111111' }] }), '711111111');
        assert.equal(opportunityTallySerial({ tallySerialNo: ' 700000000 ', lineItems: [] }), '700000000');
        assert.equal(opportunityTallySerial({}), '');
    });
});

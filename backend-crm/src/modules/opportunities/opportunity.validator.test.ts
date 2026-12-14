import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { defaultCommissionType, hasCommission, opportunityInputSchema } from './opportunity.validator.js';
import { toOpportunityData } from './opportunity.mapper.js';

const links = { organization: { id: null, name: 'ACME TRADERS' }, contact: { id: null, name: 'Ravi Kumar' } };
const totals = { totalAmount: 0, totalDiscount: 0, subtotal: 0, actualBeforeTax: 0, totalTax: 0, roundOffAmount: 0, grandTotal: 0 };

const base = {
    contact: 'Ravi Kumar',
    organizationName: 'ACME TRADERS',
    contactNumber: '9811234567',
    salesStage: 'Qualification',
    assignedTo: 'admin',
};

describe('opportunity commission', () => {
    it('stays empty when not picked, never turned into No (CRM-495)', () => {
        const input = opportunityInputSchema.parse(base);
        assert.equal(input.commission, undefined);
        assert.equal(input.commissionAmount, undefined);
        // An edit of a record saved without one (the form and the API send it back blank).
        for (const blank of ['', null]) assert.equal(opportunityInputSchema.parse({ ...base, commission: blank }).commission, undefined);
        assert.equal(toOpportunityData(opportunityInputSchema.parse({ ...base, commission: '' }), links, totals, null).commission, null);
    });

    it('keeps a picked Yes or No', () => {
        assert.equal(opportunityInputSchema.parse({ ...base, commission: 'Yes', commissionAmount: 100 }).commission, 'Yes');
        assert.equal(toOpportunityData(opportunityInputSchema.parse({ ...base, commission: 'No' }), links, totals, null).commission, 'No');
    });

    it('reads the amount as a number (Field Rules ask for it and check it is above 0)', () => {
        assert.equal(opportunityInputSchema.parse({ ...base, commission: 'Yes', commissionAmount: '2500' }).commissionAmount, 2500);
    });

    it('only accepts Yes or No', () => {
        assert.equal(opportunityInputSchema.safeParse({ ...base, commission: 'Standard (10%)' }).success, false);
    });
});

describe('opportunity commission type', () => {
    it('defaults to Self up to 1,000 and Other above', () => {
        assert.equal(defaultCommissionType(1000), 'Self');
        assert.equal(defaultCommissionType(250), 'Self');
        assert.equal(defaultCommissionType(1000.01), 'Other');
        assert.equal(hasCommission({ commission: 'No', commissionAmount: 500 }), false);
        assert.equal(hasCommission({ commission: 'Yes' }), false);
    });

    it('fills the type from the amount and stores the bank details sent (Field Rules empty them while hidden)', () => {
        const small = toOpportunityData(opportunityInputSchema.parse({ ...base, commission: 'Yes', commissionAmount: 800 }), links, totals, null);
        assert.equal(small.commissionType, 'Self');
        assert.equal(small.bankName, null);
        const large = toOpportunityData(
            opportunityInputSchema.parse({ ...base, commission: 'Yes', commissionAmount: 5000, bankName: 'HDFC Bank', ifscCode: 'hdfc0001234', panNumber: 'abcde1234f' }),
            links,
            totals,
            null,
        );
        assert.equal(large.commissionType, 'Other');
        assert.equal(large.bankName, 'HDFC Bank');
        assert.equal(large.ifscCode, 'HDFC0001234');
        // Not editable: a type sent with the save gives way to the amount's.
        const picked = toOpportunityData(opportunityInputSchema.parse({ ...base, commission: 'Yes', commissionAmount: 800, commissionType: 'Other' }), links, totals, null);
        assert.equal(picked.commissionType, 'Self');
        const none = toOpportunityData(opportunityInputSchema.parse({ ...base, commission: 'No', commissionType: 'Other' }), links, totals, null);
        assert.equal(none.commissionType, null);
    });

    it('rejects a type other than Self or Other and a malformed PAN', () => {
        assert.equal(opportunityInputSchema.safeParse({ ...base, commission: 'Yes', commissionAmount: 10, commissionType: 'Partner' }).success, false);
        assert.equal(opportunityInputSchema.safeParse({ ...base, panNumber: 'ABC' }).success, false);
    });
});

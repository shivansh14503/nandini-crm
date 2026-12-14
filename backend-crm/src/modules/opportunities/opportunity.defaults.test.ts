import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { commissionDefaultFrom } from './opportunity.defaults.js';

const configs = (options: { value: string; isActive?: boolean; isDefault?: boolean }[]) => ({
    categories: [
        { key: 'opportunity_type', options: [{ value: 'New Business', isActive: true, isDefault: true }] },
        { key: 'opportunity_commission', options: options.map((o) => ({ isActive: true, isDefault: false, ...o })) },
    ],
});

describe('commissionDefaultFrom (CRM-495)', () => {
    it("is the admin's default option", () => {
        assert.equal(commissionDefaultFrom(configs([{ value: 'No', isDefault: true }, { value: 'Yes' }])), 'No');
        assert.equal(commissionDefaultFrom(configs([{ value: 'No' }, { value: 'Yes', isDefault: true }])), 'Yes');
    });

    it('is none when the dropdown has no default, so a new opportunity starts empty', () => {
        assert.equal(commissionDefaultFrom(configs([{ value: 'No' }, { value: 'Yes' }])), undefined);
    });

    it('ignores an archived default and a missing dropdown', () => {
        assert.equal(commissionDefaultFrom(configs([{ value: 'No', isDefault: true, isActive: false }, { value: 'Yes' }])), undefined);
        assert.equal(commissionDefaultFrom({ categories: [] }), undefined);
    });
});

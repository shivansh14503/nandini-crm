import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { opportunityLabel } from './opportunityLabel.js';

describe('opportunityLabel', () => {
    it('reads the products, else the organization', () => {
        assert.equal(opportunityLabel({ productCategoryJson: '["A","B"]', organizationName: 'Org' }), 'A, B');
        assert.equal(opportunityLabel({ productCategoryJson: null, organizationName: 'Org' }), 'Org');
    });

    it('cuts a long product list to the 200-character label columns by default (contracts and activities)', () => {
        const products = JSON.stringify(Array.from({ length: 30 }, (_, i) => `Product category number ${i + 1}`));
        const label = opportunityLabel({ productCategoryJson: products, organizationName: 'Org' });
        assert.equal(label.length <= 200, true);
        assert.equal(label.endsWith('…'), true);
    });
});

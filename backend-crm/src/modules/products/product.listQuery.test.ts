import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { activeOptionValues, productPills, recentlyAddedCutoff, RECENTLY_ADDED_PILL } from './product.listQuery.js';

const option = (value: string, sortOrder: number, isActive = true) => ({ value, sortOrder, isActive });
const configs = {
    categories: [
        { key: 'product_status', options: [option('Inactive', 2), option('Active', 1)] },
        { key: 'product_type', options: [option('Services', 3), option('Old', 1, false), option('Software', 2)] },
    ],
} as unknown as Parameters<typeof productPills>[0];

describe('product list pills', () => {
    it('lists active options in admin order', () => {
        assert.deepEqual(activeOptionValues(configs, 'product_type'), ['Software', 'Services']);
        assert.deepEqual(activeOptionValues(configs, 'missing'), []);
    });

    it('builds one pill per status and active type option, then Recently Added', () => {
        assert.deepEqual(productPills(configs), ['status:Active', 'status:Inactive', 'type:Software', 'type:Services', RECENTLY_ADDED_PILL]);
    });

    it('Recently Added is a rolling 7 × 24 h window', () => {
        assert.equal(recentlyAddedCutoff(Date.UTC(2026, 10, 28, 12)).toISOString(), '2026-11-21T12:00:00.000Z');
    });
});

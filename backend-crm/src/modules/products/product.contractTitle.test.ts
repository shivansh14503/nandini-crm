import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toProductData } from './product.mapper.js';
import { productInputSchema } from './product.validator.js';

describe('product Contract Title (CRM-466)', () => {
    const base = { productName: 'Tally AMC Gold' };

    it('is left to the Field Rules: the input takes it with either Contract Create (CRM-607)', () => {
        assert.equal(productInputSchema.safeParse({ ...base, contractCreate: 'Yes', contractTitle: '' }).success, true);
        const input = productInputSchema.parse({ ...base, contractCreate: 'No', contractTitle: 'Tally AMC' });
        assert.equal(toProductData(input).contractTitle, 'Tally AMC');
    });

    it('is stored trimmed with Contract Create Yes', () => {
        const input = productInputSchema.parse({ ...base, contractCreate: 'Yes', contractTitle: ' Tally AMC ' });
        assert.equal(toProductData(input).contractTitle, 'Tally AMC');
    });
});

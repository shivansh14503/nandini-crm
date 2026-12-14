import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toProductData } from './product.mapper.js';
import { productInputSchema } from './product.validator.js';

describe('product Contract Title (CRM-466)', () => {
    const base = { productName: 'Tally AMC Gold' };

    it('is required while Contract Create is Yes', () => {
        const result = productInputSchema.safeParse({ ...base, contractCreate: 'Yes', contractTitle: '  ' });
        assert.equal(result.success, false);
        assert.deepEqual(result.error?.issues.map((i) => i.path.join('.')), ['contractTitle']);
        assert.equal(productInputSchema.safeParse({ ...base, contractCreate: 'Yes', contractTitle: 'Tally AMC' }).success, true);
    });

    it('is optional with Contract Create No, and not stored then', () => {
        const input = productInputSchema.parse({ ...base, contractCreate: 'No', contractTitle: 'Tally AMC' });
        assert.equal(toProductData(input).contractTitle, null);
    });

    it('is stored trimmed with Contract Create Yes', () => {
        const input = productInputSchema.parse({ ...base, contractCreate: 'Yes', contractTitle: ' Tally AMC ' });
        assert.equal(toProductData(input).contractTitle, 'Tally AMC');
    });
});

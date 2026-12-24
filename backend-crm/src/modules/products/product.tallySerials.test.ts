import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toProductData } from './product.mapper.js';
import { productInputSchema, type ProductInput } from './product.validator.js';

describe('product Tally Serial options (CRM-702)', () => {
    it('are stored as No when the Field Rules emptied them with Show Tally Serial No', () => {
        // What the "clear" of a hidden field leaves in the input (customFieldValidator.ts `clearedValue`).
        const input = { ...productInputSchema.parse({ productName: 'Tally AMC Gold' }), tallySerialRequired: null, multipleTallySerials: null } as unknown as ProductInput;
        const data = toProductData(input);
        assert.deepEqual([data.showTallySerial, data.tallySerialRequired, data.multipleTallySerials], ['No', 'No', 'No']);
    });
});

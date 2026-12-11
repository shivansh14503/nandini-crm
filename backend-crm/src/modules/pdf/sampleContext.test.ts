import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_DISPLAY_FORMATS } from '../company-formats/core/displayFormats.js';
import type { ContextBuildInput } from './contexts/contextTypes.js';
import { DEFAULT_THEME } from './document/index.js';
import { buildFieldRegistry } from './fieldRegistry.js';
import { PDF_SAMPLE_KEYS } from './pdf.types.js';
import { previewBodySchema } from './pdfTemplate.validator.js';
import { buildSampleQuotationContext } from './sampleContext.js';

const input: ContextBuildInput = {
    registry: buildFieldRegistry('QUOTATION', { record: [], product: [] }),
    theme: DEFAULT_THEME,
    logoDataUri: '',
    customFields: [],
    productCustomFields: [],
    generatedBy: 'tester',
    timeZone: 'Asia/Kolkata',
    formats: DEFAULT_DISPLAY_FORMATS,
};

describe('PDF preview samples', () => {
    it('builds every sample, the standard one by default', () => {
        const lines = Object.fromEntries(PDF_SAMPLE_KEYS.map((key) => [key, buildSampleQuotationContext(input, key).lineItems.length]));
        assert.deepEqual(lines, { standard: 3, long: 40, foreign: 3, noBank: 3, sparse: 0 });
        assert.deepEqual(buildSampleQuotationContext(input), buildSampleQuotationContext(input, 'standard'));
        assert.match(JSON.stringify(buildSampleQuotationContext(input, 'foreign').quotation), /USD/);
        assert.deepEqual(buildSampleQuotationContext(input, 'noBank').company.bankAccounts, []);
        assert.equal(buildSampleQuotationContext(input, 'sparse').customer.contactName, '');
    });

    it('takes a known sample key in a preview request', () => {
        const body = { module: 'QUOTATION', document: {} };
        const sampleIssue = (sample: unknown) => previewBodySchema.safeParse({ ...body, sample }).error?.issues.some((issue) => issue.path[0] === 'sample') ?? false;
        assert.equal(sampleIssue('long'), false);
        assert.equal(sampleIssue(''), false);
        assert.equal(sampleIssue('other'), true);
    });
});

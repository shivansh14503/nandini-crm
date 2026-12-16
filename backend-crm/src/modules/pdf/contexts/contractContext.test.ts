import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_DISPLAY_FORMATS } from '../../company-formats/core/displayFormats.js';
import { blankDocument, blockFactoryInputOf, createBlock, createSection, DEFAULT_THEME, documentSchema, preflight, validateDocumentRefs } from '../document/index.js';
import { buildFieldRegistry } from '../fieldRegistry.js';
import { registryRefs } from '../pdfTemplate.service.js';
import { contractTemplate } from '../systemTemplates/contract.js';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import type { ContextBuildInput } from './contextTypes.js';
import { assembleContractContext, buildSampleContractContext, SAMPLE_CONTRACT, sampleContractSource } from './contractContext.js';

const CUSTOM = [{ fieldKey: 'cf_site', label: 'Site', fieldType: 'text' }];
const REGISTRY = buildFieldRegistry('CONTRACT', { record: CUSTOM, product: [] });
const QUOTATION_REGISTRY = buildFieldRegistry('QUOTATION', { record: [], product: [] });
const input: ContextBuildInput = {
    registry: REGISTRY,
    theme: { ...DEFAULT_THEME, companyName: 'Template Co.' },
    logoDataUri: '',
    customFields: CUSTOM,
    productCustomFields: [],
    generatedBy: 'test',
    timeZone: 'Asia/Kolkata',
    formats: DEFAULT_DISPLAY_FORMATS,
};

describe('contract PDF context (CRM-433)', () => {
    it('prints the contract, its customer and its contract manager', () => {
        const ctx = buildSampleContractContext(input);
        const contract = ctx.contract as Record<string, string>;
        assert.equal(contract.contractNumber, 'CTR-00018');
        assert.equal(contract.contractType, 'AMC, Renewal');
        assert.equal(contract.contractValue, '₹54,000.00');
        assert.equal(contract.startDate, '01 Apr 2026');
        assert.equal(ctx.record, ctx.contract);
        assert.equal(ctx.customer.organizationName, 'Shree Ganesh Textiles Pvt. Ltd.');
        assert.equal(ctx.billing.full, 'Plot 14, GIDC Industrial Estate, Phase II\nSurat, Gujarat - 394230\nIndia');
        // The contract manager is also the record owner a Signature block prints.
        assert.equal(ctx.salesPerson, ctx.contractManager);
        assert.equal(ctx.salesPerson.fullName, 'Priya Sharma');
        assert.equal(ctx.custom.cf_site, 'Sample Site');
        assert.deepEqual(ctx.raw?.['contract.endDate'], { kind: 'date', value: '2027-03-31' });
        assert.deepEqual(ctx.raw?.['contract.contractValue'], { kind: 'amount', value: 54000 });
        assert.deepEqual(ctx.lineItems, []);
    });

    it('prints the principal company when there is one, else the template company details', () => {
        assert.equal(buildSampleContractContext(input).company.companyName, 'Template Co.');
        const issuer = { companyName: 'Nandini Infosys Pvt. Ltd.', gstNumber: '06AABCN1234A1Z5', pan: '', phone: '', email: '', website: '', address: 'Gurugram', state: 'Haryana', logoAssetKey: '', sealAssetKey: '', brandColor: '', bankAccounts: [] };
        const ctx = assembleContractContext({ ...sampleContractSource(SAMPLE_CONTRACT, {}, 'standard'), issuer }, input);
        assert.equal(ctx.company.companyName, 'Nandini Infosys Pvt. Ltd.');
        assert.equal(ctx.company.fromCompanyDetails, true);
        assert.deepEqual(ctx.company.bankAccounts, []);
    });

    it('leaves the blanks of a sparse contract empty', () => {
        const ctx = buildSampleContractContext(input, 'sparse');
        const contract = ctx.contract as Record<string, string>;
        assert.equal(contract.contractValue, '');
        assert.equal(contract.endDate, '');
        assert.equal(ctx.billing.full, '');
        assert.equal(ctx.customList.length, 0);
    });

    it('builds the Contract template from known fields, without Check warnings', () => {
        const doc = documentSchema.parse(JSON.parse(JSON.stringify(contractTemplate.build())));
        assert.deepEqual(preflight(doc, registryRefs(REGISTRY)).map((issue) => issue.message), []);
    });

    it('refuses quotation-only blocks in a contract template', () => {
        const doc = blankDocument(blockFactoryInputOf(REGISTRY));
        assert.deepEqual(validateDocumentRefs(doc, registryRefs(REGISTRY)), [], 'a blank contract is valid');
        doc.body.push(createSection([100], [[createBlock('totals', QUOTATION_FACTORY)]]));
        assert.deepEqual(validateDocumentRefs(doc, registryRefs(REGISTRY)).map((i) => i.message), ["This block shows line items, totals or terms, which this module's records don't have."]);
        assert.deepEqual(validateDocumentRefs(doc, registryRefs(QUOTATION_REGISTRY)), []);
    });

    it('starts new blocks with contract fields', () => {
        const factory = blockFactoryInputOf(REGISTRY);
        assert.equal(blankDocument(factory).body.length, 1, 'no line items');
        assert.equal(createBlock('field', factory).props.path, 'contract.contractNumber');
        assert.deepEqual(
            createBlock('detailsList', factory).props.rows.map((r) => r.path),
            ['contract.contractNumber', 'contract.startDate', 'contract.endDate'],
        );
        assert.equal(createBlock('code', factory).props.value, '{contract.contractNumber}');
        // Quotations keep their defaults.
        assert.equal(createBlock('field', QUOTATION_FACTORY).props.label, 'Quotation No.');
        assert.deepEqual(createBlock('field', blockFactoryInputOf(QUOTATION_REGISTRY)).props, createBlock('field', QUOTATION_FACTORY).props);
    });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_DISPLAY_FORMATS } from '../../company-formats/core/displayFormats.js';
import { blankDocument, blockFactoryInputOf, createBlock, createSection, DEFAULT_THEME, documentSchema, preflight, validateDocumentRefs } from '../document/index.js';
import { buildFieldRegistry } from '../fieldRegistry.js';
import { PDF_MODULE_ADAPTERS } from '../moduleAdapters.js';
import type { PdfFieldRegistry, PdfModule } from '../pdf.types.js';
import { registryRefs } from '../pdfTemplate.service.js';
import { RECORD_TEMPLATES } from '../systemTemplates/records.js';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import type { ContextBuildInput } from './contextTypes.js';
import { requirementLines } from './developmentProjectContext.js';
import { amountValue, dateValue, formatRecordValues, listValue, wallClockValue, yesNoValue } from './recordContext.js';

/** The record modules of CRM-442. */
const MODULES: PdfModule[] = ['OPPORTUNITY', 'LEAD', 'ORGANIZATION', 'CONTACT', 'TICKET', 'DEVELOPMENT_PROJECT'];
const CUSTOM = [{ fieldKey: 'cf_site', label: 'Site', fieldType: 'text' }];
const registryOf = (module: PdfModule): PdfFieldRegistry => buildFieldRegistry(module, { record: CUSTOM, product: [] });
const inputOf = (module: PdfModule): ContextBuildInput => ({
    registry: registryOf(module),
    theme: { ...DEFAULT_THEME, companyName: 'Template Co.' },
    logoDataUri: '',
    customFields: CUSTOM,
    productCustomFields: [],
    generatedBy: 'test',
    timeZone: 'Asia/Kolkata',
    formats: DEFAULT_DISPLAY_FORMATS,
});
const sampleOf = (module: PdfModule, sample: 'standard' | 'sparse' | 'long' | 'noBank' = 'standard') => PDF_MODULE_ADAPTERS[module].buildSampleContext(inputOf(module), sample);

/** Does the context hold a value (even a blank one) at the path? */
function hasPath(ctx: object, path: string): boolean {
    let current: unknown = ctx;
    for (const part of path.split('.')) {
        if (current === null || typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, part)) return false;
        current = (current as Record<string, unknown>)[part];
    }
    return true;
}

describe('record PDF contexts (CRM-442)', () => {
    it('formats each kind of value and keeps the raw dates and amounts', () => {
        const { record, raw } = formatRecordValues(
            'lead',
            'id-1',
            {
                plain: 'As typed',
                day: dateValue('2026-11-24'),
                blankDay: dateValue(null),
                followup: wallClockValue('2026-11-24', '11:30'),
                oddTime: wallClockValue('2026-11-24', 'after lunch'),
                amount: amountValue(45000),
                noAmount: amountValue(null),
                list: listValue(['Tally Prime', '', 'Tally on Cloud']),
                flag: yesNoValue(false),
            },
            DEFAULT_DISPLAY_FORMATS,
        );
        assert.deepEqual(record, {
            id: 'id-1',
            plain: 'As typed',
            day: '24 Nov 2026',
            blankDay: '',
            followup: '24 Nov 2026, 11:30',
            oddTime: '24 Nov 2026 after lunch',
            amount: '₹45,000.00',
            noAmount: '',
            list: 'Tally Prime, Tally on Cloud',
            flag: 'No',
        });
        assert.deepEqual(raw['lead.day'], { kind: 'date', value: '2026-11-24' });
        assert.deepEqual(raw['record.followup'], { kind: 'date', value: '2026-11-24' });
        assert.deepEqual(raw['lead.amount'], { kind: 'amount', value: 45000 });
        assert.equal(raw['lead.noAmount'], undefined);
        assert.equal(wallClockValue(null, '10:00'), '', 'no date, nothing printed');
    });

    for (const module of MODULES) {
        it(`${module}: every Insert-field path is in the sample record`, () => {
            const ctx = sampleOf(module);
            const missing = registryOf(module)
                .fields.map((f) => f.path)
                .filter((path) => !hasPath(ctx, path));
            assert.deepEqual(missing, []);
            assert.equal(ctx.custom.cf_site, 'Sample Site');
            assert.equal(ctx.company.companyName, 'Template Co.', 'the template company details without a principal company');
        });

        it(`${module}: the sparse sample leaves its blanks empty`, () => {
            const ctx = sampleOf(module, 'sparse');
            assert.equal(ctx.billing.full, '');
            assert.equal(ctx.customList.length, 0);
            assert.deepEqual(ctx.company.bankAccounts, []);
        });
    }

    it('prints a ticket, its customer and the engineer it is assigned to', () => {
        const ctx = sampleOf('TICKET');
        const ticket = ctx.ticket as Record<string, string>;
        assert.equal(ticket.ticketNumber, 'TKT-01542');
        assert.equal(ticket.dueDate, '19 Nov 2026, 17:00');
        assert.equal(ticket.amcFlag, 'Yes');
        assert.equal(ctx.record, ctx.ticket);
        assert.equal(ctx.salesPerson, ctx.assignedTo, "a Signature block's record owner is the assignee");
        assert.equal(ctx.customer.organizationName, 'Shree Ganesh Textiles Pvt. Ltd.');
    });

    it("prints a development project's checklist one numbered line per requirement and its developer", () => {
        assert.equal(
            requirementLines([
                { text: 'Invoice print', status: 'Done' },
                { text: 'Stock report', status: 'Open' },
            ]),
            '1. Invoice print (Done)\n2. Stock report (Open)',
        );
        const ctx = sampleOf('DEVELOPMENT_PROJECT');
        assert.equal((ctx.developmentProject as Record<string, string>).projectAmount, '₹45,000.00');
        assert.equal(ctx.salesPerson, ctx.developer);
    });

    it("prints an organization's Tally serial numbers", () => {
        assert.equal((sampleOf('ORGANIZATION').organization as Record<string, string>).tallySerialNos, '765432109, 765432110');
    });

    it("prints an opportunity's products with their Tally serials, totals and amount in words, without terms", () => {
        const ctx = sampleOf('OPPORTUNITY');
        const opportunity = ctx.opportunity as Record<string, string>;
        assert.equal(opportunity.opportunityCode, 'OP-00117');
        assert.equal(ctx.record, ctx.opportunity);
        assert.equal(ctx.quotation, undefined);
        assert.deepEqual(
            ctx.lineItems.map((l) => l.tallySerialNo),
            ['765432109', '765432110', ''],
        );
        assert.ok(String(ctx.totals.grandTotalFormatted).startsWith('₹'));
        assert.ok(String(ctx.totals.amountInWords).startsWith('Rupees'));
        assert.deepEqual(ctx.terms, { paymentTerms: '', paymentTermsDescription: '', termsAndCondition: '', termsAndConditionDescription: '' });
        assert.deepEqual(ctx.raw?.['opportunity.createdAt'], { kind: 'date', value: '2026-11-05' });
        assert.equal(ctx.raw?.['quotation.date'], undefined);
        // An opportunity is always in rupees: its `foreign` sample is the standard one.
        assert.equal(PDF_MODULE_ADAPTERS.OPPORTUNITY.buildSampleContext(inputOf('OPPORTUNITY'), 'foreign').currency, 'INR');
    });

    it('builds every built-in template from known fields, without Check warnings', () => {
        for (const template of RECORD_TEMPLATES) {
            const doc = documentSchema.parse(JSON.parse(JSON.stringify(template.build())));
            assert.deepEqual(preflight(doc, registryRefs(registryOf(template.module))).map((issue) => issue.message), [], template.key);
        }
    });

    it('refuses quotation-only blocks: terms everywhere, line items and totals outside opportunities', () => {
        const terms = createSection([100], [[createBlock('terms', QUOTATION_FACTORY)]]);
        const totals = createSection([100], [[createBlock('totals', QUOTATION_FACTORY)]]);
        const opportunity = registryOf('OPPORTUNITY');
        const doc = blankDocument(blockFactoryInputOf(opportunity));
        assert.deepEqual(validateDocumentRefs({ ...doc, body: [...doc.body, totals] }, registryRefs(opportunity)), []);
        assert.equal(validateDocumentRefs({ ...doc, body: [...doc.body, terms] }, registryRefs(opportunity)).length, 1);
        const lead = registryOf('LEAD');
        const leadDoc = blankDocument(blockFactoryInputOf(lead));
        assert.equal(leadDoc.body.length, 1, 'a lead starts without line items');
        assert.equal(validateDocumentRefs({ ...leadDoc, body: [...leadDoc.body, totals] }, registryRefs(lead)).length, 1);
        assert.equal(createBlock('field', blockFactoryInputOf(lead)).props.path, 'lead.leadCode');
    });
});

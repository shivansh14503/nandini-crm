import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_DISPLAY_FORMATS } from '../../company-formats/core/displayFormats.js';
import { buildFieldRegistry } from '../fieldRegistry.js';
import { buildSampleQuotationContext } from '../sampleContext.js';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { blankDocument, createBlock, createSection, DATE_PATTERNS, DEFAULT_THEME, documentSchema, formatDay, formatFieldValue, isBlankFormat, renderDocument, type Block, type FieldFormat, type PdfDocument } from './index.js';

const env = { locale: 'en-IN', currency: 'INR' };
const customFields = [
    { fieldKey: 'cf_due', label: 'Due', fieldType: 'date' },
    { fieldKey: 'cf_margin', label: 'Margin', fieldType: 'percentage' },
];
const registry = buildFieldRegistry('QUOTATION', { record: customFields, product: [] });
const context = buildSampleQuotationContext({ registry, theme: DEFAULT_THEME, logoDataUri: '', customFields, productCustomFields: [], generatedBy: 'tester', timeZone: 'Asia/Kolkata', formats: DEFAULT_DISPLAY_FORMATS });

function docOf(blocks: Block[]): PdfDocument {
    const doc = blankDocument(QUOTATION_FACTORY);
    doc.body = [createSection([100], [blocks])];
    return doc;
}
const field = (path: string, format?: FieldFormat) => {
    const block = createBlock('field', QUOTATION_FACTORY);
    block.props = { ...block.props, path, showLabel: false, label: '', ...(format ? { format } : {}) };
    return block;
};
const body = (doc: PdfDocument) => renderDocument(doc, context, { mode: 'pdf', assetSrc: () => null }).body;

describe('field format options (CRM-418)', () => {
    it('writes a day in every pattern', () => {
        assert.deepEqual(
            DATE_PATTERNS.map((pattern) => formatDay('2026-11-05', pattern)),
            ['05-Nov-2026', '05 Nov 2026', '5 November 2026', '05/11/2026', '05-11-2026', '11/05/2026', '2026-11-05', 'November 2026'],
        );
        assert.equal(formatDay('not a day', 'DD/MM/YYYY'), '');
    });

    it('leaves a field without a format alone, and formats dates, amounts, numbers and text', () => {
        assert.equal(formatFieldValue('05 Nov 2026', { kind: 'date', value: '2026-11-05' }, undefined, env), '05 Nov 2026');
        assert.equal(formatFieldValue('05 Nov 2026', { kind: 'date', value: '2026-11-05' }, { date: 'D MMMM YYYY', case: 'upper' }, env), '5 NOVEMBER 2026');
        const amount = { kind: 'amount', value: 1234567.5 } as const;
        assert.equal(formatFieldValue('₹12,34,567.50', amount, { decimals: 0 }, env), '₹12,34,568');
        assert.equal(formatFieldValue('₹12,34,567.50', amount, { currency: 'code' }, env), 'INR 12,34,567.50');
        assert.equal(formatFieldValue('₹12,34,567.50', amount, { currency: 'none', decimals: 3 }, { ...env, locale: 'en-US' }), '1,234,567.500');
        assert.equal(formatFieldValue('12.5%', { kind: 'percent', value: 12.5 }, { decimals: 0 }, env), '13%');
        assert.equal(formatFieldValue('acme pvt. ltd', undefined, { case: 'title', prefix: 'M/s ', suffix: '.' }, env), 'M/s Acme Pvt. Ltd.');
        // A date pattern on a text field, or decimals without a raw number, change nothing.
        assert.equal(formatFieldValue('hello', undefined, { date: 'YYYY-MM-DD', decimals: 1 }, env), 'hello');
    });

    it('prints the fallback, without prefix or suffix, when the record has no value', () => {
        assert.equal(formatFieldValue('', undefined, { fallback: 'N/A', prefix: 'Ref: ' }, env), 'N/A');
        assert.equal(formatFieldValue('', undefined, { prefix: 'Ref: ' }, env), '');
        assert.ok(isBlankFormat({}) && isBlankFormat({ prefix: '' }) && !isBlankFormat({ decimals: 0 }));
    });

    it('gives every date and amount field of the registry a raw value in the record context', () => {
        const raw = context.raw ?? {};
        for (const def of registry.fields) {
            if (def.type !== 'date' && def.type !== 'currency') continue;
            assert.ok(raw[def.path], `${def.path} has no raw value`);
            assert.equal(raw[def.path].kind, def.type === 'date' ? 'date' : 'amount', def.path);
        }
    });

    it('applies the format in Field blocks, Details lists and table cells', () => {
        const plain = body(docOf([field('quotation.date'), field('totals.grandTotalFormatted')]));
        const formatted = body(docOf([field('quotation.date', { date: 'YYYY-MM-DD' }), field('totals.grandTotalFormatted', { currency: 'code', prefix: 'Total: ' })]));
        const day = (context.raw ?? {})['quotation.date'].value as string;
        assert.ok(!plain.includes(day) && formatted.includes(day));
        assert.ok(formatted.includes('Total: INR '));

        const details = createBlock('detailsList', QUOTATION_FACTORY);
        details.props.rows = [{ id: 'r1', path: 'quotation.date', label: 'Date', hideIfEmpty: true, format: { date: 'MMMM YYYY' } }, { id: 'r2', path: 'custom.cf_missing', label: 'PO', hideIfEmpty: true, format: { fallback: 'Not given' } }];
        const table = createBlock('table', QUOTATION_FACTORY);
        table.props.body[0].cells[0].parts = [{ id: 'p1', kind: 'field', path: 'quotation.validUntil', label: '', placement: 'below', sizePct: 100, bold: false, italic: false, format: { date: 'DD/MM/YYYY', prefix: 'Till ' } }];
        const doc = docOf([details, table]);
        assert.ok(documentSchema.safeParse(JSON.parse(JSON.stringify(doc))).success);
        const html = body(doc);
        assert.match(html, /[A-Z][a-z]+ \d{4}</);
        assert.ok(html.includes('Not given'), 'a fallback keeps a Hide when empty row');
        assert.match(html, /Till \d{2}\/\d{2}\/\d{4}/);
    });

    it('refuses format values outside the options', () => {
        const doc = docOf([field('quotation.date', { date: 'YYYY-MM-DD' })]);
        const json = JSON.parse(JSON.stringify(doc)) as { body: { columns: { blocks: { props: { format: Record<string, unknown> } }[] }[] }[] };
        json.body[0].columns[0].blocks[0].props.format = { date: 'YY' };
        assert.ok(!documentSchema.safeParse(json).success);
        json.body[0].columns[0].blocks[0].props.format = { decimals: 9 };
        assert.ok(!documentSchema.safeParse(json).success);
    });
});

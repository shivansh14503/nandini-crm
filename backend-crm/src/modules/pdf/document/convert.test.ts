import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_DISPLAY_FORMATS } from '../../company-formats/core/displayFormats.js';
import { lineItemTotals } from '../../shared/lineItemMath.js';
import type { ContextBuildInput } from '../contexts/contextTypes.js';
import { assembleQuotationContext } from '../contexts/quotationContext.js';
import { buildFieldRegistry } from '../fieldRegistry.js';
import { registryRefs } from '../pdfTemplate.service.js';
import { SAMPLE_QUOTATION, SAMPLE_TOTAL_OPTIONS } from '../sampleContext.js';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { blankDocument, blockSchema, blockToTable, canTurnIntoTable, createBlock, DEFAULT_THEME, documentSchema, renderBlock, validateDocumentRefs, type Block, type BlockOf, type RenderOptions, type TableConvertible } from './index.js';

const registry = buildFieldRegistry('QUOTATION', { record: [], product: [] });
const refs = registryRefs(registry);
const input = (): ContextBuildInput => ({
    registry,
    theme: { ...DEFAULT_THEME, companyName: 'Nandini Infosys Pvt. Ltd.' },
    logoDataUri: '',
    customFields: [],
    productCustomFields: [],
    generatedBy: 'tester',
    timeZone: 'Asia/Kolkata',
    formats: DEFAULT_DISPLAY_FORMATS,
});
const pdf: RenderOptions = { mode: 'pdf', assetSrc: () => null };

/** A quotation context: GST split or not (or in another currency, no GST), with or without discounts and bank accounts. */
function context(options: { gstType?: 'CGST_SGST' | 'IGST' | null; currency?: string; noDiscounts?: boolean; banks?: 'none' | 'one' } = {}) {
    // Quotations in another currency are saved without GST.
    const foreign = (options.currency ?? 'INR') !== 'INR';
    const lineItems = SAMPLE_QUOTATION.lineItems.map((line, i) => ({ ...line, taxRate: foreign ? '' : ['18%', '12%', '5%'][i], ...(options.noDiscounts ? { discount: 0 } : {}) }));
    const totalOptions = { ...SAMPLE_TOTAL_OPTIONS, gstType: options.gstType === undefined ? 'CGST_SGST' : options.gstType, ...(options.noDiscounts ? { lumpSumDiscount: 0 } : {}) };
    const bankAccounts = options.banks === 'none' ? [] : options.banks === 'one' ? SAMPLE_QUOTATION.bankAccounts?.slice(0, 1) : SAMPLE_QUOTATION.bankAccounts;
    const source = { ...SAMPLE_QUOTATION, currency: options.currency ?? 'INR', bankAccounts, lineItems, totals: { ...lineItemTotals(lineItems, totalOptions), ...totalOptions }, customValues: {} };
    return assembleQuotationContext(source, input()) as unknown as Record<string, unknown>;
}

const CONTEXTS = {
    'CGST + SGST': context(),
    IGST: context({ gstType: 'IGST' }),
    'GST type unknown': context({ gstType: null }),
    'USD, no GST, no discounts': context({ currency: 'USD', noDiscounts: true }),
    'one bank account': context({ banks: 'one' }),
    'no bank account': context({ banks: 'none' }),
};

/** What a block prints, as plain text (tags, line breaks and blank cells as spaces). */
const printed = (block: Block, ctx: Record<string, unknown>) =>
    renderBlock(block, ctx, DEFAULT_THEME, pdf)
        .replace(/<br>/g, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

/**
 * Checks the table prints the block's text in every context, is a valid block and only uses known fields and lists.
 * Every bank account's details print one under another as "Label: value" (`labelled`), not in a label column.
 */
function assertSamePrint(block: BlockOf<TableConvertible>, name: string, labelled = false) {
    const table = blockToTable(structuredClone(block));
    assert.equal(table.id, block.id, 'keeps the id');
    assert.deepEqual(blockSchema.safeParse(table).error?.issues ?? [], [], `${name}: valid`);
    const doc = blankDocument(QUOTATION_FACTORY);
    doc.body = [{ id: 's', style: {}, columns: [{ id: 'c', widthPct: 100, style: {}, blocks: [table] }] }];
    assert.deepEqual(validateDocumentRefs(documentSchema.parse(doc), refs), [], `${name}: known fields`);
    for (const [label, ctx] of Object.entries(CONTEXTS)) {
        const text = printed(table, ctx);
        assert.equal(labelled ? text.replace(/: /g, ' ') : text, printed(block, ctx), `${name}, ${label}`);
    }
}

describe('Turn into table (CRM-374)', () => {
    it('turns only Details list, Bank details and Totals into tables', () => {
        assert.equal(canTurnIntoTable(createBlock('detailsList', QUOTATION_FACTORY)), true);
        assert.equal(canTurnIntoTable(createBlock('lineItems', QUOTATION_FACTORY)), false);
        assert.equal(canTurnIntoTable(createBlock('table', QUOTATION_FACTORY)), false);
    });

    it('a Details list prints the same, leaving out the empty rows it left out', () => {
        const block = createBlock('detailsList', QUOTATION_FACTORY);
        assertSamePrint(block, 'default details');
        block.props.rows.push({ id: 'r-empty', path: 'quotation.subject', label: 'Subject', hideIfEmpty: true }, { id: 'r-kept', path: 'quotation.subject', label: 'Kept', hideIfEmpty: false });
        const ctxNoSubject = { ...CONTEXTS['CGST + SGST'], quotation: { ...(CONTEXTS['CGST + SGST'].quotation as object), subject: '' } };
        const table = blockToTable(block);
        assert.equal(printed(table, ctxNoSubject), printed(block, ctxNoSubject));
        assert.doesNotMatch(printed(table, ctxNoSubject), /Subject/);
        assert.match(printed(table, ctxNoSubject), /Kept$/);
        block.props.bordered = true;
        block.props.valueBold = true;
        block.props.labelColor = '#334155';
        const looks = blockToTable(block).props;
        assert.equal(looks.borders, 'grid');
        assert.deepEqual(looks.columns.map((c) => [c.widthPct, c.style]), [
            [block.props.labelWidthPct, { color: '#334155', bold: true }],
            [undefined, { bold: true }],
        ]);
    });

    it('Bank details print the same for the default account and for every account, and nothing without one', () => {
        const block = createBlock('bankDetails', QUOTATION_FACTORY);
        assertSamePrint(block, 'default account');
        block.props.rows.forEach((r) => (r.visible = true));
        block.props.titleBackground = '#f1f5f9';
        assertSamePrint(block, 'default account, every row');
        block.props.accounts = 'all';
        assertSamePrint(block, 'every account', true);
        const part = blockToTable(block).props.body[0].cells[0].parts[0];
        assert.deepEqual(part.kind === 'item' && [part.key, part.label, part.labelColor, part.labelBold], ['accountName', 'Account Name: ', '#64748b', true], 'labels in the label look');
        assert.match(renderBlock(blockToTable(block), CONTEXTS['CGST + SGST'], DEFAULT_THEME, pdf), /<span style="color:#64748b;font-weight:700;">Account Name: <\/span>/);
        block.props.title = '';
        block.props.bordered = true;
        assertSamePrint(block, 'every account, no title', true);
        assert.equal(renderBlock(blockToTable(block), CONTEXTS['no bank account'], DEFAULT_THEME, pdf), '');
        const head = blockToTable(createBlock('bankDetails', QUOTATION_FACTORY)).props.head[0].cells[0];
        assert.deepEqual([head.colSpan, head.style], [2, { color: 'accent', bold: true }], 'the title spans the table in its colours');
    });

    it('Totals print the same: GST lines per type, zero rows left out, discounts signed, the grand total highlighted', () => {
        const block = createBlock('totals', QUOTATION_FACTORY);
        assertSamePrint(block, 'default totals');
        block.props.rows.forEach((r) => {
            r.visible = true;
            r.hideIfZero = false;
        });
        // A GST total of zero is left out (it prints only with GST), the rest print even when zero.
        assertSamePrint(block, 'every row');
        block.props.rows.forEach((r) => (r.hideIfZero = true));
        assertSamePrint(block, 'every row, zero rows hidden');
        const table = blockToTable(block);
        const grand = table.props.body.find((r) => r.cells[1].parts[0]?.kind === 'field' && r.cells[1].parts[0].path === 'totals.grandTotalFormatted');
        assert.deepEqual(grand?.style, { background: 'accent', color: '#ffffff', bold: true });
        assert.equal(table.props.body.filter((r) => r.repeat?.list === 'totals.taxRows').length, 1);
        block.props.highlightGrandTotal = false;
        assertSamePrint(block, 'no highlight');
    });

    it('keeps the block style and Hide when empty', () => {
        const block = createBlock('totals', QUOTATION_FACTORY);
        block.style.margin = { top: 3, right: 0, bottom: 2, left: 0 };
        block.hideIfEmpty = true;
        const table = blockToTable(block);
        assert.deepEqual(table.style, block.style);
        assert.equal(table.hideIfEmpty, true);
        assert.notEqual(table.style, block.style, 'a copy');
    });
});

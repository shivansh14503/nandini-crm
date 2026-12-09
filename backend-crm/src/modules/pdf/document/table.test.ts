import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_DISPLAY_FORMATS } from '../../company-formats/core/displayFormats.js';
import { renamePdfFieldPaths } from '../../form-configs/fieldKeyRename.js';
import { lineItemTotals } from '../../shared/lineItemMath.js';
import type { ContextBuildInput } from '../contexts/contextTypes.js';
import { assembleQuotationContext } from '../contexts/quotationContext.js';
import { buildFieldRegistry } from '../fieldRegistry.js';
import { registryRefs } from '../pdfTemplate.service.js';
import { buildSampleQuotationContext, SAMPLE_QUOTATION, SAMPLE_TOTAL_OPTIONS } from '../sampleContext.js';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import {
    blankDocument,
    blockSchema,
    cloneBlock,
    createBlock,
    DEFAULT_THEME,
    documentSchema,
    editTable,
    newTableCell,
    newTableRow,
    newTableText,
    applyTableStylePreset,
    renderBlock,
    tableAggregate,
    tableRowItems,
    tableStylePresetOf,
    TABLE_STYLE_PRESETS,
    validateDocumentRefs,
    type BlockOf,
    type PdfDocument,
    type RenderOptions,
    type TablePart,
    type TableRow,
} from './index.js';

const productCustomFields = [{ fieldKey: 'warranty', label: 'Warranty', fieldType: 'text' }];
const registry = buildFieldRegistry('QUOTATION', { record: [{ fieldKey: 'cf_po_number', label: 'PO Number', fieldType: 'text' }], product: productCustomFields });
const refs = registryRefs(registry);
const input = (): ContextBuildInput => ({
    registry,
    theme: { ...DEFAULT_THEME, companyName: 'Nandini Infosys Pvt. Ltd.' },
    logoDataUri: '',
    customFields: [{ fieldKey: 'cf_po_number', label: 'PO Number', fieldType: 'text' }],
    productCustomFields,
    generatedBy: 'tester',
    timeZone: 'Asia/Kolkata',
    formats: DEFAULT_DISPLAY_FORMATS,
});
const ctx = buildSampleQuotationContext(input()) as unknown as Record<string, unknown>;
const pdf: RenderOptions = { mode: 'pdf', assetSrc: () => null };
const editor: RenderOptions = { mode: 'editor', assetSrc: () => null, fieldLabel: (path) => `[${path}]` };

const idOf = (key: string) => key.replace(/\W/g, '_');
const look = { placement: 'inline' as const, sizePct: 100, bold: false, italic: false };
const text = (value: string): TablePart => ({ id: `p-${value}`, kind: 'text', text: value, ...look });
const item = (key: string, extra: Partial<TablePart> = {}): TablePart => ({ id: `i-${idOf(key)}`, kind: 'item', key, label: '', ...look, ...extra }) as TablePart;
const field = (path: string, extra: Partial<TablePart> = {}): TablePart => ({ id: `f-${idOf(path)}`, kind: 'field', path, label: '', ...look, ...extra }) as TablePart;
const sum = (key: string, fn: 'sum' | 'count' | 'min' | 'max' | 'avg' = 'sum', format: 'currency' | 'number' = 'currency'): TablePart => ({ id: `a-${key}-${fn}`, kind: 'aggregate', fn, key, format, label: '', ...look });
const row = (id: string, parts: TablePart[][], extra: Partial<TableRow> = {}): TableRow => ({ id, cells: parts.map((p, i) => ({ id: `${id}-c${i}`, parts: p })), ...extra });

/** A GST summary by rate: GST | Taxable | Tax, a repeating row, a footer with sums. */
function gstSummary(): BlockOf<'table'> {
    const block = createBlock('table', QUOTATION_FACTORY);
    block.id = 'tbl';
    block.props.columns = [{ id: 'k1' }, { id: 'k2', widthPct: 40 }, { id: 'k3' }];
    block.props.head = [row('h', [[text('GST')], [text('Taxable')], [text('Tax')]])];
    block.props.body = [row('b', [[item('taxRate')], [item('taxableAmount')], [item('gstAmount')]], { repeat: { list: 'gstRates', emptyText: 'No GST' } })];
    block.props.foot = [row('f', [[text('Total')], [sum('taxableAmount')], [sum('gstAmount')]])];
    return block;
}
const docWith = (block: BlockOf<'table'>): PdfDocument => {
    const doc = blankDocument(QUOTATION_FACTORY);
    doc.body = [{ id: 's', style: {}, columns: [{ id: 'c', widthPct: 100, style: {}, blocks: [block] }] }];
    return doc;
};
const issuesOf = (block: unknown) => {
    const result = blockSchema.safeParse(block);
    return result.success ? [] : result.error.issues.map((i) => i.message);
};

/** A quotation with lines at three GST rates (listed lowest rate first, like the totals). */
function multiRateContext(gstType: 'CGST_SGST' | 'IGST' | null) {
    const lineItems = SAMPLE_QUOTATION.lineItems.map((line, i) => ({ ...line, taxRate: ['18%', '12%', '5%'][i] }));
    const options = { ...SAMPLE_TOTAL_OPTIONS, gstType };
    return assembleQuotationContext({ ...SAMPLE_QUOTATION, lineItems, totals: { ...lineItemTotals(lineItems, options), ...options }, customValues: {} }, input()) as unknown as Record<string, unknown>;
}

describe('Table block model (CRM-371)', () => {
    it('a new table is a heading row and two empty rows over three columns, and is valid', () => {
        const block = createBlock('table', QUOTATION_FACTORY);
        assert.equal(block.props.columns.length, 3);
        assert.deepEqual(
            block.props.head[0].cells.map((c) => (c.parts[0]?.kind === 'text' ? c.parts[0].text : '')),
            ['Heading 1', 'Heading 2', 'Heading 3'],
        );
        assert.equal(block.props.body.length, 2);
        assert.deepEqual(issuesOf(block), []);
        assert.deepEqual(validateDocumentRefs(documentSchema.parse(docWith(block)), refs), []);
    });

    it('refuses rows without one cell per column, a second repeating row, and a repeating heading row', () => {
        const block = gstSummary();
        block.props.body.push({ ...newTableRow(2), id: 'short' });
        assert.ok(issuesOf(block).includes('Every row needs one cell per column (3).'));
        const twice = gstSummary();
        twice.props.body.push({ ...row('b2', [[item('taxRate')], [], []]), repeat: { list: 'lineItems' } });
        assert.ok(issuesOf(twice).includes('Only one row of a table can repeat over a list.'));
        const head = gstSummary();
        head.props.head[0].repeat = { list: 'gstRates' };
        assert.ok(issuesOf(head).includes('Only a body row can repeat over a list.'));
    });

    it('keeps merges inside the table, never overlapping, and merged down only in heading and footer rows', () => {
        const past = gstSummary();
        past.props.head[0].cells[2].colSpan = 2;
        assert.ok(issuesOf(past).includes('A cell is merged past the last column.'));
        const overlap = gstSummary();
        overlap.props.head = [row('h1', [[text('A')], [text('B')], [text('C')]]), row('h2', [[], [], []])];
        overlap.props.head[0].cells[0].rowSpan = 2;
        overlap.props.head[1].cells[0].colSpan = 2;
        assert.ok(issuesOf(overlap).includes('Merged cells overlap.'), 'a covered cell may not start a merge');
        const down = gstSummary();
        down.props.body[0].cells[0].rowSpan = 2;
        assert.ok(issuesOf(down).includes('Cells can be merged down in heading and footer rows only.'));
        const ok = gstSummary();
        ok.props.head = [row('h1', [[text('GST')], [text('Amounts')], []]), row('h2', [[], [text('Taxable')], [text('Tax')]])];
        ok.props.head[0].cells[0].rowSpan = 2;
        ok.props.head[0].cells[1].colSpan = 2;
        assert.deepEqual(issuesOf(ok), []);
    });

    it('puts item fields only in the repeating row and sums only outside it, with a field to add up', () => {
        const itemOutside = gstSummary();
        itemOutside.props.foot[0].cells[0].parts = [item('taxRate')];
        assert.ok(issuesOf(itemOutside).includes('An item field can only be in the row that repeats over a list.'));
        const sumInside = gstSummary();
        sumInside.props.body[0].cells[0].parts = [sum('gstAmount')];
        assert.ok(issuesOf(sumInside).includes('A sum (or count, lowest, highest, average) goes outside the repeating row.'));
        const noList = gstSummary();
        delete noList.props.body[0].repeat;
        noList.props.body[0].cells.forEach((c) => (c.parts = []));
        assert.ok(issuesOf(noList).includes('A sum needs a row that repeats over a list.'));
        const noKey = gstSummary();
        noKey.props.foot[0].cells[1].parts = [{ ...(sum('x') as Extract<TablePart, { kind: 'aggregate' }>), key: undefined }];
        assert.ok(issuesOf(noKey).includes('Choose the field to add up.'));
    });

    it('checks lists, item fields, sums and record fields against the registry', () => {
        assert.deepEqual(validateDocumentRefs(documentSchema.parse(docWith(gstSummary())), refs), []);
        const bad = gstSummary();
        bad.props.head[0].cells[0].parts = [field('quotation.nope')];
        bad.props.body[0].cells[0].parts = [item('nope')];
        bad.props.foot[0].cells[0].parts = [sum('taxRate')];
        bad.props.body[0].repeat = { list: 'gstRates', sortBy: 'nope' };
        assert.deepEqual(
            validateDocumentRefs(documentSchema.parse(docWith(bad)), refs).map((i) => i.message),
            ['Unknown field "nope" to sort by.', 'Unknown field "quotation.nope".', 'Unknown field "nope" of the list.', '"taxRate" isn\'t a number, so it can\'t be added up.'],
        );
        const unknownList = gstSummary();
        unknownList.props.body[0].repeat = { list: 'company.nothing' };
        assert.deepEqual(
            validateDocumentRefs(documentSchema.parse(docWith(unknownList)), refs).map((i) => i.message),
            ['Unknown list "company.nothing".'],
        );
    });

    it('lists line items (product custom fields included), GST by rate, GST lines, bank accounts and custom fields, each with a row number', () => {
        assert.deepEqual(
            registry.lists.map((l) => [l.key, l.label]),
            [
                ['lineItems', 'Line items'],
                ['gstRates', 'GST by rate'],
                ['totals.taxRows', 'GST lines of the totals'],
                ['company.bankAccounts', 'Bank accounts'],
                ['customList', 'Custom fields'],
            ],
        );
        const lineItems = registry.lists[0].fields;
        assert.deepEqual(lineItems[0], { key: 'rowNo', label: 'Row No.', type: 'number' });
        assert.equal(lineItems.find((f) => f.key === 'taxableAmount')?.type, 'currency');
        assert.equal(lineItems.find((f) => f.key === 'productCustom.warranty')?.type, 'text');
        assert.deepEqual(
            registry.lists[3].fields.map((f) => f.key),
            ['rowNo', 'accountName', 'bankName', 'accountNo', 'ifscCode', 'typeOfAccount', 'bankAddress', 'upiId', 'swiftCode'],
        );
        // Same keys and labels as the line items' GST columns.
        for (const f of registry.lists[1].fields.filter((x) => x.key !== 'rowNo')) {
            const column = registry.lineItemColumns.find((c) => c.key === f.key);
            assert.equal(column?.label, f.label, f.key);
        }
    });

    it('follows a custom field key rename (record fields, item fields, sort and pick fields)', () => {
        const block = gstSummary();
        block.props.head[0].cells[0].parts = [field('custom.cf_po_number')];
        block.props.body[0] = row('b', [[item('productCustom.warranty')], [item('quantity')], [item('taxableAmount')]], { repeat: { list: 'lineItems', sortBy: 'productCustom.warranty', onlyWith: 'productCustom.warranty' } });
        block.props.foot = [];
        const json = renamePdfFieldPaths(renamePdfFieldPaths(JSON.stringify(docWith(block)), 'cf_po_number', 'cf_po', 'custom.') ?? '', 'warranty', 'guarantee', 'productCustom.') ?? '';
        const renamed = documentSchema.parse(JSON.parse(json)).body[0].columns[0].blocks[0] as BlockOf<'table'>;
        assert.deepEqual(renamed.props.head[0].cells[0].parts[0], { ...field('custom.cf_po'), id: 'f-custom_cf_po_number' });
        assert.equal((renamed.props.body[0].cells[0].parts[0] as Extract<TablePart, { kind: 'item' }>).key, 'productCustom.guarantee');
        assert.equal(renamed.props.body[0].repeat?.sortBy, 'productCustom.guarantee');
        assert.equal(renamed.props.body[0].repeat?.onlyWith, 'productCustom.guarantee');
    });

    it('gives a copied table new ids throughout', () => {
        const copy = cloneBlock(gstSummary()) as BlockOf<'table'>;
        assert.notEqual(copy.props.columns[0].id, 'k1');
        assert.notEqual(copy.props.body[0].id, 'b');
        assert.notEqual(copy.props.body[0].cells[0].id, 'b-c0');
        assert.notEqual(copy.props.foot[0].cells[1].parts[0].id, 'a-taxableAmount-sum');
    });
});

describe('GST by rate in the context (CRM-371)', () => {
    it('has one entry per rate, adding up to the totals, split as they are', () => {
        for (const gstType of ['CGST_SGST', 'IGST', null] as const) {
            const c = multiRateContext(gstType);
            const rates = c.gstRates as Record<string, unknown>[];
            const totals = c.totals as Record<string, number>;
            assert.deepEqual(
                rates.map((r) => r.taxRate),
                ['5%', '12%', '18%'],
            );
            const add = (key: string) => Math.round(rates.reduce((t, r) => t + Number(r[key]) * 100, 0)) / 100;
            assert.equal(add('gstAmount'), totals.totalTax);
            assert.equal(add('taxableAmount'), totals.actualBeforeTax);
            if (gstType === 'CGST_SGST') {
                assert.deepEqual([rates[2].cgstRate, rates[2].sgstRate, rates[2].igstRate, rates[2].igstFormatted], ['9%', '9%', '', '']);
                assert.equal(add('cgst') + add('sgst'), totals.totalTax);
            } else {
                assert.deepEqual([rates[1].cgstRate, rates[1].igstRate, rates[1].cgstFormatted], ['', '12%', '']);
                assert.equal(add('igst'), totals.totalTax);
            }
        }
        const usd = assembleQuotationContext(
            { ...SAMPLE_QUOTATION, currency: 'USD', exchangeRate: 84, totals: { ...lineItemTotals(SAMPLE_QUOTATION.lineItems, SAMPLE_TOTAL_OPTIONS), ...SAMPLE_TOTAL_OPTIONS }, customValues: {} },
            input(),
        ) as unknown as Record<string, unknown>;
        assert.deepEqual(usd.gstRates, [], 'no GST in another currency');
        assert.equal((ctx.meta as Record<string, unknown>).numberLocale, 'en-IN');
    });
});

describe('Table block renderer (CRM-371)', () => {
    it('prints heading rows in <thead>, one body row per item and the footer once, with sums matching the totals', () => {
        const c = multiRateContext('CGST_SGST');
        const html = renderBlock(gstSummary(), c, DEFAULT_THEME, pdf);
        assert.match(html, /<colgroup><col><col style="width:40%"><col><\/colgroup><thead><tr [^>]*><th [^>]*>GST<\/th>/);
        assert.equal((html.match(/<tr /g) ?? []).length, 1 + 3 + 1);
        const totals = c.totals as Record<string, string>;
        assert.ok(html.includes(`>${totals.totalTaxFormatted}</td></tr></tbody></table>`), 'the GST sum prints as the totals do');
        assert.ok(html.includes(`>${totals.actualBeforeTaxFormatted}</td>`));
        assert.match(html, /<tbody><tr [^>]*><td [^>]*>Total<\/td>/, 'footer rows in a last tbody, printed once');
        assert.doesNotMatch(html, /data-cell/, 'no builder ids in the PDF');
    });

    it('sorts, limits and numbers the repeated rows; counts, lowest, highest and averages', () => {
        const c = multiRateContext('IGST');
        const block = gstSummary();
        block.props.body[0].cells[0].parts = [item('rowNo', { label: '#' }), item('taxRate', { separator: ' · ' } as Partial<TablePart>)];
        block.props.body[0].repeat = { list: 'gstRates', sortBy: 'taxableAmount', sortDir: 'desc', limit: 2 };
        block.props.foot[0].cells[0].parts = [sum('', 'count')];
        const html = renderBlock(block, c, DEFAULT_THEME, pdf);
        const rates = (c.gstRates as { taxRate: string; taxableAmount: number }[]).slice().sort((a, b) => b.taxableAmount - a.taxableAmount);
        assert.match(html, new RegExp(`>#1 · <span>${rates[0].taxRate}</span></td>.*>#2 · <span>${rates[1].taxRate}</span></td>`));
        assert.match(html, /<td [^>]*>2<\/td>/, 'the count is of the printed rows');
        const items = tableRowItems(c, { list: 'gstRates' });
        const amounts = items.map((i) => Number(i.taxableAmount));
        assert.equal(tableAggregate('min', 'taxableAmount', items), Math.min(...amounts));
        assert.equal(tableAggregate('max', 'taxableAmount', items), Math.max(...amounts));
        assert.equal(tableAggregate('avg', 'taxableAmount', items), Math.round((amounts.reduce((a, b) => a + b, 0) / 3) * 100) / 100);
        assert.equal(tableAggregate('sum', 'taxRate', items), null, 'text adds up to nothing');
        assert.equal(tableAggregate('sum', 'x', [{ x: 0.1 }, { x: 0.2 }]), 0.3);
        // A line that prints no value (GST columns without GST) is left out, rather than counted as 0.
        const blank = { x: 0, xFormatted: '' };
        assert.equal(tableAggregate('sum', 'x', [blank, blank]), null);
        assert.equal(tableAggregate('min', 'x', [blank, { x: 5, xFormatted: '5.00' }]), 5);
        assert.equal(tableAggregate('avg', 'x', [blank, { x: 5, xFormatted: '5.00' }, { x: 0, xFormatted: '0.00' }]), 2.5);
    });

    it('formats sums in the record currency with the company digit grouping', () => {
        const block = gstSummary();
        block.props.body[0].repeat = { list: 'lineItems' };
        block.props.body[0].cells = [newTableCell([item('productName')]), newTableCell([item('quantity')]), newTableCell([item('taxableAmount')])];
        block.props.foot[0].cells[1].parts = [sum('quantity', 'sum', 'number')];
        block.props.foot[0].cells[2].parts = [sum('taxableAmount')];
        const lines = [{ taxableAmount: 123456.5, quantity: 1000.25 }, { taxableAmount: 100000, quantity: 2 }];
        const html = (locale: string, currency: string) => renderBlock(block, { lineItems: lines, currency, meta: { numberLocale: locale } }, DEFAULT_THEME, pdf);
        assert.match(html('en-IN', 'INR'), />1,002.25<\/td><td [^>]*>₹2,23,456.50<\/td>/);
        assert.match(html('en-US', 'USD'), />1,002.25<\/td><td [^>]*>\$223,456.50<\/td>/);
    });

    it('merges cells with colspan / rowspan, leaving out the cells they cover', () => {
        const block = gstSummary();
        block.props.head = [row('h1', [[text('GST')], [text('Amounts')], [text('hidden')]]), row('h2', [[text('covered')], [text('Taxable')], [text('Tax')]])];
        block.props.head[0].cells[0].rowSpan = 2;
        block.props.head[0].cells[1].colSpan = 2;
        const html = renderBlock(block, multiRateContext('IGST'), DEFAULT_THEME, pdf);
        assert.match(html, /<th rowspan="2" [^>]*>GST<\/th><th colspan="2" [^>]*>Amounts<\/th><\/tr><tr [^>]*><th [^>]*>Taxable<\/th><th [^>]*>Tax<\/th><\/tr><\/thead>/);
        assert.doesNotMatch(html, /hidden|covered/);
    });

    it('prints the empty text (and counts as empty) when the list has no items; the builder still shows the row', () => {
        const usd = { ...ctx, gstRates: [] };
        const html = renderBlock(gstSummary(), usd, DEFAULT_THEME, pdf);
        assert.match(html, /<td colspan="3" style="[^"]*text-align:center;[^"]*">No GST<\/td>/);
        const shown = renderBlock(gstSummary(), usd, DEFAULT_THEME, editor);
        assert.match(shown, /data-row="b"/);
        assert.match(shown, /taxRate<\/span>/, 'item fields as placeholders');
        const block = gstSummary();
        delete block.props.body[0].repeat!.emptyText;
        assert.doesNotMatch(renderBlock(block, usd, DEFAULT_THEME, pdf), /<tbody><tr [^>]*><td colspan/);
        block.hideIfEmpty = true;
        assert.equal(renderBlock(block, usd, DEFAULT_THEME, pdf), '', 'hidden when empty');
    });

    it('prints record fields with label and fallback, escapes text, styles cells, and marks cells for the builder', () => {
        const block = gstSummary();
        block.props.head[0].cells[0].parts = [text('<b>GST</b>\nrate')];
        block.props.foot[0].cells[0].parts = [field('quotation.code', { label: 'Quote ' }), field('quotation.otherRef', { label: 'Ref: ', fallback: 'none', placement: 'below' } as Partial<TablePart>)];
        block.props.foot[0].cells[0].style = { align: 'right', background: 'accent', bold: true };
        block.props.columns[2].style = { align: 'center' };
        block.props.borders = 'rows';
        block.props.zebra = true;
        const c = { ...multiRateContext('IGST'), quotation: { code: 'QT-1', otherRef: '' } };
        const html = renderBlock(block, c, DEFAULT_THEME, pdf);
        assert.match(html, /&lt;b&gt;GST&lt;\/b&gt;<br>rate/);
        assert.match(html, new RegExp(`<td style="[^"]*text-align:right;[^"]*background:${DEFAULT_THEME.accentColor};[^"]*font-weight:700;[^"]*">Quote QT-1<div style="margin-top:0\\.5mm">Ref: none</div></td>`));
        assert.match(html, /<td style="[^"]*text-align:center;/, "a column's alignment");
        const labelled = gstSummary();
        labelled.props.foot[0].cells[0].parts = [field('quotation.code', { label: 'Quote ', labelColor: 'accent', labelBold: false } as Partial<TablePart>)];
        assert.match(renderBlock(labelled, c, DEFAULT_THEME, pdf), new RegExp(`><span style="color:${DEFAULT_THEME.accentColor};font-weight:400;">Quote </span>QT-1</td>`), "a label's own colour and weight");
        assert.match(html, /background:#f8fafc;/, 'every other repeated row tinted');
        assert.match(html, /border-bottom:1\.5px solid #cbd5e1;[^"]*"/, 'heading rows underlined');
        const shown = renderBlock(gstSummary(), c, DEFAULT_THEME, editor);
        assert.match(shown, /<th data-cell="h-c0" /);
        const empty = gstSummary();
        empty.props.head[0].cells[0].parts = [field('quotation.subject')];
        assert.match(renderBlock(empty, { quotation: {} }, DEFAULT_THEME, editor), /\[quotation\.subject\]/, 'an empty record field shows as a placeholder in the builder');
        const noHeadRepeat = gstSummary();
        noHeadRepeat.props.repeatHead = false;
        assert.doesNotMatch(renderBlock(noHeadRepeat, c, DEFAULT_THEME, pdf), /<thead>/);
    });

    it('starts a cell with its first printed part: an empty first field leaves no separator behind', () => {
        const block = gstSummary();
        block.props.body[0].repeat = { list: 'lineItems' };
        block.props.body[0].cells = [newTableCell([item('note'), item('productName', { placement: 'below' } as Partial<TablePart>), newTableText('!')]), newTableCell(), newTableCell()];
        const html = renderBlock(block, { lineItems: [{ note: '', productName: 'Switch' }] }, DEFAULT_THEME, pdf);
        assert.match(html, /<td [^>]*>Switch<div style="margin-top:0\.5mm">!<\/div><\/td>/);
        // Cells with nothing to print (two empty body cells, two sums of a field the items lack) keep a line's height (CRM-372).
        assert.equal((html.match(/<td [^>]*>&nbsp;<\/td>/g) ?? []).length, 4);
    });
});

describe('Table settings (CRM-373)', () => {
    it('prints only the items with a value in the "only items with" field, and sums and counts only those', () => {
        const block = gstSummary();
        block.props.body[0].repeat = { list: 'lineItems', onlyWith: 'discountAmount' };
        block.props.body[0].cells = [newTableCell([item('rowNo'), item('productName', { separator: ' ' } as Partial<TablePart>)]), newTableCell([item('discountAmount')]), newTableCell()];
        block.props.foot[0].cells = [newTableCell([sum('', 'count')]), newTableCell([sum('discountAmount', 'sum', 'number')]), newTableCell()];
        const lines = [
            { productName: 'A', discountAmount: 10 },
            { productName: 'B', discountAmount: 0 },
            { productName: 'C', discountAmount: 5.5 },
            { productName: 'D', discountAmount: 3, discountAmountFormatted: '-' },
            { productName: 'E', discountAmount: null },
        ];
        const html = renderBlock(block, { lineItems: lines }, DEFAULT_THEME, pdf);
        assert.match(html, />1 <span>A<\/span><\/td><td [^>]*>10<\/td>.*>2 <span>C<\/span><\/td><td [^>]*>5\.5<\/td>/, 'numbered after picking');
        assert.doesNotMatch(html, /<span>[BDE]</);
        assert.match(html, /<td [^>]*>2<\/td><td [^>]*>15\.5<\/td>/, 'count and sum of the printed rows');
        assert.deepEqual(
            tableRowItems({ lineItems: lines }, { list: 'lineItems', onlyWith: 'productName', limit: 2 }).map((i) => i.productName),
            ['A', 'B'],
            'a text field picks the items that have any text',
        );
        const bad = gstSummary();
        bad.props.body[0].repeat = { list: 'gstRates', onlyWith: 'nope' };
        assert.deepEqual(
            validateDocumentRefs(documentSchema.parse(docWith(bad)), refs).map((i) => i.message),
            ['Unknown field "nope" to pick items by.'],
        );
    });

    it('gives a table a ready-made look and tells which one it has', () => {
        const block = createBlock('table', QUOTATION_FACTORY) as BlockOf<'table'>;
        assert.equal(tableStylePresetOf(block.props)?.key, TABLE_STYLE_PRESETS[0].key, 'a new table has the first look');
        assert.equal(new Set(TABLE_STYLE_PRESETS.map((p) => p.key)).size, TABLE_STYLE_PRESETS.length);
        for (const preset of TABLE_STYLE_PRESETS) {
            applyTableStylePreset(block.props, preset);
            assert.equal(tableStylePresetOf(block.props)?.key, preset.key, preset.key);
            assert.deepEqual(issuesOf(block), [], preset.key);
        }
        const striped = TABLE_STYLE_PRESETS.find((p) => p.key === 'striped')!;
        applyTableStylePreset(block.props, striped);
        assert.equal(block.props.zebra, true);
        applyTableStylePreset(block.props, TABLE_STYLE_PRESETS.find((p) => p.key === 'grid')!);
        assert.equal(block.props.headBackground, undefined, "a look without a heading background clears the last one's");
        assert.equal(block.props.footBackground, undefined);
        assert.equal(block.props.zebra, false);
        block.props.borderColor = '#000000';
        assert.equal(tableStylePresetOf(block.props), undefined, 'a changed colour is a look of its own');
    });
});

describe('Hide this row (CRM-374)', () => {
    /** Label | value rows over record fields, no repeating row. */
    function details(): BlockOf<'table'> {
        const block = gstSummary();
        block.props.head = [];
        block.props.foot = [];
        block.props.body = [
            row('code', [[text('Code')], [field('quotation.code')], []], { hideWhen: 'empty' }),
            row('ref', [[text('Ref')], [field('quotation.otherRef')], []], { hideWhen: 'empty' }),
            row('disc', [[text('Discount')], [field('totals.totalDiscountFormatted')], []], { hideWhen: 'zero' }),
            row('note', [[text('Always')], [], []], { hideWhen: 'empty' }),
        ];
        return block;
    }
    const c = { quotation: { code: 'QT-1', otherRef: ' ' }, totals: { totalDiscount: 0, totalDiscountFormatted: '₹0.00' } };

    it('leaves out a row whose fields print nothing, or nothing or zero; rows without fields always print', () => {
        const html = renderBlock(details(), c, DEFAULT_THEME, pdf);
        assert.match(html, />Code<\/td>/);
        assert.doesNotMatch(html, />Ref<|>Discount</);
        assert.match(html, />Always<\/td>/, 'a row of text only is never empty');
        const withDiscount = { ...c, totals: { totalDiscount: 50, totalDiscountFormatted: '₹50.00' } };
        assert.match(renderBlock(details(), withDiscount, DEFAULT_THEME, pdf), />₹50\.00<\/td>/);
        const emptyOnly = details();
        emptyOnly.props.body[2].hideWhen = 'empty';
        assert.match(renderBlock(emptyOnly, c, DEFAULT_THEME, pdf), />₹0\.00<\/td>/, '"empty" keeps a zero');
        assert.match(renderBlock(details(), c, DEFAULT_THEME, editor), />Ref<\/td>.*>Discount<\/td>/, 'the builder shows every row');
    });

    it('is empty (for Hide when empty) when no body row prints, and keeps rows a merge runs over', () => {
        const block = details();
        block.props.body.pop();
        block.hideIfEmpty = true;
        assert.equal(renderBlock(block, { ...c, quotation: {} }, DEFAULT_THEME, pdf), '');
        const merged = gstSummary();
        merged.props.head = [row('h1', [[text('GST')], [field('quotation.otherRef')], [text('x')]], { hideWhen: 'empty' }), row('h2', [[], [text('Taxable')], [text('Tax')]])];
        merged.props.head[0].cells[0].rowSpan = 2;
        assert.match(renderBlock(merged, multiRateContext('IGST'), DEFAULT_THEME, pdf), /<th rowspan="2" [^>]*>GST<\/th>/, 'a row in a merge stays');
        // A table whose repeating row has no entries but other rows print is not empty.
        const totals = gstSummary();
        totals.props.body.unshift(row('fixed', [[text('Fixed')], [], []]));
        totals.hideIfEmpty = true;
        assert.match(renderBlock(totals, { ...ctx, gstRates: [] }, DEFAULT_THEME, pdf), />Fixed</);
    });

    it("doesn't go with a repeating row: turning Repeat on drops it", () => {
        const block = gstSummary();
        block.props.body[0].hideWhen = 'empty';
        assert.ok(issuesOf(block).some((m) => m.includes('Only entries with')));
        const props = details().props;
        assert.equal(editTable(props, { kind: 'repeat', zone: 'body', row: 0, repeat: { list: 'lineItems' } }).changed, true);
        assert.equal(props.body[0].hideWhen, undefined);
    });
});

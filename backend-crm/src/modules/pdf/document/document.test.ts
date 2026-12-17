import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_DISPLAY_FORMATS } from '../../company-formats/core/displayFormats.js';
import type { ContextBuildInput } from '../contexts/contextTypes.js';
import { buildFieldRegistry, QUOTATION_LINE_ITEM_COLUMNS } from '../fieldRegistry.js';
import { registryRefs } from '../pdfTemplate.service.js';
import { assembleQuotationContext } from '../contexts/quotationContext.js';
import { buildSampleQuotationContext, SAMPLE_QUOTATION, SAMPLE_TOTAL_OPTIONS } from '../sampleContext.js';
import { lineItemTotals } from '../../shared/lineItemMath.js';
import { SYSTEM_TEMPLATES } from '../systemTemplates/index.js';
import { field, QUOTATION_FACTORY } from '../systemTemplates/types.js';
import {
    blankDocument,
    blockName,
    blocksIn,
    cellPartPrints,
    cloneBlock,
    cloneSection,
    COLUMNS_LIMITS,
    collectDocumentAssetKeys,
    createBlock,
    createSection,
    DEFAULT_THEME,
    documentSchema,
    normalizeWidths,
    renderBlock,
    renderDocument,
    DOCUMENT_VERSION,
    savedItemContentSchema,
    sectionName,
    dropRetiredFields,
    upgradeBlock,
    upgradeDocument,
    upgradeLineItemColumns,
    upgradeTotalRows,
    rich,
    bandBaseCss,
    styleToCss,
    validateDocumentRefs,
    type Block,
    type BlockOf,
    type CellPart,
    type PdfDocument,
    type RenderOptions,
} from './index.js';

const customFields = [{ fieldKey: 'cf_po_number', label: 'PO Number', fieldType: 'text' }];
const productCustomFields = [{ fieldKey: 'warranty', label: 'Warranty', fieldType: 'text' }];
const registry = buildFieldRegistry('QUOTATION', { record: customFields, product: productCustomFields });
const refs = registryRefs(registry);

const input = (overrides: Partial<ContextBuildInput> = {}): ContextBuildInput => ({
    registry,
    theme: { ...DEFAULT_THEME, companyName: 'Nandini Infosys Pvt. Ltd.', companyPhone: '+91 261 000 0000' },
    logoDataUri: '',
    customFields,
    productCustomFields,
    generatedBy: 'tester',
    timeZone: 'Asia/Kolkata',
    formats: DEFAULT_DISPLAY_FORMATS,
    ...overrides,
});

const ctx = buildSampleQuotationContext(input()) as unknown as Record<string, unknown>;
const pdf: RenderOptions = { mode: 'pdf', assetSrc: (key) => (key === 'logo-1' ? 'data:image/png;base64,AAAA' : null) };
const editor: RenderOptions = { ...pdf, mode: 'editor', fieldLabel: (p) => registry.fields.find((f) => f.path === p)?.label ?? p };

const docWith = (blocks: Block[], band: 'header' | 'body' | 'footer' = 'body'): PdfDocument => {
    const doc = blankDocument(QUOTATION_FACTORY);
    doc.header = [];
    doc.footer = [];
    doc.body = [];
    doc[band] = [createSection([100], [blocks])];
    return doc;
};

// The quotation ones; the Contract template is checked against contract data in contexts/contractContext.test.ts.
describe('system templates', () => {
    for (const template of SYSTEM_TEMPLATES.filter((t) => t.module === 'QUOTATION')) {
        it(`${template.name}: is a valid document that references only known fields`, () => {
            const doc = documentSchema.parse(template.build());
            assert.deepEqual(validateDocumentRefs(doc, refs), []);
        });

        it(`${template.name}: renders the sample quotation`, () => {
            const out = renderDocument(template.build(), ctx, pdf);
            assert.match(out.body, /QT-00042/);
            assert.match(out.body, /₹3,22,081\.00/);
            assert.match(out.body, /Rupees Three Lakh Twenty Two Thousand Eighty One Only/);
            // The Summary Breakdown (Jira CRM-111): one CGST and one SGST line, combined over every GST rate, no percentage (CRM-184).
            assert.match(out.body, />Total Taxable Amount<\/th>/);
            assert.match(out.body, />Actual \(Before Tax\)<\/th><td[^>]*>₹2,72,950\.00</);
            assert.match(out.body, />Add: CGST<\/th><td[^>]*>₹24,565\.50</);
            assert.match(out.body, />Add: SGST<\/th><td[^>]*>₹24,565\.50</);
            assert.doesNotMatch(out.body, /GST \(a row per rate\)/);
            // Line item columns as on the quotation form (Jira CRM-111).
            assert.match(out.body, /<th[^>]*>Rate<\/th>/);
            assert.match(out.body, /<th[^>]*>Gross Amount<\/th>/);
            assert.match(out.body, /<th[^>]*>Taxable Amount<\/th>/);
            assert.match(out.body, /₹1,44,400\.00/);
            assert.match(out.body, /24-Port Managed Gigabit Switch/);
            // Description renders under the item name, not as its own column.
            assert.doesNotMatch(out.body, /<th[^>]*>Description<\/th>/);
            assert.match(out.body, /Layer 2\+ managed switch/);
            assert.match(out.footer, /class="pageNumber"/);
            assert.match(out.body, /PO Number/);
        });
    }
});

describe('line items saved before CRM-111', () => {
    it('moves Unit Price / Total to Rate / Taxable Amount, drops Sale Price / Tax Amount and adds a hidden Gross Amount', () => {
        const legacy = [
            { key: 'srNo', label: 'Sr. No.', visible: true, align: 'center' },
            { key: 'amount', label: 'Unit Price', visible: true, align: 'right', widthPct: 12 },
            { key: 'discount', label: 'Disc.', visible: true, align: 'right' },
            { key: 'salePrice', label: 'Sale Price', visible: false, align: 'right' },
            { key: 'taxRate', label: 'Tax', visible: true, align: 'right' },
            { key: 'taxAmount', label: 'Tax Amount', visible: false, align: 'right' },
            { key: 'total', label: 'Line Total', visible: true, align: 'right' },
        ];
        assert.deepEqual(upgradeLineItemColumns(legacy), [
            { key: 'srNo', label: 'Sr. No.', visible: true, align: 'center' },
            { key: 'rate', label: 'Rate', visible: true, align: 'right', widthPct: 12 },
            { key: 'grossAmount', label: 'Gross Amount', visible: false, align: 'right', widthPct: 12 },
            { key: 'discount', label: 'Disc.', visible: true, align: 'right' },
            { key: 'taxRate', label: 'GST', visible: true, align: 'right' },
            // An admin's own label stays.
            { key: 'taxableAmount', label: 'Line Total', visible: true, align: 'right' },
        ]);
    });

    it('leaves current columns alone', () => {
        const current = QUOTATION_LINE_ITEM_COLUMNS.map((c) => ({ key: c.key, label: c.label, visible: true, align: c.align }));
        assert.equal(upgradeLineItemColumns(current), current);
    });

    it('moves old totals rows to the Summary Breakdown order, keeping the admin\'s labels and choices', () => {
        const upgraded = upgradeTotalRows([
            { key: 'totalAmount', label: 'Gross Amount', visible: true, hideIfZero: false },
            { key: 'subtotal', label: 'Subtotal', visible: true, hideIfZero: false },
            { key: 'lumpSumDiscount', label: 'Special Discount', visible: false, hideIfZero: true },
            { key: 'totalTax', label: 'VAT', visible: true, hideIfZero: false },
            { key: 'grandTotal', label: 'Grand Total', visible: true, hideIfZero: false },
        ]) as { key: string; label: string; visible: boolean }[];
        assert.deepEqual(
            upgraded.map((row) => [row.key, row.label, row.visible]),
            [
                ['totalAmount', 'Gross Amount', false],
                ['totalDiscount', 'Discount', false],
                ['subtotal', 'Total Taxable Amount', true],
                ['lumpSumDiscount', 'Special Discount', false],
                ['actualBeforeTax', 'Actual (Before Tax)', true],
                ['taxes', 'GST (a row per rate)', true],
                ['totalTax', 'VAT', false],
                ['roundOffAmount', 'Round Off', true],
                ['grandTotal', 'Grand Total', true],
            ],
        );
        // Already upgraded rows stay as they are.
        assert.deepEqual(upgradeTotalRows(upgraded), upgraded);
    });
});

describe('document schema', () => {
    it('rejects CSS / HTML smuggled into styles and colours', () => {
        const doc = blankDocument(QUOTATION_FACTORY);
        (doc.body[0].style as Record<string, unknown>).background = 'red;background:url(http://x)';
        assert.equal(documentSchema.safeParse(doc).success, false);
        const doc2 = blankDocument(QUOTATION_FACTORY);
        (doc2.body[0].style as Record<string, unknown>).fontSize = '12pt;position:fixed';
        assert.equal(documentSchema.safeParse(doc2).success, false);
    });

    it('flags unknown fields, image fields in text, band rules and column widths', () => {
        const field = createBlock('field', QUOTATION_FACTORY);
        field.props.path = 'quotation.nope';
        const text = createBlock('text', QUOTATION_FACTORY);
        text.props.content = rich([{ field: 'company.logoDataUri' }]);
        const doc = docWith([field, text, createBlock('pageNumber', QUOTATION_FACTORY)]);
        doc.body.push(createSection([60, 60]));
        const messages = validateDocumentRefs(doc, refs).map((i) => i.message);
        assert.ok(messages.includes('Unknown field "quotation.nope".'));
        assert.ok(messages.some((m) => m.includes('is an image')));
        assert.ok(messages.some((m) => m.includes('pageNumber block can only be placed in the header or footer')));
        assert.ok(messages.includes('Column widths must add up to 100%.'));
    });
});

describe('renderer', () => {
    it('escapes text and field values', () => {
        const text = createBlock('text', QUOTATION_FACTORY);
        text.props.content = rich(['<script>x</script> ', { field: 'customer.contactName' }]);
        const html = renderBlock(text, { customer: { contactName: '"><img src=x onerror=alert(1)>' } }, DEFAULT_THEME, pdf);
        assert.doesNotMatch(html, /<script>|<img/);
        assert.match(html, /&lt;script&gt;/);
    });

    it('turns styles into inline CSS and resolves the accent colour', () => {
        const css = styleToCss({ padding: { top: 1, right: 2, bottom: 3, left: 4 }, background: 'accent', fontSize: 11, avoidPageBreak: true }, DEFAULT_THEME);
        assert.equal(css, `padding:1mm 2mm 3mm 4mm;background:${DEFAULT_THEME.accentColor};font-size:11pt;break-inside:avoid;page-break-inside:avoid;`);
    });

    it('drops empty hideIfEmpty blocks in the PDF but shows placeholders in the editor', () => {
        const field = createBlock('field', QUOTATION_FACTORY);
        field.props.path = 'quotation.otherRef';
        const empty = { quotation: { otherRef: '' } };
        assert.equal(renderBlock(field, empty, DEFAULT_THEME, pdf), '');
        assert.match(renderBlock(field, empty, DEFAULT_THEME, editor), /Other Reference/);
    });

    it('renders line-item columns in the configured order and widths', () => {
        const items = createBlock('lineItems', QUOTATION_FACTORY);
        items.props.columns = [
            { key: 'total', label: 'Amount', visible: true, align: 'right', widthPct: 20 },
            { key: 'productName', label: 'Item', visible: true, align: 'left' },
            { key: 'discount', label: 'Disc', visible: false, align: 'right' },
        ];
        const html = renderBlock(items, ctx, DEFAULT_THEME, pdf);
        assert.ok(html.indexOf('>Amount</th>') < html.indexOf('>Item</th>'));
        assert.match(html, /width:20%/);
        assert.doesNotMatch(html, />Disc</);
    });

    it('leaves out a hide-when-empty column that is empty on every line item (CRM-347)', () => {
        const items = createBlock('lineItems', QUOTATION_FACTORY);
        items.props.columns = [
            { key: 'productName', label: 'Item', visible: true, align: 'left' },
            { key: 'discount', label: 'Disc', visible: true, align: 'left' },
            { key: 'note', label: 'Remark', visible: true, align: 'left', hideIfEmpty: false },
            { key: 'quantity', label: 'Qty', visible: true, align: 'left', hideIfEmpty: true },
        ];
        const noDiscount = { lineItems: [{ productName: 'A', discount: 0, discountFormatted: '-', note: '', quantity: 1 }, { productName: 'B', discount: null, discountFormatted: '-', note: '', quantity: 2 }] };
        for (const mode of [pdf, editor]) {
            const html = renderBlock(items, noDiscount, DEFAULT_THEME, mode);
            assert.doesNotMatch(html, />Disc</);
            assert.match(html, />Remark</, 'hideIfEmpty: false keeps an empty column');
            assert.match(html, />Qty</, 'a column with values stays');
        }
        const oneDiscount = { lineItems: [{ productName: 'A', discount: 0, discountFormatted: '-' }, { productName: 'B', discount: 5, discountFormatted: '5%' }] };
        assert.match(renderBlock(items, oneDiscount, DEFAULT_THEME, pdf), />Disc</);
        items.props.columns[1].hideIfEmpty = false;
        assert.match(renderBlock(items, noDiscount, DEFAULT_THEME, pdf), />Disc</);
        assert.match(renderBlock(items, { lineItems: [] }, DEFAULT_THEME, editor), />Qty</, 'an empty table keeps its headings');
    });

    it('only uses images it was given (data URIs on the server)', () => {
        const doc = docWith([createBlock('image', QUOTATION_FACTORY)]);
        doc.theme.logoAssetKey = 'logo-1';
        assert.deepEqual(collectDocumentAssetKeys(doc), ['logo-1']);
        assert.match(renderDocument(doc, ctx, pdf).body, /src="data:image\/png;base64,AAAA"/);
        doc.theme.logoAssetKey = 'missing';
        assert.doesNotMatch(renderDocument(doc, ctx, pdf).body, /<img/);
    });

    it('a first-page-only header opens the body and moves page 1 up to the header offset', () => {
        const doc = docWith([createBlock('title', QUOTATION_FACTORY)], 'header');
        doc.page.margins.header = 6;
        doc.page.headerOn = 'firstPage';
        const out = renderDocument(doc, ctx, pdf);
        assert.equal(out.header, '');
        assert.match(out.body, />Title</);
        assert.equal(out.firstPageTopMm, 11.4);
        doc.page.headerOn = 'everyPage';
        const repeating = renderDocument(doc, ctx, pdf);
        assert.notEqual(repeating.header, '');
        assert.equal(repeating.firstPageTopMm, undefined);
    });

    it('templates saved before the header option keep the header on every page', () => {
        const stored = JSON.parse(JSON.stringify(blankDocument(QUOTATION_FACTORY))) as Record<string, Record<string, unknown>> & { version: number };
        stored.version = 1;
        delete stored.page.headerOn;
        assert.equal(documentSchema.parse(stored).page.headerOn, 'everyPage');
    });

    it('rejects a page number in a first-page-only header', () => {
        const doc = docWith([createBlock('pageNumber', QUOTATION_FACTORY)], 'header');
        assert.deepEqual(validateDocumentRefs(doc, refs), []);
        doc.page.headerOn = 'firstPage';
        assert.match(validateDocumentRefs(doc, refs)[0]?.message ?? '', /page number/i);
    });

    it('page numbers become Chromium spans in the footer', () => {
        const out = renderDocument(docWith([createBlock('pageNumber', QUOTATION_FACTORY)], 'footer'), ctx, pdf);
        assert.match(out.footer, /Page <span class="pageNumber"><\/span> of <span class="totalPages"><\/span>/);
    });

    it("prints the issuing company's default bank account, or every active one (CRM-350)", () => {
        const bank = createBlock('bankDetails', QUOTATION_FACTORY);
        assert.deepEqual(documentSchema.safeParse(docWith([bank])).success, true);
        const one = renderBlock(bank, ctx, DEFAULT_THEME, pdf);
        assert.match(one, /Bank Details/);
        assert.match(one, /50200012345678/);
        assert.match(one, /HDFC0001234/);
        assert.doesNotMatch(one, /39876543210/, 'only the default account');
        assert.doesNotMatch(one, /nandiniinfosys@hdfcbank/, 'UPI ID is off by default');

        bank.props.accounts = 'all';
        bank.props.rows.find((r) => r.key === 'upiId')!.visible = true;
        const all = renderBlock(bank, ctx, DEFAULT_THEME, pdf);
        assert.match(all, /50200012345678/);
        assert.match(all, /39876543210/);
        assert.match(all, /nandiniinfosys@hdfcbank/);
        assert.equal(all.match(/>UPI ID</g)?.length, 1, 'a row with no value for an account is left out');
    });

    it('drops the Bank Details block when the company has no account, with a placeholder in the editor', () => {
        const bank = createBlock('bankDetails', QUOTATION_FACTORY);
        const none = { company: { bankAccounts: [] } };
        assert.equal(renderBlock(bank, none, DEFAULT_THEME, pdf), '');
        assert.match(renderBlock(bank, none, DEFAULT_THEME, editor), /Company Details/);
    });

    it('prints the picked Terms & Conditions / Payment Terms set name under the title, in it, or not at all (CRM-354)', () => {
        const terms = createBlock('terms', QUOTATION_FACTORY);
        const sample = { terms: { paymentTerms: '50% Advance', paymentTermsDescription: 'Pay soon.', termsAndCondition: 'Export Terms', termsAndConditionDescription: 'Prices FOB.' } };
        const under = renderBlock(terms, sample, DEFAULT_THEME, pdf);
        assert.match(under, /<div style="font-weight:700">Export Terms<\/div><div>Prices FOB\.<\/div>/);
        assert.match(under, /<div style="font-weight:700">50% Advance<\/div>/);

        const tc = terms.props.sections.find((x) => x.key === 'termsAndConditions')!;
        tc.nameDisplay = 'inTitle';
        assert.equal(documentSchema.safeParse(docWith([terms])).success, true);
        const inTitle = renderBlock(terms, sample, DEFAULT_THEME, pdf);
        assert.match(inTitle, />Terms &amp; Conditions – Export Terms<\/div>/);
        assert.doesNotMatch(inTitle, /font-weight:700">Export Terms/);

        terms.props.showTitles = false;
        assert.match(renderBlock(terms, sample, DEFAULT_THEME, pdf), /font-weight:700">Export Terms/, 'no title to sit in: back under it');

        tc.nameDisplay = 'hidden';
        terms.props.showTitles = true;
        assert.doesNotMatch(renderBlock(terms, sample, DEFAULT_THEME, pdf), /Export Terms/);
    });

    it('gives titled blocks an optional title colour and background band (CRM-361)', () => {
        const terms = createBlock('terms', QUOTATION_FACTORY);
        const sample = { terms: { paymentTermsDescription: 'Pay soon.' } };
        const plain = renderBlock(terms, sample, DEFAULT_THEME, pdf);
        assert.match(plain, /padding-bottom:0\.5mm;border-bottom:1px solid/, 'no background: unchanged look');
        assert.doesNotMatch(plain, /background:/);

        terms.props.titleBackground = 'accent';
        terms.props.titleColor = '#ffffff';
        assert.equal(documentSchema.safeParse(docWith([terms])).success, true);
        const band = renderBlock(terms, sample, DEFAULT_THEME, pdf);
        assert.match(band, new RegExp(`color:#ffffff;background:${DEFAULT_THEME.accentColor};padding:0\\.8mm 1\\.5mm;border-bottom:1px solid`));

        const bank = createBlock('bankDetails', QUOTATION_FACTORY);
        bank.props.titleBackground = '#eff6ff';
        const custom = createBlock('customFields', QUOTATION_FACTORY);
        custom.props.title = 'More';
        custom.props.titleColor = '#123456';
        custom.props.titleBackground = '#fef3c7';
        assert.equal(documentSchema.safeParse(docWith([bank, custom])).success, true);
        assert.match(renderBlock(bank, ctx, DEFAULT_THEME, pdf), /background:#eff6ff;padding:0\.8mm 1\.5mm/);
        assert.match(renderBlock(custom, { customList: [{ label: 'A', value: 'B' }] }, DEFAULT_THEME, pdf), /color:#123456;background:#fef3c7;/);
    });

    it('fills the Company Bank fields from the default account', () => {
        const company = ctx.company as { bank: { accountNo: string; bankName: string } };
        assert.equal(company.bank.accountNo, '50200012345678');
        assert.equal(company.bank.bankName, 'HDFC Bank');
        assert.ok(registry.fields.some((f) => f.path === 'company.bank.ifscCode' && f.group === 'Company Bank'));
    });
});

describe('line-item product and GST columns (CRM-368)', () => {
    const lineItems = (ctx as { lineItems: Record<string, unknown>[] }).lineItems;
    const totals = (ctx as { totals: Record<string, unknown> }).totals;

    it("lists the product's fields, the GST split and the product custom fields; new tables keep the usual ten columns", () => {
        const keys = registry.lineItemColumns.map((c) => c.key);
        for (const key of ['productCode', 'hsnCode', 'productCategory', 'productType', 'manufacturer', 'discountAmount', 'gstAmount', 'cgst', 'sgst', 'igst', 'amountWithGst', 'productCustom.warranty']) {
            assert.ok(keys.includes(key), key);
        }
        assert.equal(registry.lineItemColumns.find((c) => c.key === 'productCustom.warranty')?.label, 'Warranty');
        assert.deepEqual(
            createBlock('lineItems', { lineItemColumns: registry.lineItemColumns }).props.columns.map((c) => c.key),
            QUOTATION_LINE_ITEM_COLUMNS.slice(0, 10).map((c) => c.key),
        );
    });

    it("fills each line's product details and its share of the GST, adding up to the totals to the paisa", () => {
        assert.deepEqual(
            lineItems.map((item) => [item.productCode, item.hsnCode, item.productCategory, item.productType, item.manufacturer]),
            [
                ['PR-00007', '85176290', 'Networking', 'Product', 'Cisco'],
                ['PR-00012', '85176290', 'Networking', 'Product', 'Ubiquiti'],
                ['PR-00031', '998732', 'Services', 'Service', ''],
            ],
        );
        assert.equal((lineItems[0].productCustom as Record<string, string>).warranty, 'Sample Warranty');
        const sum = (key: string) => Math.round(lineItems.reduce((total, item) => total + Number(item[key]) * 100, 0)) / 100;
        assert.equal(sum('cgst'), totals.cgst);
        assert.equal(sum('sgst'), totals.sgst);
        assert.equal(sum('gstAmount'), totals.totalTax);
        assert.equal(sum('igst'), 0);
        assert.deepEqual([lineItems[0].cgstRate, lineItems[0].sgstRate, lineItems[0].igstRate, lineItems[0].igstFormatted], ['9%', '9%', '', '-']);
        assert.equal(lineItems[0].amountWithGst, Number(lineItems[0].taxableAmount) + Number(lineItems[0].gstAmount));
    });

    it('a quotation in another currency has no GST on its lines, and its GST columns are left out', () => {
        const usd = assembleQuotationContext(
            { ...SAMPLE_QUOTATION, currency: 'USD', exchangeRate: 84, totals: { ...lineItemTotals(SAMPLE_QUOTATION.lineItems, SAMPLE_TOTAL_OPTIONS), ...SAMPLE_TOTAL_OPTIONS }, customValues: {} },
            input(),
        );
        assert.deepEqual([usd.lineItems[0].gstAmountFormatted, usd.lineItems[0].cgstRate, usd.lineItems[0].amountWithGstFormatted], ['', '', '']);
        const items = createBlock('lineItems', QUOTATION_FACTORY);
        items.props.columns = ['productName', 'hsnCode', 'taxRate', 'cgst', 'amountWithGst'].map((key) => ({ key, label: `H-${key}`, visible: true, align: 'left' as const, hideIfEmpty: false }));
        const html = renderBlock(items, usd as unknown as Record<string, unknown>, DEFAULT_THEME, pdf);
        assert.match(html, />H-hsnCode</);
        assert.doesNotMatch(html, /H-taxRate|H-cgst|H-amountWithGst/);
    });

    it("prints product custom fields and drops the GST side that doesn't apply when it hides when empty", () => {
        const items = createBlock('lineItems', QUOTATION_FACTORY);
        items.props.columns = ['productName', 'productCustom.warranty', 'productCustom.missing', 'cgst', 'igst'].map((key) => ({ key, label: `H-${key}`, visible: true, align: 'left' as const }));
        const html = renderBlock(items, ctx, DEFAULT_THEME, pdf);
        assert.match(html, />H-productCustom\.warranty<\/th>/);
        assert.match(html, />Sample Warranty</);
        assert.doesNotMatch(html, /H-productCustom\.missing/, 'an empty product custom field hides by default');
        assert.match(html, />H-cgst</);
        assert.doesNotMatch(html, />H-igst</, 'IGST is empty on a same-state quotation');
    });

    it("accepts a product custom field's column only while the field exists", () => {
        const items = createBlock('lineItems', QUOTATION_FACTORY);
        items.props.columns = [
            { key: 'productCustom.warranty', label: 'Warranty', visible: true, align: 'left' },
            { key: 'productCustom.gone', label: 'Gone', visible: true, align: 'left' },
        ];
        const doc = documentSchema.parse(docWith([items]));
        assert.deepEqual(
            validateDocumentRefs(doc, refs).map((issue) => issue.message),
            ['Unknown line-item column "productCustom.gone".'],
        );
        assert.equal(documentSchema.safeParse(docWith([{ ...items, props: { ...items.props, columns: [{ key: 'a.b.c', label: 'X', visible: true, align: 'left' }] } }])).success, false);
    });
});

describe('document upgrade: "GSTIN" became "GST Number" (CRM-573)', () => {
    /** A field block as saved before CRM-573, on an old GST path with its old default label. */
    const oldField = (path: string, label: string) => {
        const block = field('customer.gstNumber', 'x');
        return { ...block, props: { ...block.props, path, label } };
    };

    it('moves a version 2 document to the GST Number paths, theme key and labels; a label an admin typed stays', () => {
        const v2 = JSON.parse(JSON.stringify(docWith([]))) as Record<string, unknown> & { theme: Record<string, unknown> };
        const { companyGstNumber: _new, ...theme } = v2.theme;
        v2.version = 2;
        v2.theme = { ...theme, companyGstin: '27AAPFU0939F1ZV' };
        v2.body = [createSection([100], [[oldField('customer.gstNo', 'GSTIN'), oldField('company.companyGstin', 'Company GSTIN'), oldField('customer.gstNo', 'Tax ID')] as unknown as Block[]])];
        const doc = documentSchema.parse(v2);
        assert.equal(doc.version, DOCUMENT_VERSION);
        assert.equal(doc.theme.companyGstNumber, '27AAPFU0939F1ZV');
        assert.equal('companyGstin' in doc.theme, false);
        const props = doc.body.flatMap((section) => blocksIn(section.columns)).map((b) => (b as BlockOf<'field'>).props);
        assert.deepEqual(props.map((p) => [p.path, p.label]), [
            ['customer.gstNumber', 'GST Number'],
            ['company.companyGstNumber', 'Company GST Number'],
            ['customer.gstNumber', 'Tax ID'],
        ]);
        assert.equal(JSON.stringify(doc).includes('Gstin'), false);
    });

    it('moves a saved block (no version) to the GST Number path, and leaves a block on today\'s paths alone', () => {
        const saved = savedItemContentSchema.parse({ kind: 'block', block: { ...oldField('customer.gstNo', 'Customer GSTIN'), style: {} } });
        assert.ok(saved.kind === 'block' && saved.block.type === 'field');
        assert.deepEqual([(saved.block as BlockOf<'field'>).props.path, (saved.block as BlockOf<'field'>).props.label], ['customer.gstNumber', 'Customer GST Number']);
        const today = field('customer.gstNumber', 'GSTIN');
        assert.equal(upgradeBlock(today), today, 'a label typed today on the new path is kept');
    });
});

describe('document upgrade: fields removed from the CRM (CRM-586, CRM-588)', () => {
    const subjectText = (before: string) => ({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: before }, { type: 'field', attrs: { path: 'quotation.subject' } }] }],
    });

    it('takes the old Subject out of a version 3 document: Field block, rich text, show rules and codes', () => {
        const v3 = JSON.parse(JSON.stringify(docWith([field('quotation.code', 'Quotation No.')]))) as Record<string, unknown> & { body: { columns: { blocks: Record<string, unknown>[] }[] }[]; theme: Record<string, unknown> };
        v3.version = 3;
        const blocks = v3.body[0].columns[0].blocks;
        const subject = field('quotation.subject' as never, 'Subject');
        blocks.push({ ...subject, showWhen: { action: 'show', when: { match: 'all', conditions: [{ field: 'quotation.subject', op: 'not_empty' }, { field: 'quotation.code', op: 'not_empty' }] } } } as never);
        blocks.push({ ...(createBlock('text', QUOTATION_FACTORY) as unknown as Record<string, unknown>), props: { content: subjectText('Subject: ') } });
        v3.theme = { ...v3.theme, pdfInfo: { title: '{quotation.code} {quotation.subject}' } };
        const doc = documentSchema.parse(v3);
        assert.equal(doc.version, DOCUMENT_VERSION);
        assert.deepEqual(validateDocumentRefs(doc, refs), []);
        assert.equal(JSON.stringify(doc).includes('quotation.subject'), false);
        const [, emptied, text] = blocksIn(doc.body[0].columns);
        assert.equal(emptied.type, 'text', 'the Field block keeps its place as an empty Text block');
        assert.deepEqual((emptied as BlockOf<'text'>).props.content.content, []);
        assert.deepEqual(emptied.showWhen?.when.conditions, [{ field: 'quotation.code', op: 'not_empty' }]);
        assert.deepEqual((text as BlockOf<'text'>).props.content.content[0].content, [{ type: 'text', text: 'Subject: ' }]);
        assert.equal(doc.theme.pdfInfo?.title, '{quotation.code}');
    });

    it('takes it out of a saved block (no version), and leaves a block without it alone', () => {
        const saved = savedItemContentSchema.parse({ kind: 'block', block: { ...field('opportunity.opportunityName' as never, 'Opportunity Name'), style: {} } });
        assert.ok(saved.kind === 'block' && saved.block.type === 'text');
        const today = field('quotation.code', 'Quotation No.');
        assert.equal(dropRetiredFields(today), today);
    });
});

describe('document upgrades and cell parts (CRM-369)', () => {
    /** A Line items block as saved before cell parts (document version 1). */
    const v1LineItems = (descriptionUnderName: boolean, nameVisible = true) => {
        const block = JSON.parse(JSON.stringify(createBlock('lineItems', QUOTATION_FACTORY))) as { props: Record<string, unknown> & { columns: Record<string, unknown>[] } };
        block.props.columns = block.props.columns.map(({ parts: _parts, ...col }) => ({ ...col, visible: col.key === 'productName' ? nameVisible : col.key === 'note' ? false : true }));
        block.props.descriptionUnderName = descriptionUnderName;
        return block;
    };
    const columnsOf = (block: unknown) => (block as BlockOf<'lineItems'>).props.columns;

    it('is at version 4, and new tables print the Description under the item name', () => {
        assert.equal(DOCUMENT_VERSION, 4);
        const columns = createBlock('lineItems', QUOTATION_FACTORY).props.columns;
        assert.deepEqual(columns.find((c) => c.key === 'productName')?.parts?.map((p) => [p.key, p.placement, p.color, p.sizePct]), [['description', 'below', '#64748b', 90]]);
        assert.equal(columns.find((c) => c.key === 'description')?.visible, false);
    });

    it('turns "Description under item name" into a part of the Item Name column, keeping the Description column hidden', () => {
        const upgraded = upgradeBlock(v1LineItems(true)) as { props: Record<string, unknown> };
        assert.equal('descriptionUnderName' in upgraded.props, false);
        const columns = columnsOf(upgraded);
        assert.deepEqual(columns.find((c) => c.key === 'productName')?.parts, [
            { id: 'productName-description', key: 'description', label: '', placement: 'below', color: '#64748b', sizePct: 90, bold: false, italic: false },
        ]);
        assert.equal(columns.find((c) => c.key === 'description')?.visible, false);
        assert.deepEqual(upgradeBlock(upgraded), upgraded, 'running it again changes nothing');
    });

    it('leaves the columns alone when the switch was off or the Item Name column hidden (it printed no Description under it)', () => {
        for (const block of [v1LineItems(false), v1LineItems(true, false)]) {
            const upgraded = upgradeBlock(block) as { props: Record<string, unknown> };
            assert.equal('descriptionUnderName' in upgraded.props, false);
            assert.deepEqual(columnsOf(upgraded), block.props.columns);
        }
    });

    it('prints an upgraded table exactly as before: the Description muted under the name, no Description column', () => {
        const block = documentSchema.parse({ ...docWith([]), version: 1, body: [{ id: 's', style: {}, columns: [{ id: 'c', widthPct: 100, style: {}, blocks: [v1LineItems(true)] }] }] }).body[0].columns[0].blocks[0];
        const html = renderBlock(block, ctx, DEFAULT_THEME, pdf);
        assert.match(html, /24-Port Managed Gigabit Switch<div style="color:#64748b;font-size:0\.9em;margin-top:0\.5mm">Layer 2\+ managed switch/);
        assert.doesNotMatch(html, /<th[^>]*>Description<\/th>/);
    });

    it('brings documents and saved blocks up to date; a newer document is refused', () => {
        const v1 = { ...docWith([]), version: 1 } as Record<string, unknown>;
        delete v1.version;
        assert.equal((upgradeDocument(v1) as { version: number }).version, DOCUMENT_VERSION, 'no version = version 1');
        assert.equal(documentSchema.parse({ ...docWith([]), version: 1 }).version, DOCUMENT_VERSION);
        assert.equal(documentSchema.safeParse({ ...docWith([]), version: DOCUMENT_VERSION + 1 }).success, false);
        const saved = savedItemContentSchema.parse({ kind: 'block', block: { ...v1LineItems(true), id: 'b1', style: {} } });
        assert.ok(saved.kind === 'block' && saved.block.type === 'lineItems' && saved.block.props.columns.some((c) => c.parts?.length));
    });

    it('prints parts below or after the value, with label, colour, size and weight; empty parts print nothing', () => {
        const items = createBlock('lineItems', QUOTATION_FACTORY);
        const part = (key: string, extra: Partial<CellPart> = {}): CellPart => ({ id: `p-${key}`, key, label: '', placement: 'below', sizePct: 100, bold: false, italic: false, ...extra });
        items.props.columns = [
            {
                key: 'productName',
                label: 'Item',
                visible: true,
                align: 'left',
                parts: [part('hsnCode', { label: 'HSN: ', color: 'accent', bold: true }), part('manufacturer', { placement: 'inline', label: 'by ', italic: true, sizePct: 80 }), part('note')],
            },
        ];
        const html = renderBlock(items, ctx, DEFAULT_THEME, pdf);
        assert.match(html, new RegExp(`Switch<div style="color:${DEFAULT_THEME.accentColor};font-weight:700;margin-top:0\\.5mm">HSN: 85176290</div> <span style="font-size:0\\.8em;font-style:italic;">by Cisco</span></td>`));
        assert.match(html, /Configuration<div [^>]*>HSN: 998732<\/div><\/td>/, 'no manufacturer, no note: nothing printed for them');
        assert.match(html, /by Ubiquiti<\/span><div style="margin-top:0\.5mm">Includes mounting kit<\/div>/, 'a part at 100% in the table colour has no style of its own');
    });

    it('counts a column with a filled part as not empty, and checks part fields against the registry', () => {
        const items = createBlock('lineItems', QUOTATION_FACTORY);
        const part: CellPart = { id: 'p1', key: 'hsnCode', label: '', placement: 'below', sizePct: 100, bold: false, italic: false };
        items.props.columns = [{ key: 'note', label: 'Remark', visible: true, align: 'left', parts: [part] }];
        assert.match(renderBlock(items, ctx, DEFAULT_THEME, pdf), />Remark</, 'Note is empty but its HSN part is not');
        items.props.columns[0].parts = [{ ...part, key: 'productCustom.gone' }];
        assert.deepEqual(
            validateDocumentRefs(documentSchema.parse(docWith([items])), refs).map((i) => i.message),
            ['Unknown line-item field "productCustom.gone" in the Remark column.'],
        );
    });
});

describe('cell part separators and fallback text (CRM-370)', () => {
    const part = (key: string, extra: Partial<CellPart> = {}): CellPart => ({ id: `p-${key}`, key, label: '', placement: 'inline', sizePct: 100, bold: false, italic: false, ...extra });
    const tableWith = (parts: CellPart[]) => {
        const items = createBlock('lineItems', QUOTATION_FACTORY);
        items.props.columns = [{ key: 'productName', label: 'Item', visible: true, align: 'left', parts }];
        return renderBlock(items, ctx, DEFAULT_THEME, pdf);
    };

    it('puts an inline part after its separator (a space when none is set)', () => {
        assert.match(tableWith([part('manufacturer', { separator: ' | ' })]), /Switch \| <span>Cisco<\/span><\/td>/);
        assert.match(tableWith([part('manufacturer', { separator: '' })]), /Switch<span>Cisco<\/span><\/td>/);
        assert.match(tableWith([part('manufacturer')]), /Switch <span>Cisco<\/span><\/td>/);
        assert.match(tableWith([part('manufacturer', { separator: '<b>' })]), /Switch&lt;b&gt;<span>/, 'escaped');
    });

    it('prints the fallback text (after the label) when the line item has no value, and nothing without one', () => {
        const withFallback = tableWith([part('note', { placement: 'below', label: 'Note: ', fallback: '-' })]);
        assert.match(withFallback, /Configuration<div style="margin-top:0\.5mm">Note: -<\/div><\/td>/);
        assert.match(withFallback, /Includes mounting kit<\/div>/, 'a filled value still prints itself');
        assert.match(tableWith([part('note', { placement: 'below' })]), /Configuration<\/td>/);
    });

    it('tells the builder which parts print for a line item', () => {
        assert.equal(cellPartPrints({ note: '' }, { key: 'note' }), false);
        assert.equal(cellPartPrints({ note: '' }, { key: 'note', fallback: 'None' }), true);
        assert.equal(cellPartPrints({ productCustom: { warranty: '1 year' } }, { key: 'productCustom.warranty' }), true);
    });

    it('keeps separator and fallback within their limits', () => {
        const items = createBlock('lineItems', QUOTATION_FACTORY);
        items.props.columns[0].parts = [part('hsnCode', { separator: 'x'.repeat(11) })];
        assert.equal(documentSchema.safeParse(docWith([items])).success, false);
        items.props.columns[0].parts = [part('hsnCode', { fallback: 'x'.repeat(41) })];
        assert.equal(documentSchema.safeParse(docWith([items])).success, false);
        items.props.columns[0].parts = [part('hsnCode', { separator: ' / ', fallback: 'n/a' })];
        assert.equal(documentSchema.safeParse(docWith([items])).success, true);
    });
});

describe('Columns block: columns inside columns (CRM-404)', () => {
    const text = (content: string): BlockOf<'text'> => ({ ...createBlock('text', QUOTATION_FACTORY), props: { content: rich([content]) } });
    /** A Columns block with these blocks in its columns (two 50 / 50 columns when it has two). */
    const columnsOf = (...blocks: Block[][]): BlockOf<'columns'> => {
        const block = createBlock('columns', QUOTATION_FACTORY);
        block.props.columns = blocks.map((inner, i) => ({ ...block.props.columns[i % 2], id: `c_${i}_${block.id}`, widthPct: 100 / blocks.length, blocks: inner }));
        return block;
    };

    it('starts as two equal columns and takes one to four', () => {
        const block = createBlock('columns', QUOTATION_FACTORY);
        assert.deepEqual(block.props.columns.map((c) => [c.widthPct, c.blocks.length]), [[50, 0], [50, 0]]);
        assert.equal(documentSchema.safeParse(docWith([block])).success, true);
        assert.equal(documentSchema.safeParse(docWith([columnsOf([text('A box')])])).success, true, 'one column is a box');
        assert.equal(documentSchema.safeParse(docWith([columnsOf([], [], [], [], [])])).success, false);
        assert.equal(documentSchema.safeParse(docWith([columnsOf()])).success, false);
    });

    it(`nests ${COLUMNS_LIMITS.depth} levels deep (a section's columns are the first), in documents and saved blocks`, () => {
        const twoDeep = columnsOf([columnsOf([text('Deepest')])]);
        const threeDeep = columnsOf([twoDeep]);
        assert.equal(documentSchema.safeParse(docWith([twoDeep])).success, true);
        const refused = documentSchema.safeParse(docWith([threeDeep]));
        assert.equal(refused.success, false);
        assert.deepEqual(refused.error?.issues.map((i) => [i.path.join('.'), i.message]), [['body.0.columns.0.blocks.0', 'Columns can sit inside columns 3 levels deep at most.']]);
        assert.equal(savedItemContentSchema.safeParse({ kind: 'block', block: twoDeep }).success, true);
        assert.equal(savedItemContentSchema.safeParse({ kind: 'block', block: threeDeep }).success, false);
        assert.equal(savedItemContentSchema.safeParse({ kind: 'section', section: createSection([100], [[threeDeep]]) }).success, false);
    });

    it('prints its columns side by side with their own widths and styles, blocks inside in order', () => {
        const block = columnsOf([text('Left one'), text('Left two')], [columnsOf([text('Inner')])]);
        block.props.columns[0].widthPct = 30;
        block.props.columns[1].widthPct = 70;
        block.props.columns[1].style = { background: '#f1f5f9', verticalAlign: 'bottom' };
        const html = renderBlock(block, ctx, DEFAULT_THEME, pdf);
        assert.match(html, /<td style="width:30%;vertical-align:top;">.*Left one.*Left two.*<\/td><td style="width:70%;vertical-align:bottom;background:#f1f5f9;">/);
        assert.match(html, /<td style="width:70%[^>]*><div[^>]*><table[^>]*><tr><td style="width:100%;vertical-align:top;">.*Inner/);
        assert.equal(html.match(/<table/g)?.length, 2);
    });

    it('counts as empty when nothing inside prints, so "Hide when empty" drops the whole group', () => {
        const field = createBlock('field', QUOTATION_FACTORY);
        field.props.path = 'quotation.otherRef';
        const address = createBlock('address', QUOTATION_FACTORY);
        const block = columnsOf([field], [columnsOf([address])]);
        const blank = { quotation: { otherRef: '' } };
        assert.match(renderBlock(block, blank, DEFAULT_THEME, pdf), /^<div style=""><table/, 'still a (blank) row of columns without the switch');
        block.hideIfEmpty = true;
        assert.equal(renderBlock(block, blank, DEFAULT_THEME, pdf), '');
        assert.match(renderBlock(block, blank, DEFAULT_THEME, editor), /Other Reference/, 'the editor keeps its placeholders');
        assert.match(renderBlock(block, { quotation: { otherRef: 'PO-7' } }, DEFAULT_THEME, pdf), /PO-7/);
    });

    it('checks the blocks inside against the registry and the band, and its own widths', () => {
        const field = createBlock('field', QUOTATION_FACTORY);
        field.props.path = 'quotation.nope';
        const inner = columnsOf([createBlock('pageNumber', QUOTATION_FACTORY)], []);
        inner.props.columns[0].widthPct = 80;
        const doc = docWith([columnsOf([field], [inner])]);
        assert.deepEqual(
            validateDocumentRefs(doc, refs).map((i) => [i.path.join('.'), i.message]),
            [
                ['body.0.columns.0.blocks.0.props.columns.0.blocks.0.props.path', 'Unknown field "quotation.nope".'],
                ['body.0.columns.0.blocks.0.props.columns.1.blocks.0', 'Column widths must add up to 100%.'],
                ['body.0.columns.0.blocks.0.props.columns.1.blocks.0.props.columns.0.blocks.0', 'A pageNumber block can only be placed in the header or footer.'],
            ],
        );
        const header = docWith([columnsOf([createBlock('pageNumber', QUOTATION_FACTORY)])], 'header');
        assert.deepEqual(validateDocumentRefs(header, refs), []);
        header.page.headerOn = 'firstPage';
        assert.deepEqual(validateDocumentRefs(header, refs).map((i) => i.path.join('.')), ['header.0.columns.0.blocks.0.props.columns.0.blocks.0']);
    });

    it('is walked for images, and copied with new ids all the way down', () => {
        const image = createBlock('image', QUOTATION_FACTORY);
        image.props = { ...image.props, source: 'asset', assetKey: 'stamp-1' };
        const block = columnsOf([text('Seal')], [columnsOf([image])]);
        const doc = docWith([block]);
        assert.deepEqual(collectDocumentAssetKeys(doc), ['stamp-1']);
        assert.deepEqual(blocksIn(doc.body[0].columns).map((b) => b.type), ['columns', 'text', 'columns', 'image']);
        const copy = cloneBlock(block) as BlockOf<'columns'>;
        const ids = (b: Block): string[] => [b.id, ...(b.type === 'columns' ? b.props.columns.flatMap((c) => [c.id, ...c.blocks.flatMap(ids)]) : [])];
        assert.equal(ids(copy).length, 7);
        assert.equal(ids(copy).filter((id) => ids(block).includes(id)).length, 0);
        assert.equal(renderBlock(copy, ctx, DEFAULT_THEME, pdf), renderBlock(block, ctx, DEFAULT_THEME, pdf));
    });
});

describe('helpers', () => {
    it('normalizeWidths keeps proportions and sums to 100', () => {
        const widths = normalizeWidths([1, 1, 1]);
        assert.equal(Math.round(widths.reduce((s, w) => s + w, 0) * 100) / 100, 100);
        assert.deepEqual(normalizeWidths([30, 30]), [50, 50]);
    });

    it('cloneSection gives every section, column and block a new id', () => {
        const section = SYSTEM_TEMPLATES[0].build().body[2];
        const copy = cloneSection(section);
        assert.notEqual(copy.id, section.id);
        assert.notEqual(copy.columns[0].id, section.columns[0].id);
        assert.notEqual(copy.columns[0].blocks[0].id, section.columns[0].blocks[0].id);
        assert.equal(JSON.stringify(copy.columns[0].blocks[0].props), JSON.stringify(section.columns[0].blocks[0].props));
    });

    it('sections and blocks take a name that follows their copies; it is never printed (CRM-403)', () => {
        const doc = blankDocument(QUOTATION_FACTORY);
        const note = { ...createBlock('text', QUOTATION_FACTORY), name: 'Thank-you note', props: { content: rich(['Thank you']) } };
        doc.body = [{ ...createSection([100], [[note]]), name: 'Closing' }];
        const parsed = documentSchema.parse(doc);
        assert.equal(parsed.body[0].name, 'Closing');
        assert.equal(blockName(parsed.body[0].columns[0].blocks[0]), 'Thank-you note');
        assert.equal(blockName({ ...note, name: undefined }), 'Text: Thank you');
        assert.equal(sectionName(parsed.body[0], 0), 'Closing');
        assert.equal(sectionName(createSection([100]), 2), 'Section 3');
        const copy = cloneSection(parsed.body[0]);
        assert.equal(copy.name, 'Closing');
        assert.equal(copy.columns[0].blocks[0].name, 'Thank-you note');
        const html = renderDocument(parsed, {}, { mode: 'pdf', assetSrc: () => null }).body;
        assert.ok(html.includes('Thank you') && !html.includes('Closing') && !html.includes('Thank-you note'));
        assert.equal(documentSchema.safeParse({ ...doc, body: [{ ...doc.body[0], name: 'x'.repeat(61) }] }).success, false);
    });
});

describe('Page flow (CRM-422)', () => {
    it('prints page breaks, keep with next and the fewest lines only when set', () => {
        const theme = { ...DEFAULT_THEME };
        assert.equal(styleToCss({ breakBefore: true, keepWithNext: true }, theme), 'break-before:page;page-break-before:always;break-after:avoid;page-break-after:avoid;');
        assert.equal(styleToCss({ breakAfter: true, keepWithNext: true }, theme), 'break-after:page;page-break-after:always;');
        assert.doesNotMatch(bandBaseCss(theme), /orphans/);
        assert.match(bandBaseCss({ ...theme, minLines: 3 }), /orphans:3;widows:3;$/);
    });
});

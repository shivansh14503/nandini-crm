import { QUOTATION_LINE_ITEM_COLUMNS } from '../fieldRegistry.js';
import type { Block, BlockOf, PdfDocument, ShowRule, Style, TablePart, TableRow } from '../document/index.js';
import {
    createColumn,
    DEFAULT_THEME,
    DOCUMENT_VERSION,
    lineItemColumnFrom,
    newId,
    newTableAggregate,
    newTableCell,
    newTableItem,
    newTableText,
    withDescriptionUnderName,
} from '../document/index.js';
import { address, box, caption, details, field, logo, make, section, standardFooter, text, title, type SystemTemplate } from './types.js';

/**
 * Starter gallery (CRM-432): ready-made designs an admin can start a new template from. Unlike the system templates
 * they are not stored as templates: the New template gallery lists them and the builder opens a copy.
 */
export type StarterTemplate = Omit<SystemTemplate, 'isDefaultCandidate'>;

// ─── Pieces ─────────────────────────────────────────────────────────────────────

const allSides = { top: true, right: true, bottom: true, left: true };
const boxed: Style = { border: { width: 1, style: 'solid', color: '#94a3b8', radius: 0, sides: allSides }, padding: box(2) };
const card: Style = { background: '#f8fafc', border: { width: 1, style: 'solid', color: '#e2e8f0', radius: 6, sides: allSides }, padding: box(3) };
const muted: Style = { color: '#64748b', fontSize: 7.5 };

const showWhen = (action: ShowRule['action'], conditions: ShowRule['when']['conditions']): ShowRule => ({ action, when: { match: 'all', conditions } });

type ColumnSpec = [key: string, label?: string, widthPct?: number, align?: 'left' | 'center' | 'right'];

/** Line-item columns in the given order (the Description printed under the item name when listed). */
function itemColumns(specs: ColumnSpec[]): BlockOf<'lineItems'>['props']['columns'] {
    const columns = specs.map(([key, label, widthPct, align]) => {
        const info = QUOTATION_LINE_ITEM_COLUMNS.find((c) => c.key === key);
        if (!info) throw new Error(`Unknown line-item column ${key}`);
        const column = { ...lineItemColumnFrom(info), visible: true, ...(label ? { label } : {}), ...(align ? { align } : {}) };
        return widthPct === undefined ? column : { ...column, widthPct };
    });
    return withDescriptionUnderName(columns);
}

function lineItems(specs: ColumnSpec[], look: Partial<BlockOf<'lineItems'>['props']> = {}): BlockOf<'lineItems'> {
    return make('lineItems', (b) => ({ ...b, props: { ...b.props, columns: itemColumns(specs), ...look } }));
}

/** The Totals block with some rows relabelled. */
function totals(labels: Partial<Record<BlockOf<'totals'>['props']['rows'][number]['key'], string>> = {}, look: Partial<BlockOf<'totals'>['props']> = {}): BlockOf<'totals'> {
    return make('totals', (b) => ({ ...b, props: { ...b.props, ...look, rows: b.props.rows.map((row) => (labels[row.key] ? { ...row, label: labels[row.key] as string } : row)) } }));
}

/** A Terms block showing the listed sections, in that order, under these titles. */
function terms(sections: [key: BlockOf<'terms'>['props']['sections'][number]['key'], title: string][], style: Style = {}): BlockOf<'terms'> {
    return make('terms', (b) => {
        const listed = sections.map(([key, sectionTitle]) => ({ key, title: sectionTitle, visible: true }));
        const rest = b.props.sections.filter((s) => !sections.some(([key]) => key === s.key)).map((s) => ({ ...s, visible: false }));
        return { ...b, style: { ...b.style, ...style }, props: { ...b.props, sections: [...listed, ...rest] } };
    });
}

function bankDetails(visible: BlockOf<'bankDetails'>['props']['rows'][number]['key'][], look: Partial<BlockOf<'bankDetails'>['props']> = {}): BlockOf<'bankDetails'> {
    return make('bankDetails', (b) => {
        const rows = visible.map((key) => ({ ...(b.props.rows.find((r) => r.key === key) as (typeof b.props.rows)[number]), visible: true }));
        const rest = b.props.rows.filter((r) => !visible.includes(r.key)).map((r) => ({ ...r, visible: false }));
        return { ...b, props: { ...b.props, ...look, rows: [...rows, ...rest] } };
    });
}

function signature(captionText: string, props: Partial<BlockOf<'signature'>['props']> = {}, style: Style = {}): BlockOf<'signature'> {
    return make('signature', (b) => ({ ...b, style: { ...b.style, ...style }, props: { ...b.props, caption: captionText, ...props } }));
}

/** A one-column Columns block: a box around a group of blocks. */
function group(blocks: Block[], columnStyle: Style, rule?: ShowRule): BlockOf<'columns'> {
    return make('columns', (b) => ({ ...b, ...(rule ? { showWhen: rule } : {}), props: { columns: [createColumn(100, blocks, columnStyle)] } }));
}

const cellText = (value: string, bold = false): TablePart => ({ ...newTableText(value), bold });
const row = (parts: TablePart[][], extra: Partial<TableRow> = {}): TableRow => ({ id: newId('r'), cells: parts.map((p) => newTableCell(p)), ...extra });

/** GST by rate: taxable amount and tax per rate, CGST / SGST or IGST as the quotation charges, totals underneath. */
function gstSummary(): BlockOf<'table'> {
    const charged = (path: string) => showWhen('show', [{ field: path, op: 'gt', value: '0' }]);
    return make('table', (b) => ({
        ...b,
        showWhen: charged('totals.totalTaxFormatted'),
        props: {
            ...b.props,
            columns: [
                { id: newId('k'), widthPct: 14 },
                { id: newId('k') },
                { id: newId('k'), showWhen: charged('totals.cgstFormatted') },
                { id: newId('k'), showWhen: charged('totals.sgstFormatted') },
                { id: newId('k'), showWhen: charged('totals.igstFormatted') },
                { id: newId('k') },
            ],
            head: [row(['GST', 'Taxable Amount', 'CGST', 'SGST', 'IGST', 'GST Amount'].map((label) => [newTableText(label)]))],
            body: [row(['taxRate', 'taxableAmount', 'cgst', 'sgst', 'igst', 'gstAmount'].map((key) => [newTableItem(key)]), { repeat: { list: 'gstRates' } })],
            foot: [row([[cellText('Total', true)], ...['taxableAmount', 'cgst', 'sgst', 'igst', 'gstAmount'].map((key) => [{ ...newTableAggregate('sum', key, 'currency'), bold: true }])])],
            borders: 'grid',
            borderColor: '#94a3b8',
            headBackground: '#f1f5f9',
            headColor: '#0f172a',
            footBackground: '#f8fafc',
            fontSize: 7.5,
            cellPadding: 1,
        },
    }));
}

const companyBlock = (): Block[] => [
    title([{ field: 'company.companyName' }], 3, { margin: box(0, 0, 0.5, 0) }),
    text([[{ field: 'company.companyAddress' }]], {}, true),
    field('company.companyPhone', 'Phone'),
    field('company.companyEmail', 'Email'),
    field('company.companyGstin', 'GSTIN'),
];

const page = (margins: Partial<PdfDocument['page']['margins']> = {}): PdfDocument['page'] => ({
    size: 'A4',
    orientation: 'portrait',
    margins: { top: 12, right: 10, bottom: 18, left: 10, header: 0, footer: 5, ...margins },
    headerOn: 'everyPage',
});

// ─── Starters ───────────────────────────────────────────────────────────────────

const taxInvoiceStarter: StarterTemplate = {
    key: 'quotation-tax-invoice',
    module: 'QUOTATION',
    name: 'Tax invoice style',
    description: 'Laid out like a GST tax invoice: seller and buyer GSTINs, place of supply, HSN and the GST split per item, a GST summary by rate, bank details and the signatory.',
    build: () => ({
        version: DOCUMENT_VERSION,
        page: page({ top: 10, bottom: 16 }),
        theme: { ...DEFAULT_THEME, fontSize: 8.5, lineHeight: 1.35 },
        header: [],
        body: [
            section([100], [[title(['QUOTATION'], 2, { textAlign: 'center', letterSpacing: 2, margin: box(0) })]], { ...boxed, padding: box(1.5) }),
            section(
                [55, 45],
                [
                    [logo(12, { margin: box(0, 0, 1, 0) }), ...companyBlock(), field('company.companyState', 'State')],
                    [details([['quotation.code', 'Quotation No.'], ['quotation.date', 'Date'], ['quotation.validUntil', 'Valid Till'], ['quotation.otherRef', 'Reference'], ['salesPerson.fullName', 'Sales Person']], { labelWidthPct: 42 })],
                ],
                {},
                [boxed, boxed],
            ),
            section(
                [50, 50],
                [
                    [
                        caption('Bill To (Buyer)'),
                        title([{ field: 'customer.organizationName' }], 3, { fontSize: 9.5, margin: box(0) }),
                        address('billing', ''),
                        field('customer.gstNo', 'GSTIN', {}, { labelBold: true }),
                        field('billing.state', 'Place of Supply'),
                        field('customer.contactName', 'Contact'),
                    ],
                    [caption('Ship To (Consignee)'), address('shipping', '')],
                ],
                {},
                [boxed, boxed],
            ),
            section([100], [[field('quotation.subject', 'Subject', { margin: box(2, 0, 0, 0) }, { labelBold: true })]]),
            section(
                [100],
                [
                    [
                        lineItems(
                            [
                                ['srNo', 'Sr.', 5, 'center'],
                                ['productName', 'Description of Goods / Services'],
                                ['description'],
                                ['hsnCode', 'HSN / SAC', 9],
                                ['quantity', 'Qty', 6],
                                ['rate', 'Rate', 10],
                                ['taxableAmount', 'Taxable Value', 12],
                                ['taxRate', 'GST', 6],
                                ['cgst', 'CGST', 9],
                                ['sgst', 'SGST', 9],
                                ['igst', 'IGST', 9],
                                ['amountWithGst', 'Amount', 12],
                            ],
                            { headerBackground: '#f1f5f9', headerColor: '#0f172a', borderColor: '#94a3b8', fontSize: 7.5 },
                        ),
                    ],
                ],
            ),
            section([60, 40], [[make('amountInWords'), gstSummary()], [totals({ subtotal: 'Taxable Value' })]], { margin: box(2, 0, 0, 0), avoidPageBreak: true }, [{ padding: box(0, 3, 0, 0) }, {}]),
            section([100], [[make('customFields')]]),
            section(
                [60, 40],
                [
                    [bankDetails(['accountName', 'bankName', 'accountNo', 'ifscCode']), terms([['termsAndConditions', 'Declaration and Terms'], ['paymentTerms', 'Payment Terms']])],
                    [text([['For ', { field: 'company.companyName', bold: true }]], { textAlign: 'right' }), signature('Authorised Signatory', { heightMm: 16 })],
                ],
                { margin: box(3, 0, 0, 0), avoidPageBreak: true },
                [{ padding: box(0, 3, 0, 0) }, {}],
            ),
        ],
        footer: standardFooter(),
    }),
};

/** UPI payment link for the grand total; shown only when the bank account has a UPI ID and the quotation is in rupees. */
const UPI_VALUE = 'upi://pay?pa={company.bank.upiId}&pn={company.companyName}&am={totals.grandTotalFormatted}&cu=INR&tn={quotation.code}';

const proformaStarter: StarterTemplate = {
    key: 'quotation-proforma',
    module: 'QUOTATION',
    name: 'Proforma invoice',
    description: 'For advance payment: an invoice-style page with items and totals, the bank details and a UPI QR code that pays the grand total.',
    build: () => ({
        version: DOCUMENT_VERSION,
        page: page(),
        theme: { ...DEFAULT_THEME },
        header: [],
        body: [
            section(
                [55, 45],
                [[logo(14, { margin: box(0, 0, 1, 0) }), ...companyBlock()], [title(['PROFORMA INVOICE'], 1, { textAlign: 'right', color: 'accent', fontSize: 18, letterSpacing: 1 }), details([['quotation.code', 'Proforma No.'], ['quotation.date', 'Date'], ['quotation.validUntil', 'Valid Till'], ['quotation.otherRef', 'Reference']], { labelWidthPct: 45 })]],
                { padding: box(0, 0, 2, 0), border: { width: 2, style: 'solid', color: 'accent', radius: 0, sides: { top: false, right: false, bottom: true, left: false } } },
            ),
            section(
                [50, 50],
                [
                    [caption('Bill To'), title([{ field: 'customer.organizationName' }], 3, { fontSize: 10, margin: box(0) }), address('billing', ''), field('customer.gstNo', 'GSTIN'), field('customer.contactName', 'Kind Attn')],
                    [caption('Ship To'), address('shipping', ''), field('salesPerson.fullName', 'Sales Person', { margin: box(1.5, 0, 0, 0) })],
                ],
                { margin: box(3, 0, 0, 0) },
            ),
            section([100], [[field('quotation.subject', 'Subject', { margin: box(2, 0, 0, 0) }, { labelBold: true })]]),
            section([100], [[make('lineItems')]]),
            section([55, 45], [[make('amountInWords')], [totals({ grandTotal: 'Amount Payable' })]], { margin: box(2, 0, 0, 0), avoidPageBreak: true }, [{ padding: box(0, 4, 0, 0) }, {}]),
            section(
                [65, 35],
                [
                    [bankDetails(['accountName', 'bankName', 'accountNo', 'ifscCode', 'upiId'], { title: 'Pay to', bordered: true })],
                    [
                        group(
                            [caption('Scan to pay', { textAlign: 'center' }), make('code', (b) => ({ ...b, props: { ...b.props, value: UPI_VALUE, sizeMm: 28, align: 'center' } })), text([['Any UPI app']], { ...muted, textAlign: 'center' })],
                            card,
                            showWhen('show', [
                                { field: 'company.bank.upiId', op: 'not_empty' },
                                { field: 'quotation.exchangeRate', op: 'empty' },
                            ]),
                        ),
                    ],
                ],
                { margin: box(4, 0, 0, 0), avoidPageBreak: true },
                [{ padding: box(0, 4, 0, 0) }, {}],
            ),
            section([100], [[make('customFields'), terms([['paymentTerms', 'Payment Terms'], ['termsAndConditions', 'Terms & Conditions'], ['remarks', 'Remarks']])]]),
            section(
                [60, 40],
                [[text([[{ text: 'This is a proforma invoice, not a tax invoice. The tax invoice is issued on supply.', italic: true }]], muted)], [signature('Authorised Signatory')]],
                { margin: box(4, 0, 0, 0), avoidPageBreak: true },
            ),
        ],
        footer: standardFooter('*This is a computer generated proforma invoice and does not require any stamp or signature*'),
    }),
};

const exportStarter: StarterTemplate = {
    key: 'quotation-export',
    module: 'QUOTATION',
    name: 'Export (USD)',
    description: 'For overseas customers in another currency: currency and exchange rate, buyer and consignee with country, no GST columns, SWIFT bank details.',
    build: () => ({
        version: DOCUMENT_VERSION,
        page: page(),
        theme: { ...DEFAULT_THEME },
        header: [],
        body: [
            section(
                [50, 50],
                [[logo(15)], [title(['EXPORT QUOTATION'], 1, { textAlign: 'right', color: 'accent', fontSize: 18, letterSpacing: 1 })]],
                { margin: box(0, 0, 2, 0) },
                [{ verticalAlign: 'middle' }, { verticalAlign: 'middle' }],
            ),
            section(
                [55, 45],
                [
                    [title([{ field: 'company.companyName' }], 3, { margin: box(0, 0, 0.5, 0) }), text([[{ field: 'company.companyAddress' }]], {}, true), field('company.companyPhone', 'Phone'), field('company.companyEmail', 'Email'), field('company.companyWebsite', 'Web')],
                    [details([['quotation.code', 'Quotation No.'], ['quotation.date', 'Date'], ['quotation.validUntil', 'Valid Till'], ['quotation.currency', 'Currency'], ['quotation.exchangeRate', 'Exchange Rate'], ['quotation.otherRef', 'Buyer Ref.']], { labelWidthPct: 42 })],
                ],
                { margin: box(0, 0, 2, 0) },
                [{ padding: box(0, 3, 0, 0) }, card],
            ),
            section(
                [50, 50],
                [
                    [caption('Buyer'), title([{ field: 'customer.organizationName' }], 3, { fontSize: 10, margin: box(0) }), make('address', (b) => ({ ...b, props: { ...b.props, which: 'billing', title: '', parts: { ...b.props.parts, country: true } } })), field('customer.contactName', 'Attn'), field('customer.contactEmail', 'Email')],
                    [caption('Consignee'), make('address', (b) => ({ ...b, props: { ...b.props, which: 'shipping', title: '', parts: { ...b.props.parts, country: true } } }))],
                ],
                {},
                [boxed, boxed],
            ),
            section([100], [[field('quotation.subject', 'Subject', { margin: box(3, 0, 0, 0) }, { labelBold: true })]]),
            section(
                [100],
                [
                    [
                        lineItems(
                            [
                                ['srNo', 'No.', 6, 'center'],
                                ['productName', 'Description'],
                                ['description'],
                                ['hsnCode', 'HS Code', 10],
                                ['quantity', 'Qty', 8],
                                ['rate', 'Unit Price', 14],
                                ['discount', 'Discount', 9],
                                ['taxableAmount', 'Amount', 15],
                            ],
                            { headerBackground: 'transparent', headerColor: 'accent', borders: 'rows', borderColor: '#cbd5e1' },
                        ),
                    ],
                ],
            ),
            section(
                [55, 45],
                [[make('amountInWords'), text([['Prices are in ', { field: 'quotation.currency' }, '.']], { ...muted, margin: box(1, 0, 0, 0) })], [totals({ subtotal: 'Total', grandTotal: 'Total Amount' }, { bordered: false })]],
                { margin: box(2, 0, 0, 0), avoidPageBreak: true },
                [{ padding: box(0, 4, 0, 0) }, {}],
            ),
            section(
                [55, 45],
                [[bankDetails(['accountName', 'bankName', 'accountNo', 'swiftCode', 'ifscCode', 'bankAddress'], { title: 'Bank Details for Remittance' })], [signature('Authorised Signatory', {}, { margin: box(6, 0, 0, 0) })]],
                { margin: box(4, 0, 0, 0), avoidPageBreak: true },
                [{ padding: box(0, 4, 0, 0) }, {}],
            ),
            section([100], [[make('customFields'), terms([['termsAndConditions', 'Terms of Delivery and Sale'], ['paymentTerms', 'Payment Terms'], ['remarks', 'Remarks']])]]),
        ],
        footer: standardFooter(),
    }),
};

const serviceStarter: StarterTemplate = {
    key: 'quotation-service',
    module: 'QUOTATION',
    name: 'Service quotation',
    description: 'For services and projects: the scope of work from the remarks, service lines without product columns, a payment schedule and a customer acceptance block.',
    build: () => ({
        version: DOCUMENT_VERSION,
        page: page({ top: 14 }),
        theme: { ...DEFAULT_THEME },
        header: [],
        body: [
            section(
                [60, 40],
                [
                    [logo(12, { margin: box(0, 0, 1, 0) }), title([{ field: 'company.companyName' }], 3, { margin: box(0) }), text([[{ field: 'company.companyAddress' }], [{ field: 'company.companyPhone' }, '  ', { field: 'company.companyEmail' }]], { fontSize: 8, color: '#475569' }, true)],
                    [title(['SERVICE QUOTATION'], 2, { textAlign: 'right', color: 'accent', letterSpacing: 1, margin: box(0) }), text([[{ field: 'quotation.code', bold: true }], ['Date: ', { field: 'quotation.date' }]], { textAlign: 'right' })],
                ],
                {},
                [{ verticalAlign: 'middle' }, { verticalAlign: 'middle' }],
            ),
            section(
                [47, 6, 47],
                [
                    [caption('Prepared For'), title([{ field: 'customer.organizationName' }], 3, { fontSize: 10, margin: box(0) }), address('billing', ''), field('customer.contactName', 'Attn', { margin: box(1, 0, 0, 0) }), field('customer.contactEmail', 'Email'), field('customer.contactMobile', 'Phone')],
                    [],
                    [caption('Proposal Details'), details([['quotation.validUntil', 'Valid Until'], ['salesPerson.fullName', 'Prepared By'], ['salesPerson.phone', 'Phone'], ['salesPerson.email', 'Email'], ['quotation.otherRef', 'Reference']], { labelWidthPct: 40, valueBold: false })],
                ],
                { margin: box(4, 0, 0, 0) },
                [card, {}, card],
            ),
            section([100], [[title([{ field: 'quotation.subject' }], 3, { fontSize: 11, margin: box(4, 0, 0, 0) })]]),
            section([100], [[terms([['remarks', 'Scope of Work']], { margin: box(1, 0, 0, 0) })]]),
            section(
                [100],
                [
                    [
                        lineItems(
                            [
                                ['srNo', '#', 5, 'center'],
                                ['productName', 'Service'],
                                ['description'],
                                ['quantity', 'Qty / Hours', 11],
                                ['rate', 'Rate', 13],
                                ['discount', 'Discount', 9],
                                ['taxRate', 'GST', 7],
                                ['taxableAmount', 'Amount', 14],
                            ],
                            { headerBackground: 'transparent', headerColor: 'accent', borders: 'rows', borderColor: '#e2e8f0', zebra: true },
                        ),
                    ],
                ],
            ),
            section([55, 45], [[make('amountInWords')], [totals({}, { bordered: false })]], { margin: box(3, 0, 0, 0), avoidPageBreak: true }, [{ padding: box(0, 5, 0, 0) }, {}]),
            section([100], [[make('customFields'), terms([['paymentTerms', 'Payment Schedule'], ['termsAndConditions', 'Terms & Conditions']])]]),
            section(
                [47, 6, 47],
                [
                    [text([['For ', { field: 'company.companyName', bold: true }]]), signature('Authorised Signatory', { source: 'salesPerson', align: 'left' })],
                    [],
                    [caption('Accepted by the customer'), signature('Signature, name and date', { align: 'left' })],
                ],
                { margin: box(6, 0, 0, 0), avoidPageBreak: true },
            ),
        ],
        footer: standardFooter(),
    }),
};

const amcStarter: StarterTemplate = {
    key: 'quotation-amc',
    module: 'QUOTATION',
    name: 'AMC quotation',
    description: 'Annual maintenance contract: the contract period and what it covers, the covered equipment with yearly charges, payment and contract terms, and a renewal note.',
    build: () => ({
        version: DOCUMENT_VERSION,
        page: page(),
        theme: { ...DEFAULT_THEME },
        header: [],
        body: [
            section(
                [55, 45],
                [
                    [logo(12, { margin: box(0, 0, 1, 0) }), ...companyBlock()],
                    [title(['ANNUAL MAINTENANCE CONTRACT'], 2, { textAlign: 'right', color: 'accent', fontSize: 11.5, margin: box(0) }), text([['Quotation']], { textAlign: 'right', color: '#475569', margin: box(0, 0, 1, 0) }), details([['quotation.code', 'Quotation No.'], ['quotation.date', 'Date'], ['quotation.validUntil', 'Valid Till']], { labelWidthPct: 45 })],
                ],
                { padding: box(0, 0, 2, 0), border: { width: 1, style: 'solid', color: '#cbd5e1', radius: 0, sides: { top: false, right: false, bottom: true, left: false } } },
            ),
            section(
                [50, 50],
                [
                    [caption('Customer'), title([{ field: 'customer.organizationName' }], 3, { fontSize: 10, margin: box(0) }), address('billing', ''), field('customer.gstNo', 'GSTIN'), field('customer.contactName', 'Contact')],
                    [caption('Site'), address('shipping', ''), field('salesPerson.fullName', 'Account Manager', { margin: box(1.5, 0, 0, 0) }), field('salesPerson.phone', 'Phone')],
                ],
                { margin: box(3, 0, 0, 0) },
            ),
            section([100], [[field('quotation.subject', 'Subject', { margin: box(2, 0, 0, 0) }, { labelBold: true })]]),
            section(
                [100],
                [
                    [
                        group(
                            [
                                caption('Contract and coverage'),
                                text([
                                    [{ text: 'Contract period: ', bold: true }, '12 months from the date of your purchase order.'],
                                    [{ text: 'Preventive maintenance: ', bold: true }, '4 visits a year, scheduled with you.'],
                                    [{ text: 'Breakdown support: ', bold: true }, 'unlimited calls, response within one working day.'],
                                    [{ text: 'Spare parts: ', bold: true }, 'charged separately unless listed below.'],
                                ]),
                            ],
                            card,
                        ),
                    ],
                ],
                { margin: box(3, 0, 0, 0) },
            ),
            section(
                [100],
                [
                    [
                        lineItems(
                            [
                                ['srNo', '#', 5, 'center'],
                                ['productName', 'Equipment / Service Covered'],
                                ['description'],
                                ['quantity', 'Units', 8],
                                ['rate', 'Yearly Charge', 14],
                                ['taxRate', 'GST', 7],
                                ['taxableAmount', 'Amount', 14],
                            ],
                            { headerBackground: '#f1f5f9', headerColor: '#0f172a', borderColor: '#cbd5e1' },
                        ),
                    ],
                ],
            ),
            section([55, 45], [[make('amountInWords')], [totals({ grandTotal: 'Contract Value' })]], { margin: box(2, 0, 0, 0), avoidPageBreak: true }, [{ padding: box(0, 4, 0, 0) }, {}]),
            section([100], [[make('customFields'), terms([['paymentTerms', 'Payment Terms'], ['termsAndConditions', 'Contract Terms'], ['remarks', 'Remarks']])]]),
            section(
                [60, 40],
                [[text([[{ text: 'The contract renews on payment of the renewal invoice. Charges may be revised at renewal.', italic: true }]], muted)], [signature('Authorised Signatory')]],
                { margin: box(4, 0, 0, 0), avoidPageBreak: true },
            ),
        ],
        footer: standardFooter(),
    }),
};

export const STARTER_TEMPLATES: readonly StarterTemplate[] = [taxInvoiceStarter, proformaStarter, exportStarter, serviceStarter, amcStarter];

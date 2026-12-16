import type { Block, BlockOf, BlockType, Column, PageMargins, PdfDocument, RichInline, RichText, Section, SectionPages, Style, TableAggregate, TableCell, TableNumberFormat, TablePart, TableRow, Theme } from './schema.js';
import { DOCUMENT_VERSION, SUMMARY_TOTAL_ROWS, withDescriptionUnderName } from './upgrades.js';

/** Factories for new blocks / sections / documents and small helpers shared by templates and the builder. */

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function newId(prefix: string): string {
    let suffix = '';
    for (let i = 0; i < 10; i++) suffix += ID_ALPHABET[Math.floor(Math.random() * ID_ALPHABET.length)];
    return `${prefix}-${suffix}`;
}

export const DEFAULT_MARGINS: PageMargins = { top: 12, right: 10, bottom: 18, left: 10, header: 0, footer: 6 };

export const DEFAULT_THEME: Theme = {
    accentColor: '#1d4ed8',
    textColor: '#1f2937',
    fontSize: 9.5,
    lineHeight: 1.4,
    companyName: 'Nandini Infosys Pvt. Ltd.',
    companyAddress: '',
    companyPhone: '',
    companyEmail: '',
    companyGstNumber: '',
    companyWebsite: '',
};

// ─── Rich text ──────────────────────────────────────────────────────────────────

/** Inline content shorthand: a string, `{ field: path }`, or `{ text, bold?, italic?, color? }`. */
export type InlineSpec = string | { field: string; bold?: boolean } | { text: string; bold?: boolean; italic?: boolean; color?: string } | { br: true };

function toInline(spec: InlineSpec): RichInline {
    if (typeof spec === 'string') return { type: 'text', text: spec };
    if ('br' in spec) return { type: 'hardBreak' };
    const marks: NonNullable<Extract<RichInline, { type: 'text' }>['marks']> = [];
    if (spec.bold) marks.push({ type: 'bold' });
    if ('italic' in spec && spec.italic) marks.push({ type: 'italic' });
    if ('color' in spec && spec.color) marks.push({ type: 'textStyle', attrs: { color: spec.color } });
    if ('field' in spec) return { type: 'field', attrs: { path: spec.field }, ...(marks.length ? { marks } : {}) };
    return { type: 'text', text: spec.text, ...(marks.length ? { marks } : {}) };
}

/** `rich(['Hello ', { field: 'customer.contactName' }], ['Second line'])`; empty strings are dropped. */
export function rich(...paragraphs: InlineSpec[][]): RichText {
    return {
        type: 'doc',
        content: paragraphs.map((p) => {
            const content = p.filter((s) => s !== '').map(toInline);
            return content.length ? { type: 'paragraph' as const, content } : { type: 'paragraph' as const };
        }),
    };
}

/** Plain text of rich text (fields as `{path}`), e.g. for layer names. */
export function richTextPlain(content: RichText): string {
    return content.content
        .map((p) => (p.content ?? []).map((n) => (n.type === 'text' ? n.text : n.type === 'field' ? `{${n.attrs.path}}` : ' ')).join(''))
        .join(' ')
        .trim();
}

// ─── Blocks ─────────────────────────────────────────────────────────────────────

export interface LineItemColumnInfo {
    key: string;
    label: string;
    align: 'left' | 'right' | 'center';
    defaultVisible: boolean;
    widthPct?: number;
    /** False: only added from the builder's Add column picker, not part of a new Line items block. Missing = part of it. */
    inNewTables?: boolean;
}

/** A field a new block starts with: its path and label. */
export interface FieldRef {
    path: string;
    label: string;
}

/**
 * The record fields new Field, Details list and QR / barcode blocks start with (CRM-433): its number, its date and the
 * date it runs until. Omitted = a quotation's.
 */
export interface RecordFieldDefaults {
    number: FieldRef;
    date: FieldRef;
    until: FieldRef;
}

const QUOTATION_RECORD_FIELDS: RecordFieldDefaults = {
    number: { path: 'quotation.code', label: 'Quote No.' },
    date: { path: 'quotation.date', label: 'Date' },
    until: { path: 'quotation.validUntil', label: 'Valid Till' },
};

export interface BlockFactoryInput {
    lineItemColumns: LineItemColumnInfo[];
    recordFields?: RecordFieldDefaults;
}

/** What new blocks of a module are made from: its registry's line-item columns and record fields. */
export const blockFactoryInputOf = (registry: { lineItemColumns: LineItemColumnInfo[]; recordFields?: RecordFieldDefaults }): BlockFactoryInput => ({
    lineItemColumns: registry.lineItemColumns,
    ...(registry.recordFields ? { recordFields: registry.recordFields } : {}),
});

export const BLOCK_LABELS: Record<BlockType, string> = {
    title: 'Title',
    text: 'Text',
    image: 'Image',
    divider: 'Divider',
    spacer: 'Spacer',
    pageBreak: 'Page break',
    field: 'Field',
    detailsList: 'Details list',
    address: 'Address',
    lineItems: 'Line items',
    totals: 'Totals',
    amountInWords: 'Amount in words',
    terms: 'Terms',
    customFields: 'Custom fields',
    bankDetails: 'Bank details',
    pageNumber: 'Page number',
    signature: 'Signature',
    code: 'QR code / barcode',
    table: 'Table',
    columns: 'Columns',
};

/** What a footer section's `pages` setting reads as (CRM-426); no setting = every page. */
export const SECTION_PAGES_LABELS: Record<SectionPages, string> = {
    first: 'First page only',
    last: 'Last page only',
    notFirst: 'Every page but the first',
    notLast: 'Every page but the last',
};

/** Short human name of a block for layer labels, breadcrumbs and version comparisons: the name an admin gave it, else its type and text ("Title: Quotation"). */
export function blockName(block: Block): string {
    if (block.name) return block.name;
    if (block.type === 'title' || block.type === 'text') {
        const text = richTextPlain(block.props.content);
        return text ? `${BLOCK_LABELS[block.type]}: ${text.length > 28 ? `${text.slice(0, 28)}…` : text}` : BLOCK_LABELS[block.type];
    }
    if (block.type === 'code') return block.props.kind === 'qr' ? 'QR code' : 'Barcode';
    return BLOCK_LABELS[block.type];
}

/** What a section is called in the Layers panel and in version comparisons: its name, else its place in the band ("Section 2"). */
export const sectionName = (section: Pick<Section, 'name'>, index: number): string => section.name || `Section ${index + 1}`;

const style = (s: Style = {}): Style => s;

/** A Line items block's column for a registry column (shown as the registry says). */
export function lineItemColumnFrom(c: LineItemColumnInfo): BlockOf<'lineItems'>['props']['columns'][number] {
    return { key: c.key, label: c.label, visible: c.defaultVisible, align: c.align, ...(c.widthPct !== undefined ? { widthPct: c.widthPct } : {}) };
}

/** The columns of a new Line items block: the registry's, less those only offered in the Add column picker. */
export function lineItemColumnsFrom(columns: LineItemColumnInfo[]): BlockOf<'lineItems'>['props']['columns'] {
    return columns.filter((c) => c.inNewTables !== false).map(lineItemColumnFrom);
}

/** A new Bank Details block's rows: the usual ones shown, the rest ready to switch on. */
export const DEFAULT_BANK_DETAIL_ROWS: BlockOf<'bankDetails'>['props']['rows'] = [
    { key: 'accountName', label: 'Account Name', visible: true },
    { key: 'bankName', label: 'Bank Name', visible: true },
    { key: 'accountNo', label: 'Account No', visible: true },
    { key: 'ifscCode', label: 'IFSC Code', visible: true },
    { key: 'bankAddress', label: 'Bank Address', visible: true },
    { key: 'typeOfAccount', label: 'Type Of Account', visible: false },
    { key: 'upiId', label: 'UPI ID', visible: false },
    { key: 'swiftCode', label: 'SWIFT Code', visible: false },
];

// ─── Table block pieces (CRM-371) ───────────────────────────────────────────────

/** A fixed-text cell part. */
export const newTableText = (text: string): TablePart => ({ id: newId('p'), kind: 'text', text, placement: 'below', sizePct: 100, bold: false, italic: false });

/** A record field in a table cell (`quotation.code`). */
export const newTableField = (path: string): TablePart => ({ id: newId('p'), kind: 'field', path, label: '', placement: 'below', sizePct: 100, bold: false, italic: false });

/** A field of the repeating row's item (`taxableAmount`). */
export const newTableItem = (key: string): TablePart => ({ id: newId('p'), kind: 'item', key, label: '', placement: 'below', sizePct: 100, bold: false, italic: false });

/** A sum (or count…) of an item field over the repeating row's items. */
export const newTableAggregate = (fn: TableAggregate, key: string | undefined, format: TableNumberFormat): TablePart => ({
    id: newId('p'),
    kind: 'aggregate',
    fn,
    ...(key ? { key } : {}),
    format,
    label: '',
    placement: 'below',
    sizePct: 100,
    bold: false,
    italic: false,
});

/** A cell holding `parts` (none = empty). */
export const newTableCell = (parts: TablePart[] = []): TableCell => ({ id: newId('t'), parts });

/** A row of empty cells, one per column. */
export const newTableRow = (columnCount: number): TableRow => ({ id: newId('r'), cells: Array.from({ length: columnCount }, () => newTableCell()) });

type TableProps = BlockOf<'table'>['props'];

/** The parts of a Table's look a style preset sets (CRM-373). */
export type TableLook = Pick<TableProps, 'borders' | 'borderColor' | 'headBackground' | 'headColor' | 'footBackground' | 'zebra'>;

export interface TableStylePreset {
    key: string;
    label: string;
    look: TableLook;
}

/** Ready-made looks for a Table; the first is a new table's. A preset sets every one of these props (omitted = none). */
export const TABLE_STYLE_PRESETS: readonly TableStylePreset[] = [
    { key: 'accent', label: 'Accent heading', look: { borders: 'grid', borderColor: '#cbd5e1', headBackground: 'accent', headColor: '#ffffff', zebra: false } },
    { key: 'lines', label: 'Lines', look: { borders: 'rows', borderColor: '#cbd5e1', headColor: 'accent', zebra: false } },
    { key: 'striped', label: 'Striped', look: { borders: 'rows', borderColor: '#e2e8f0', headBackground: '#f1f5f9', headColor: '#0f172a', footBackground: '#f1f5f9', zebra: true } },
    { key: 'boxed', label: 'Boxed', look: { borders: 'outer', borderColor: '#94a3b8', headBackground: '#f1f5f9', headColor: '#0f172a', footBackground: '#f8fafc', zebra: false } },
    { key: 'grid', label: 'Plain grid', look: { borders: 'grid', borderColor: '#94a3b8', zebra: false } },
    { key: 'none', label: 'No lines', look: { borders: 'none', borderColor: '#cbd5e1', headColor: 'accent', zebra: false } },
];

const TABLE_LOOK_KEYS = ['borders', 'borderColor', 'headBackground', 'headColor', 'footBackground', 'zebra'] as const;

/** Gives a table a preset's look (in place). */
export function applyTableStylePreset(props: TableProps, preset: TableStylePreset): void {
    for (const key of TABLE_LOOK_KEYS) {
        const value = preset.look[key];
        if (value === undefined) delete props[key];
        else (props as Record<string, unknown>)[key] = value;
    }
}

/** The preset a table's look matches, if any. */
export const tableStylePresetOf = (props: TableProps): TableStylePreset | undefined => TABLE_STYLE_PRESETS.find((preset) => TABLE_LOOK_KEYS.every((key) => props[key] === preset.look[key]));

/** A new Table block's grid: a heading row and two empty rows over three columns, drawn like the Line items table. */
function newTableProps(): TableProps {
    const head: TableRow = { id: newId('r'), cells: ['Heading 1', 'Heading 2', 'Heading 3'].map((text) => newTableCell([newTableText(text)])) };
    return {
        columns: Array.from({ length: 3 }, () => ({ id: newId('k') })),
        head: [head],
        body: [newTableRow(3), newTableRow(3)],
        foot: [],
        ...TABLE_STYLE_PRESETS[0].look,
        fontSize: 0,
        cellPadding: 1.5,
        repeatHead: true,
    };
}

/** The Summary Breakdown's rows (Jira CRM-111): see SUMMARY_TOTAL_ROWS in upgrades.ts. */
export const DEFAULT_TOTAL_ROWS: BlockOf<'totals'>['props']['rows'] = SUMMARY_TOTAL_ROWS.map((row) => ({ ...row }));

export function createBlock<T extends BlockType>(type: T, input: BlockFactoryInput): BlockOf<T>;
export function createBlock(type: BlockType, input: BlockFactoryInput): Block {
    const id = newId('b');
    const record = input.recordFields ?? QUOTATION_RECORD_FIELDS;
    switch (type) {
        case 'title':
            return { id, type, style: style({ margin: { top: 0, right: 0, bottom: 2, left: 0 } }), props: { level: 1, content: rich(['Title']) } };
        case 'text':
            return { id, type, style: style({ margin: { top: 0, right: 0, bottom: 2, left: 0 } }), props: { content: rich(['Write something here.']) } };
        case 'image':
            return { id, type, style: style(), props: { source: 'logo', widthMm: 0, heightMm: 18, align: 'left', alt: 'Logo' } };
        case 'divider':
            return { id, type, style: style({ margin: { top: 2, right: 0, bottom: 2, left: 0 } }), props: { thickness: 1, lineStyle: 'solid', color: '#cbd5e1', widthPct: 100 } };
        case 'spacer':
            return { id, type, style: style(), props: { heightMm: 6 } };
        case 'pageBreak':
            return { id, type, style: style(), props: {} };
        case 'field':
            // A quotation's number keeps its long label ("Quotation No."), as before CRM-433.
            return { id, type, style: style(), hideIfEmpty: true, props: { path: record.number.path, label: input.recordFields ? record.number.label : 'Quotation No.', showLabel: true, layout: 'inline', labelBold: false } };
        case 'detailsList':
            return {
                id,
                type,
                style: style(),
                props: {
                    rows: [record.number, record.date, record.until].map(({ path, label }) => ({ id: newId('r'), path, label, hideIfEmpty: true })),
                    labelWidthPct: 40,
                    valueBold: true,
                    bordered: false,
                },
            };
        case 'address':
            return { id, type, style: style(), hideIfEmpty: true, props: { which: 'billing', title: 'Bill To', parts: { street: true, city: true, state: true, postalCode: true, country: false } } };
        case 'lineItems':
            return {
                id,
                type,
                style: style({ margin: { top: 3, right: 0, bottom: 0, left: 0 } }),
                props: {
                    // The Description prints under the item name, not in a column of its own.
                    columns: withDescriptionUnderName(lineItemColumnsFrom(input.lineItemColumns)),
                    headerBackground: 'accent',
                    headerColor: '#ffffff',
                    borderColor: '#cbd5e1',
                    borders: 'grid',
                    zebra: false,
                    fontSize: 0,
                    emptyText: 'No line items',
                },
            };
        case 'totals':
            return { id, type, style: style({ avoidPageBreak: true }), props: { rows: DEFAULT_TOTAL_ROWS.map((r) => ({ ...r })), highlightGrandTotal: true, bordered: true, labelWidthPct: 55 } };
        case 'amountInWords':
            return { id, type, style: style(), hideIfEmpty: true, props: { label: 'Amount in words', showLabel: true } };
        case 'terms':
            return {
                id,
                type,
                style: style({ margin: { top: 4, right: 0, bottom: 0, left: 0 } }),
                props: {
                    sections: [
                        { key: 'remarks', title: 'Remarks', visible: true },
                        { key: 'paymentTerms', title: 'Payment Terms', visible: true },
                        { key: 'termsAndConditions', title: 'Terms & Conditions', visible: true },
                    ],
                    titleColor: 'accent',
                    showTitles: true,
                },
            };
        case 'customFields':
            return { id, type, style: style({ margin: { top: 3, right: 0, bottom: 0, left: 0 } }), hideIfEmpty: true, props: { title: '', labelWidthPct: 35 } };
        case 'bankDetails':
            return {
                id,
                type,
                style: style({ avoidPageBreak: true }),
                hideIfEmpty: true,
                props: { title: 'Bank Details', accounts: 'default', rows: DEFAULT_BANK_DETAIL_ROWS.map((r) => ({ ...r })), labelWidthPct: 35, valueBold: false, bordered: false },
            };
        case 'pageNumber':
            return { id, type, style: style({ textAlign: 'right', color: '#475569', fontSize: 8 }), props: { format: 'Page {page} of {total}' } };
        case 'signature':
            return { id, type, style: style(), props: { heightMm: 18, caption: 'Authorised Signatory', lineAbove: true, align: 'right' } };
        case 'code':
            return { id, type, style: style(), hideIfEmpty: true, props: { kind: 'qr', value: `{${record.number.path}}`, sizeMm: 24, heightMm: 12, color: '#000000', showText: false, align: 'left' } };
        case 'table':
            return { id, type, style: style({ margin: { top: 2, right: 0, bottom: 2, left: 0 } }), props: newTableProps() };
        case 'columns':
            return { id, type, style: style(), props: { columns: [createColumn(50), createColumn(50)] } };
    }
}

// ─── Sections ───────────────────────────────────────────────────────────────────

export interface SectionPreset {
    key: string;
    label: string;
    description: string;
    widths: number[];
}

export const SECTION_PRESETS: SectionPreset[] = [
    { key: '1', label: '1 Column', description: 'Full width single column layout', widths: [100] },
    { key: '2', label: '2 Columns', description: '50/50 split layout', widths: [50, 50] },
    { key: '3', label: '3 Columns', description: 'Equal three column layout', widths: [33.34, 33.33, 33.33] },
    { key: '4', label: '4 Columns', description: 'Four equal columns', widths: [25, 25, 25, 25] },
    { key: '60-40', label: '2 Columns (60/40)', description: '60% left, 40% right split', widths: [60, 40] },
    { key: '40-60', label: '2 Columns (40/60)', description: '40% left, 60% right split', widths: [40, 60] },
    { key: '25-50-25', label: '3 Columns (25/50/25)', description: 'Sidebar, content, sidebar', widths: [25, 50, 25] },
];

export function createColumn(widthPct: number, blocks: Block[] = [], columnStyle: Style = {}): Column {
    return { id: newId('c'), widthPct, style: columnStyle, blocks };
}

/** A section with one column per width; `blocks[i]` fills column i. */
export function createSection(widths: number[], blocks: Block[][] = [], sectionStyle: Style = {}, columnStyles: Style[] = []): Section {
    return { id: newId('s'), style: sectionStyle, columns: widths.map((w, i) => createColumn(w, blocks[i] ?? [], columnStyles[i] ?? {})) };
}

export function blankDocument(input: BlockFactoryInput): PdfDocument {
    return {
        version: DOCUMENT_VERSION,
        page: { size: 'A4', orientation: 'portrait', margins: { ...DEFAULT_MARGINS }, headerOn: 'everyPage' },
        theme: { ...DEFAULT_THEME },
        header: [],
        // A module without line items (contracts) starts with the title only.
        body: [createSection([100], [[createBlock('title', input)]]), ...(input.lineItemColumns.length > 0 ? [createSection([100], [[createBlock('lineItems', input)]])] : [])],
        footer: [createSection([100], [[createBlock('pageNumber', input)]])],
    };
}

/** Deep copy with fresh ids (duplicate, insert from the saved library). */
export function cloneBlock(block: Block): Block {
    const copy = JSON.parse(JSON.stringify(block)) as Block;
    copy.id = newId('b');
    if (copy.type === 'detailsList') copy.props.rows = copy.props.rows.map((r) => ({ ...r, id: newId('r') }));
    if (copy.type === 'table') {
        copy.props.columns = copy.props.columns.map((c) => ({ ...c, id: newId('k') }));
        for (const zone of ['head', 'body', 'foot'] as const) {
            copy.props[zone] = copy.props[zone].map((row) => ({ ...row, id: newId('r'), cells: row.cells.map((cell) => ({ ...cell, id: newId('t'), parts: cell.parts.map((part) => ({ ...part, id: newId('p') })) })) }));
        }
    }
    if (copy.type === 'columns') copy.props.columns = copy.props.columns.map(cloneColumn);
    return copy;
}

/** Deep copy of a column with fresh ids, for itself and every block in it. */
function cloneColumn(column: Column): Column {
    return { id: newId('c'), widthPct: column.widthPct, style: JSON.parse(JSON.stringify(column.style)) as Style, blocks: column.blocks.map(cloneBlock) };
}

export function cloneSection(section: Section): Section {
    // Everything but the ids comes along: name, style, show / hide rule, footer pages, lock and library link.
    return { ...(JSON.parse(JSON.stringify(section)) as Section), id: newId('s'), columns: section.columns.map(cloneColumn) };
}

/** Rescales widths to add up to exactly 100 (two decimals), keeping proportions. */
export function normalizeWidths(widths: number[]): number[] {
    const total = widths.reduce((s, w) => s + w, 0) || 1;
    const scaled = widths.map((w) => Math.round((w / total) * 10000) / 100);
    const drift = Math.round((100 - scaled.reduce((s, w) => s + w, 0)) * 100) / 100;
    scaled[0] = Math.round((scaled[0] + drift) * 100) / 100;
    return scaled;
}

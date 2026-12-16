import { z } from 'zod';
import { PDF_FONT_KEYS } from './fonts.js';
import { PALETTE_ID_PATTERN, PALETTE_LIMIT } from './palette.js';
import { TEXT_STYLE_KEYS } from './textStyles.js';
import { CURRENCY_DISPLAYS, DATE_PATTERNS, TEXT_CASES } from './fieldFormat.js';
import { CODE_KINDS, codeFieldPaths } from './codes.js';
import { DOCUMENT_VERSION, upgradeBlock, upgradeDocument } from './upgrades.js';

/**
 * PDF template document: the JSON a template is stored as and the builder edits.
 *
 *   PdfDocument → header / body / footer bands → sections → columns → blocks
 *
 * Styles are a closed set of numbers, enums and colours (never CSS or HTML strings), so a stored document can't
 * inject markup; render.ts turns them into inline styles. This folder is dependency-free apart from zod and is
 * copied verbatim into frontend-crm/src/lib/pdf-document by `npm run sync:pdf-document` (contractSync test checks).
 */


export const PAGE_SIZES = ['A4', 'Letter', 'Legal'] as const;
export const ORIENTATIONS = ['portrait', 'landscape'] as const;
export const BANDS = ['header', 'body', 'footer'] as const;
export type Band = (typeof BANDS)[number];
/** Which pages print the header: every page (Chromium's repeating header) or only the first, in the body flow. */
export const HEADER_PAGES = ['everyPage', 'firstPage'] as const;
export type HeaderPages = (typeof HEADER_PAGES)[number];

/** Page sizes in millimetres (portrait). */
export const PAGE_DIMENSIONS_MM: Record<(typeof PAGE_SIZES)[number], { width: number; height: number }> = {
    A4: { width: 210, height: 297 },
    Letter: { width: 215.9, height: 279.4 },
    Legal: { width: 215.9, height: 355.6 },
};

// ─── Primitives ─────────────────────────────────────────────────────────────────

const id = z.string().regex(/^[\w-]{1,40}$/, { message: 'Invalid id.' });
/** `#rgb` / `#rrggbb`, `accent` (the theme accent colour) or `transparent`. */
/** A hex colour, the theme's accent, none, or one of the template's palette colours (palette.ts). */
export const colorSchema = z.string().regex(new RegExp(`^(#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})|accent|transparent|palette:${PALETTE_ID_PATTERN})$`), { message: 'Invalid colour.' });
const mm = (max: number) => z.number().min(0).max(max);
const shortText = (max: number) => z.string().max(max);
const fieldPath = z.string().regex(/^[A-Za-z][\w]*(\.[\w]+){1,3}$/, { message: 'Invalid field path.' });

/** How a printed field is shown (fieldFormat.ts). */
export const fieldFormatSchema = z.object({
    date: z.enum(DATE_PATTERNS).optional(),
    decimals: z.number().int().min(0).max(4).optional(),
    currency: z.enum(CURRENCY_DISPLAYS).optional(),
    case: z.enum(TEXT_CASES).optional(),
    prefix: z.string().max(40).optional(),
    suffix: z.string().max(40).optional(),
    fallback: z.string().max(120).optional(),
});
/** One test of a show / hide rule: the shared condition engine's rule (conditions/core), on a registry field path. */
const showConditionSchema = z.object({
    field: fieldPath,
    op: z.string().regex(/^[a-z0-9_]{1,40}$/),
    values: z.array(z.string().max(200)).max(50).optional(),
    value: z.string().max(200).optional(),
    value2: z.string().max(200).optional(),
});
export type ShowCondition = z.infer<typeof showConditionSchema>;
export interface ShowConditionGroup {
    match: 'all' | 'any';
    conditions: (ShowCondition | ShowConditionGroup)[];
}
const showConditionGroupSchema: z.ZodType<ShowConditionGroup> = z.lazy(() => z.object({ match: z.enum(['all', 'any']), conditions: z.array(z.union([showConditionSchema, showConditionGroupSchema])).max(50) }));

/**
 * When a section, block, table row or table column prints (CRM-420): only when the record matches (`show`), or
 * unless it does (`hide`). The server checks the conditions against the field registry on save and evaluates them
 * when it prints (pdf/showRules.ts); a rule without conditions does nothing.
 */
export const showRuleSchema = z.object({ action: z.enum(['show', 'hide']), when: showConditionGroupSchema });
export type ShowRule = z.infer<typeof showRuleSchema>;
const assetKey = z.string().regex(/^[\w.-]{1,80}$/, { message: 'Invalid image key.' });

const boxSchema = z.object({ top: mm(100), right: mm(100), bottom: mm(100), left: mm(100) });
export type Box = z.infer<typeof boxSchema>;

const borderSchema = z.object({
    /** Pixels. */
    width: z.number().min(0).max(10),
    style: z.enum(['solid', 'dashed', 'dotted']),
    color: colorSchema,
    /** Pixels. */
    radius: z.number().min(0).max(40),
    sides: z.object({ top: z.boolean(), right: z.boolean(), bottom: z.boolean(), left: z.boolean() }),
});

/** Every style property a section, column or block can carry (all optional). */
export const styleSchema = z.object({
    /** Millimetres. */
    padding: boxSchema.optional(),
    /** Millimetres (outer spacing). */
    margin: boxSchema.optional(),
    background: colorSchema.optional(),
    border: borderSchema.optional(),
    textAlign: z.enum(['left', 'center', 'right', 'justify']).optional(),
    verticalAlign: z.enum(['top', 'middle', 'bottom']).optional(),
    /** Points. */
    fontSize: z.number().min(5).max(48).optional(),
    fontWeight: z.enum(['normal', 'bold']).optional(),
    fontStyle: z.enum(['normal', 'italic']).optional(),
    color: colorSchema.optional(),
    lineHeight: z.number().min(0.8).max(3).optional(),
    letterSpacing: z.number().min(0).max(10).optional(),
    textTransform: z.enum(['none', 'uppercase']).optional(),
    /** A named text style (textStyles.ts); the properties above, when set, override it. */
    textStyle: z.enum(TEXT_STYLE_KEYS).optional(),
    /** Percent of the parent width (blocks only). */
    width: z.number().min(5).max(100).optional(),
    /** Horizontal position of a narrowed block inside its column (blocks only; applies when width < 100). */
    blockAlign: z.enum(['left', 'center', 'right']).optional(),
    /** Millimetres. */
    minHeight: mm(300).optional(),
    /** Keep the element on one page when possible. */
    avoidPageBreak: z.boolean().optional(),
    /** Start it on a new page (body sections and blocks; CRM-422). */
    breakBefore: z.boolean().optional(),
    /** Start what comes after it on a new page. */
    breakAfter: z.boolean().optional(),
    /** Keep it on the same page as what comes after it (a heading with its table). */
    keepWithNext: z.boolean().optional(),
});
export type Style = z.infer<typeof styleSchema>;

// ─── Rich text (a TipTap-compatible subset) ─────────────────────────────────────

const markSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('bold') }),
    z.object({ type: z.literal('italic') }),
    z.object({ type: z.literal('underline') }),
    z.object({ type: z.literal('textStyle'), attrs: z.object({ color: colorSchema.nullable().optional() }) }),
]);

const inlineSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('text'), text: z.string().min(1).max(5000), marks: z.array(markSchema).max(6).optional() }),
    z.object({ type: z.literal('field'), attrs: z.object({ path: fieldPath }), marks: z.array(markSchema).max(6).optional() }),
    z.object({ type: z.literal('hardBreak') }),
]);

const paragraphSchema = z.object({
    type: z.literal('paragraph'),
    attrs: z.object({ textAlign: z.enum(['left', 'center', 'right', 'justify']).nullable().optional() }).optional(),
    content: z.array(inlineSchema).max(500).optional(),
});

export const richTextSchema = z.object({ type: z.literal('doc'), content: z.array(paragraphSchema).max(200) });
export type RichText = z.infer<typeof richTextSchema>;
export type RichInline = z.infer<typeof inlineSchema>;
export type RichMark = z.infer<typeof markSchema>;

// ─── Blocks ─────────────────────────────────────────────────────────────────────

/** What an admin calls a section or block (CRM-403): shown in the Layers panel and in version comparisons, never printed. */
const layerName = shortText(60).optional();

/** Locked in the builder (CRM-430): it can't be changed, moved or deleted there until unlocked. Printing ignores it. */
const locked = z.literal(true).optional();

/**
 * A copy of a synced library item (CRM-431): which item, and the item's revision it was last brought up to date with.
 * Printing ignores it. See synced.ts.
 */
const synced = z.object({ itemId: z.string().regex(/^[\w-]{1,50}$/, { message: 'Invalid library item.' }), revision: z.number().int().min(1) }).optional();

const blockBase = { id, name: layerName, style: styleSchema, hideIfEmpty: z.boolean().optional(), showWhen: showRuleSchema.optional(), locked, synced };

const detailRowSchema = z.object({ id, path: fieldPath, label: shortText(80), hideIfEmpty: z.boolean(), format: fieldFormatSchema.optional() });

/** A line-item value: a key of the line item (`hsnCode`), or `productCustom.<fieldKey>` for a custom field of its product (CRM-368). */
const lineItemKey = z.string().regex(/^\w{1,40}(\.\w{1,80})?$/);

/** Where a cell part prints: on a line of its own under what comes before it, or on the same line after a space. */
export const CELL_PART_PLACEMENTS = ['below', 'inline'] as const;
export type CellPartPlacement = (typeof CELL_PART_PLACEMENTS)[number];

/** One more line-item value printed in a column's cells, after the column's own value (Jira CRM-369). */
const cellPartSchema = z.object({
    id,
    key: lineItemKey,
    /** Printed before the value ("HSN: "); '' = none. */
    label: shortText(40),
    placement: z.enum(CELL_PART_PLACEMENTS),
    /** What goes between an `inline` part and what comes before it (CRM-370); omitted = a space. */
    separator: shortText(10).optional(),
    /** Printed (after the label) when the line item has no value for it (CRM-370); omitted = the part is left out. */
    fallback: shortText(40).optional(),
    /** Omitted = the table's text colour. */
    color: colorSchema.optional(),
    /** Percent of the table's font size. */
    sizePct: z.number().min(50).max(200),
    bold: z.boolean(),
    italic: z.boolean(),
});
export type CellPart = z.infer<typeof cellPartSchema>;

const lineItemColumnSchema = z.object({
    /** The value the column prints first (and is known by). */
    key: lineItemKey,
    label: shortText(60),
    visible: z.boolean(),
    /** Percent of the table width; omitted = share the remaining width. */
    widthPct: z.number().min(2).max(90).optional(),
    align: z.enum(['left', 'center', 'right']),
    /** Leave the column out when it is empty on every line item (CRM-347); omitted = the key's default. */
    hideIfEmpty: z.boolean().optional(),
    /** More values printed in the same cell, in order (CRM-369); omitted = only the column's own. */
    parts: z.array(cellPartSchema).max(8).optional(),
});
type LineItemColumn = z.infer<typeof lineItemColumnSchema>;

/**
 * Columns that hide when empty unless the template says otherwise (templates saved before CRM-347 included): the
 * optional texts, discounts, the product's details (CRM-368: typed products have none) and the GST split, whose CGST /
 * SGST or IGST side is empty on every quotation.
 */
const HIDE_EMPTY_BY_DEFAULT: ReadonlySet<string> = new Set([
    'description',
    'note',
    'discount',
    'discountAmount',
    'productCode',
    'hsnCode',
    'productCategory',
    'productType',
    'manufacturer',
    'gstAmount',
    'cgstRate',
    'cgst',
    'sgstRate',
    'sgst',
    'igstRate',
    'igst',
]);

/** Whether a line-item column is left out when every line item has nothing in it. */
export const columnHidesWhenEmpty = (col: Pick<LineItemColumn, 'key' | 'hideIfEmpty'>): boolean => col.hideIfEmpty ?? (HIDE_EMPTY_BY_DEFAULT.has(col.key) || col.key.includes('.'));

export const TOTAL_ROW_KEYS = ['totalAmount', 'totalDiscount', 'lumpSumDiscount', 'subtotal', 'actualBeforeTax', 'taxes', 'totalTax', 'roundOffAmount', 'grandTotal'] as const;
const totalRowSchema = z.object({ key: z.enum(TOTAL_ROW_KEYS), label: shortText(60), visible: z.boolean(), hideIfZero: z.boolean() });

export const TERMS_SECTION_KEYS = ['paymentTerms', 'termsAndConditions', 'remarks'] as const;
export type TermsSectionKey = (typeof TERMS_SECTION_KEYS)[number];
/** Where a Payment Terms / Terms & Conditions section prints the name of the set the quotation picked (Jira CRM-354).
 *  Missing means `subheading`; the Remarks section has no set name and ignores it. */
export const TERMS_NAME_DISPLAYS = ['subheading', 'inTitle', 'hidden'] as const;
export type TermsNameDisplay = (typeof TERMS_NAME_DISPLAYS)[number];
const termsSectionSchema = z.object({ key: z.enum(TERMS_SECTION_KEYS), title: shortText(80), visible: z.boolean(), nameDisplay: z.enum(TERMS_NAME_DISPLAYS).optional() });

/** The rows a Bank Details block can print, keys of `company.bankAccounts[]` (Jira CRM-350). */
export const BANK_DETAIL_KEYS = ['accountName', 'bankName', 'accountNo', 'ifscCode', 'typeOfAccount', 'bankAddress', 'upiId', 'swiftCode'] as const;
export type BankDetailKey = (typeof BANK_DETAIL_KEYS)[number];
const bankDetailRowSchema = z.object({ key: z.enum(BANK_DETAIL_KEYS), label: shortText(80), visible: z.boolean() });

// ─── Table block (Jira CRM-371) ─────────────────────────────────────────────────

/**
 * A Table block is a grid the admin draws: columns, and rows in three zones. Heading rows repeat at the top of every
 * page the table runs onto, body rows print in order, footer rows print once at the end. One body row may repeat for
 * every item of a list (line items, bank accounts, GST by rate, custom fields: the registry's `lists`), its cells then
 * printing that item's fields. Every row has one cell per column; a cell can span the cells to its right and (in heading
 * and footer rows) below it, and the cells it covers don't print. A cell prints its parts in order, as a line-item cell
 * does (CRM-369): fixed text, a field of the record, a field of the current list item, or a sum / count / lowest /
 * highest / average of an item field over the repeated rows.
 */

export const TABLE_ZONES = ['head', 'body', 'foot'] as const;
export type TableZone = (typeof TABLE_ZONES)[number];
export const TABLE_AGGREGATES = ['sum', 'count', 'min', 'max', 'avg'] as const;
export type TableAggregate = (typeof TABLE_AGGREGATES)[number];
/** How an aggregate prints: an amount in the record's currency, or a plain number (`count` is always a whole number). */
export const TABLE_NUMBER_FORMATS = ['currency', 'number'] as const;
export type TableNumberFormat = (typeof TABLE_NUMBER_FORMATS)[number];
export const TABLE_BORDERS = ['grid', 'rows', 'outer', 'none'] as const;
/** When a row that doesn't repeat is left out of the PDF: its fields and sums all print nothing, or nothing or zero (CRM-374). */
export const TABLE_ROW_HIDE = ['empty', 'zero'] as const;
export type TableRowHide = (typeof TABLE_ROW_HIDE)[number];
/** Most columns, and rows per zone. */
export const TABLE_LIMITS = { columns: 20, head: 10, body: 50, foot: 10 } as const;

/** A list's context path (`lineItems`, `company.bankAccounts`). */
const listKey = z.string().regex(/^[A-Za-z]\w{0,39}(\.\w{1,40})?$/, { message: 'Invalid list.' });

/** Colour, size, weight and placement of a cell part, as for line-item cells. */
const tablePartLook = {
    id,
    /** The first part starts the cell; the next ones go on a line of their own (`below`) or after a separator (`inline`). */
    placement: z.enum(CELL_PART_PLACEMENTS),
    separator: shortText(10).optional(),
    color: colorSchema.optional(),
    sizePct: z.number().min(50).max(200),
    bold: z.boolean(),
    italic: z.boolean(),
};
const tableValueLook = {
    ...tablePartLook,
    label: shortText(40),
    /** Colour and weight of the label (CRM-374); omitted = the value's. */
    labelColor: colorSchema.optional(),
    labelBold: z.boolean().optional(),
    fallback: shortText(40).optional(),
};
const tablePartSchema = z.discriminatedUnion('kind', [
    /** Fixed text; its line breaks print. */
    z.object({ ...tablePartLook, kind: z.literal('text'), text: shortText(1000) }),
    /** A field of the record (a registry path such as `quotation.code`). */
    z.object({ ...tableValueLook, kind: z.literal('field'), path: fieldPath, format: fieldFormatSchema.optional() }),
    /** A field of the current item of the repeating row (`taxableAmount`, `productCustom.warranty`). */
    z.object({ ...tableValueLook, kind: z.literal('item'), key: lineItemKey }),
    /** An item field summed (etc.) over the repeating row's items; `count` needs no field. */
    z.object({ ...tableValueLook, kind: z.literal('aggregate'), fn: z.enum(TABLE_AGGREGATES), key: lineItemKey.optional(), format: z.enum(TABLE_NUMBER_FORMATS) }),
]);
export type TablePart = z.infer<typeof tablePartSchema>;

/** Look of a cell, a row or a column (all optional: a cell's own wins over its row's, which wins over its column's). */
const tableCellStyleSchema = z.object({
    align: z.enum(['left', 'center', 'right']).optional(),
    valign: z.enum(['top', 'middle', 'bottom']).optional(),
    background: colorSchema.optional(),
    color: colorSchema.optional(),
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
    /** Percent of the table's font size. */
    sizePct: z.number().min(50).max(200).optional(),
});
export type TableCellStyle = z.infer<typeof tableCellStyleSchema>;

const tableCellSchema = z.object({
    id,
    parts: z.array(tablePartSchema).max(8),
    /** Cells it takes to the right (itself included); omitted = 1. */
    colSpan: z.number().int().min(1).max(TABLE_LIMITS.columns).optional(),
    /** Rows it takes downwards (itself included), in heading and footer rows only; omitted = 1. */
    rowSpan: z.number().int().min(1).max(TABLE_LIMITS.head).optional(),
    style: tableCellStyleSchema.optional(),
});
export type TableCell = z.infer<typeof tableCellSchema>;

const tableRepeatSchema = z.object({
    list: listKey,
    /** Only items with a value in this field (not blank, "-" or zero); omitted = every item. */
    onlyWith: lineItemKey.optional(),
    /** Item field to sort by; omitted = the list's own order. */
    sortBy: lineItemKey.optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
    /** Most items printed; omitted = all. */
    limit: z.number().int().min(1).max(500).optional(),
    /** Printed across the table when the list is empty; omitted = no row. */
    emptyText: shortText(120).optional(),
});

/** How a body row repeats over a list. */
export type TableRowRepeat = z.infer<typeof tableRepeatSchema>;

const tableRowSchema = z.object({
    id,
    cells: z.array(tableCellSchema).max(TABLE_LIMITS.columns),
    style: tableCellStyleSchema.optional(),
    /** Body rows only: print this row once per item of a list. */
    repeat: tableRepeatSchema.optional(),
    /** Leave the row out when its record fields and sums print nothing (`empty`) or nothing or zero (`zero`); omitted = always print. */
    hideWhen: z.enum(TABLE_ROW_HIDE).optional(),
    showWhen: showRuleSchema.optional(),
});
export type TableRow = z.infer<typeof tableRowSchema>;

const tableColumnSchema = z.object({
    id,
    /** Percent of the table width; omitted = share the remaining width. */
    widthPct: z.number().min(2).max(95).optional(),
    style: tableCellStyleSchema.optional(),
    showWhen: showRuleSchema.optional(),
});

/** The grid of a Table block (its columns and rows); the rest of its props are looks. */
export type TableGridProps = {
    columns: z.infer<typeof tableColumnSchema>[];
    head: TableRow[];
    body: TableRow[];
    foot: TableRow[];
};

/**
 * The cells of a zone that print, by row: `null` where a cell is covered by a span from above or the left. A span that
 * would run past the table's edge, the zone's end or into another span is reported through `issue`.
 */
function tableCellGrid(rows: readonly TableRow[], columnCount: number, issue?: (message: string, at: (string | number)[]) => void): (TableCell | null)[][] {
    const covered = rows.map(() => new Array<boolean>(columnCount).fill(false));
    return rows.map((row, ri) =>
        row.cells.slice(0, columnCount).map((cell, ci) => {
            if (covered[ri][ci]) {
                if ((cell.colSpan ?? 1) > 1 || (cell.rowSpan ?? 1) > 1) issue?.('Merged cells overlap.', [ri, 'cells', ci]);
                return null;
            }
            const colSpan = Math.min(cell.colSpan ?? 1, columnCount - ci);
            const rowSpan = Math.min(cell.rowSpan ?? 1, rows.length - ri);
            if ((cell.colSpan ?? 1) > columnCount - ci) issue?.('A cell is merged past the last column.', [ri, 'cells', ci, 'colSpan']);
            if ((cell.rowSpan ?? 1) > rows.length - ri) issue?.('A cell is merged past the last row of its part of the table.', [ri, 'cells', ci, 'rowSpan']);
            for (let r = ri; r < ri + rowSpan; r++) {
                for (let c = ci; c < ci + colSpan; c++) {
                    if (r === ri && c === ci) continue;
                    if (covered[r][c]) issue?.('Merged cells overlap.', [ri, 'cells', ci]);
                    covered[r][c] = true;
                }
            }
            return cell;
        }),
    );
}

/** The cell grid of a part of a table: body rows can't merge down (a repeating row would break), so their rowSpan is left out. */
export function tableZoneGrid(zone: TableZone, rows: readonly TableRow[], columnCount: number, issue?: (message: string, at: (string | number)[]) => void): (TableCell | null)[][] {
    const spanned = zone === 'body' ? rows.map((row) => ({ ...row, cells: row.cells.map((cell) => ({ ...cell, rowSpan: undefined })) })) : rows;
    return tableCellGrid(spanned, columnCount, issue);
}

/** Structure rules of a table that its schema alone can't say (reported as schema issues). */
function checkTable(props: TableGridProps, report: (message: string, path: (string | number)[]) => void): void {
    const columnCount = props.columns.length;
    const repeating = props.body.filter((row) => row.repeat);
    if (repeating.length > 1) report('Only one row of a table can repeat over a list.', ['body']);
    for (const zone of TABLE_ZONES) {
        const rows = props[zone];
        rows.forEach((row, ri) => {
            if (row.cells.length !== columnCount) report(`Every row needs one cell per column (${columnCount}).`, [zone, ri, 'cells']);
            if (row.repeat && zone !== 'body') report('Only a body row can repeat over a list.', [zone, ri, 'repeat']);
            if (row.repeat && row.hideWhen) report('A repeating row picks its entries with "Only entries with", not "Hide this row".', [zone, ri, 'hideWhen']);
            row.cells.forEach((cell, ci) => {
                if ((cell.rowSpan ?? 1) > 1 && zone === 'body') report('Cells can be merged down in heading and footer rows only.', [zone, ri, 'cells', ci, 'rowSpan']);
                cell.parts.forEach((part, pi) => {
                    const at = [zone, ri, 'cells', ci, 'parts', pi];
                    if (part.kind === 'item' && !row.repeat) report('An item field can only be in the row that repeats over a list.', at);
                    if (part.kind === 'aggregate' && row.repeat) report('A sum (or count, lowest, highest, average) goes outside the repeating row.', at);
                    if (part.kind === 'aggregate' && repeating.length === 0) report('A sum needs a row that repeats over a list.', at);
                    if (part.kind === 'aggregate' && part.fn !== 'count' && !part.key) report('Choose the field to add up.', at);
                });
            });
        });
        tableZoneGrid(zone, rows, columnCount, (message, at) => report(message, [zone, ...at]));
    }
}

/** What is wrong with a table's grid (the first issue first); empty when it is sound. */
export function tableIssues(props: TableGridProps): string[] {
    const issues: string[] = [];
    checkTable(props, (message) => issues.push(message));
    return issues;
}

const titleBlock = z.object({
    ...blockBase,
    type: z.literal('title'),
    /** `bookmark`: listed in the PDF's bookmarks (outline) at its level (CRM-434). */
    props: z.object({ content: richTextSchema, level: z.union([z.literal(1), z.literal(2), z.literal(3)]), bookmark: z.boolean().optional() }),
});
const textBlock = z.object({ ...blockBase, type: z.literal('text'), props: z.object({ content: richTextSchema }) });
const imageBlock = z.object({
    ...blockBase,
    type: z.literal('image'),
    props: z.object({
        /** `logo` / `seal` = the logo / seal of the template or, when it prints, of the issuing company (branding.ts). */
        source: z.enum(['logo', 'seal', 'asset']),
        assetKey: assetKey.optional(),
        /** Millimetres; 0 = natural size (capped by the column). */
        widthMm: mm(300),
        heightMm: mm(300),
        align: z.enum(['left', 'center', 'right']),
        alt: shortText(120),
    }),
});
const dividerBlock = z.object({
    ...blockBase,
    type: z.literal('divider'),
    props: z.object({ thickness: z.number().min(0.5).max(10), lineStyle: z.enum(['solid', 'dashed', 'dotted']), color: colorSchema, widthPct: z.number().min(5).max(100) }),
});
const spacerBlock = z.object({ ...blockBase, type: z.literal('spacer'), props: z.object({ heightMm: z.number().min(1).max(200) }) });
const pageBreakBlock = z.object({ ...blockBase, type: z.literal('pageBreak'), props: z.object({}) });
const fieldBlock = z.object({
    ...blockBase,
    type: z.literal('field'),
    props: z.object({ path: fieldPath, label: shortText(80), showLabel: z.boolean(), layout: z.enum(['inline', 'stacked']), labelColor: colorSchema.optional(), labelBold: z.boolean(), format: fieldFormatSchema.optional() }),
});
const detailsListBlock = z.object({
    ...blockBase,
    type: z.literal('detailsList'),
    props: z.object({
        rows: z.array(detailRowSchema).max(40),
        labelWidthPct: z.number().min(10).max(80),
        labelColor: colorSchema.optional(),
        valueBold: z.boolean(),
        bordered: z.boolean(),
    }),
});
const addressBlock = z.object({
    ...blockBase,
    type: z.literal('address'),
    props: z.object({
        which: z.enum(['billing', 'shipping']),
        title: shortText(80),
        parts: z.object({ street: z.boolean(), city: z.boolean(), state: z.boolean(), postalCode: z.boolean(), country: z.boolean() }),
    }),
});
const lineItemsBlock = z.object({
    ...blockBase,
    type: z.literal('lineItems'),
    props: z.object({
        columns: z.array(lineItemColumnSchema).max(60),
        headerBackground: colorSchema,
        headerColor: colorSchema,
        borderColor: colorSchema,
        borders: z.enum(['grid', 'rows', 'none']),
        zebra: z.boolean(),
        /** Points; 0 = inherit. */
        fontSize: z.number().min(0).max(20),
        emptyText: shortText(80),
    }),
});
const totalsBlock = z.object({
    ...blockBase,
    type: z.literal('totals'),
    props: z.object({
        rows: z.array(totalRowSchema).max(12),
        highlightGrandTotal: z.boolean(),
        /** Grand-total highlight colours; omitted = accent background / white text. */
        grandTotalBackground: colorSchema.optional(),
        grandTotalColor: colorSchema.optional(),
        bordered: z.boolean(),
        labelWidthPct: z.number().min(20).max(80),
    }),
});
const amountInWordsBlock = z.object({ ...blockBase, type: z.literal('amountInWords'), props: z.object({ label: shortText(80), showLabel: z.boolean() }) });
/** Heading colours of a titled block (Bank details, Custom fields); omitted = accent text, no background. */
const sectionTitleColors = { titleColor: colorSchema.optional(), titleBackground: colorSchema.optional() };
const termsBlock = z.object({
    ...blockBase,
    type: z.literal('terms'),
    props: z.object({ sections: z.array(termsSectionSchema).max(5), titleColor: colorSchema, titleBackground: colorSchema.optional(), showTitles: z.boolean() }),
});
const customFieldsBlock = z.object({
    ...blockBase,
    type: z.literal('customFields'),
    props: z.object({ title: shortText(80), ...sectionTitleColors, labelWidthPct: z.number().min(10).max(80) }),
});
/**
 * The issuing company's bank details (Admin › Company Details): its default account, or every active account one
 * under another. Rows with no value for an account are left out.
 */
const bankDetailsBlock = z.object({
    ...blockBase,
    type: z.literal('bankDetails'),
    props: z.object({
        /** '' = no heading. */
        title: shortText(80),
        ...sectionTitleColors,
        accounts: z.enum(['default', 'all']),
        rows: z.array(bankDetailRowSchema).max(BANK_DETAIL_KEYS.length),
        labelWidthPct: z.number().min(10).max(80),
        labelColor: colorSchema.optional(),
        valueBold: z.boolean(),
        bordered: z.boolean(),
    }),
});
const pageNumberBlock = z.object({
    ...blockBase,
    type: z.literal('pageNumber'),
    /** `{page}` and `{total}` are replaced by the page number / page count. */
    props: z.object({ format: shortText(60) }),
});
const signatureBlock = z.object({
    ...blockBase,
    type: z.literal('signature'),
    props: z.object({
        /** `salesPerson`: the record's sales person's signature from My Profile (CRM-428); omitted = `assetKey`. */
        source: z.enum(['upload', 'salesPerson']).optional(),
        assetKey: assetKey.optional(),
        heightMm: z.number().min(5).max(80),
        caption: shortText(120),
        lineAbove: z.boolean(),
        align: z.enum(['left', 'center', 'right']),
    }),
});
/** A QR code or Code 128 barcode of a text and the record's fields in it (`{quotation.code}`), drawn as SVG (CRM-425). */
const codeBlock = z.object({
    ...blockBase,
    type: z.literal('code'),
    props: z.object({
        kind: z.enum(CODE_KINDS),
        /** What the code holds: text with `{path}` fields (numbers plain, dates YYYY-MM-DD). */
        value: shortText(500),
        /** A QR code's side, or a barcode's width (quiet zone included). */
        sizeMm: z.number().min(8).max(150),
        /** A barcode's height. */
        heightMm: z.number().min(5).max(60),
        color: colorSchema,
        /** Print the encoded text under the code. */
        showText: z.boolean(),
        align: z.enum(['left', 'center', 'right']),
    }),
});

const tableBlock = z.object({
    ...blockBase,
    type: z.literal('table'),
    props: z
        .object({
            columns: z.array(tableColumnSchema).min(1).max(TABLE_LIMITS.columns),
            head: z.array(tableRowSchema).max(TABLE_LIMITS.head),
            body: z.array(tableRowSchema).max(TABLE_LIMITS.body),
            foot: z.array(tableRowSchema).max(TABLE_LIMITS.foot),
            borders: z.enum(TABLE_BORDERS),
            borderColor: colorSchema,
            /** Heading rows' background and text; omitted = none / the table's text colour. Heading rows print bold. */
            headBackground: colorSchema.optional(),
            headColor: colorSchema.optional(),
            footBackground: colorSchema.optional(),
            /** Tint every other repeated row. */
            zebra: z.boolean(),
            /** Points; 0 = inherit. */
            fontSize: z.number().min(0).max(20),
            /** Millimetres around each cell's content. */
            cellPadding: z.number().min(0).max(5),
            /** Print the heading rows again at the top of every page the table runs onto. */
            repeatHead: z.boolean(),
        })
        .superRefine((props, ctx) => checkTable(props, (message, path) => ctx.addIssue({ code: 'custom', message, path }))),
});

// ─── Columns block (Jira CRM-404) ───────────────────────────────────────────────

/**
 * A Columns block is a row of columns inside a column: each of its columns holds blocks of its own, other Columns
 * blocks included. A section's columns are level 1, those of a Columns block in them level 2, and so on down to
 * `COLUMNS_LIMITS.depth`. With one column it is a box around a group of blocks (its own background, border, padding).
 */
export const COLUMNS_LIMITS = { columns: 4, depth: 3 } as const;

const columnsBlock = z.object({
    ...blockBase,
    type: z.literal('columns'),
    props: z.object({
        get columns() {
            return z.array(columnSchema).min(1).max(COLUMNS_LIMITS.columns);
        },
    }),
});

/** A block, brought up to date first by the block steps of upgrades.ts. */
export const blockSchema = z.preprocess(upgradeBlock, z.discriminatedUnion('type', [
    titleBlock,
    textBlock,
    imageBlock,
    dividerBlock,
    spacerBlock,
    pageBreakBlock,
    fieldBlock,
    detailsListBlock,
    addressBlock,
    lineItemsBlock,
    totalsBlock,
    amountInWordsBlock,
    termsBlock,
    customFieldsBlock,
    bankDetailsBlock,
    pageNumberBlock,
    signatureBlock,
    codeBlock,
    tableBlock,
    columnsBlock,
]));
export type Block = z.infer<typeof blockSchema>;
export type BlockType = Block['type'];
export type BlockOf<T extends BlockType> = Extract<Block, { type: T }>;

export const BLOCK_TYPES = [
    'title',
    'text',
    'image',
    'divider',
    'spacer',
    'pageBreak',
    'field',
    'detailsList',
    'address',
    'lineItems',
    'totals',
    'amountInWords',
    'terms',
    'customFields',
    'bankDetails',
    'pageNumber',
    'signature',
    'code',
    'table',
    'columns',
] as const satisfies readonly BlockType[];

/** Blocks that only make sense in one band (`pageNumber` needs Chromium's header / footer; page breaks need the body). */
export const BLOCK_BANDS: Partial<Record<BlockType, readonly Band[]>> = {
    pageNumber: ['header', 'footer'],
    pageBreak: ['body'],
    lineItems: ['body'],
    totals: ['body'],
    terms: ['body'],
    customFields: ['body'],
};

// ─── Layout ─────────────────────────────────────────────────────────────────────

export const columnSchema = z.object({ id, widthPct: z.number().min(5).max(100), style: styleSchema, blocks: z.array(blockSchema).max(60) });
export type Column = z.infer<typeof columnSchema>;

/**
 * Calls `visit` for every block under these columns, those inside Columns blocks included (a Columns block comes
 * before the blocks inside it), with its path from `at`.
 */
export function walkBlocks(columns: readonly Column[], at: (string | number)[], visit: (block: Block, path: (string | number)[]) => void): void {
    columns.forEach((column, ci) =>
        column.blocks.forEach((block, bi) => {
            const path = [...at, 'columns', ci, 'blocks', bi];
            visit(block, path);
            if (block.type === 'columns') walkBlocks(block.props.columns, [...path, 'props'], visit);
        }),
    );
}

/** Every block under these columns, in document order, those inside Columns blocks included. */
export function blocksIn(columns: readonly Column[]): Block[] {
    const blocks: Block[] = [];
    walkBlocks(columns, [], (block) => blocks.push(block));
    return blocks;
}

/**
 * The levels of columns a block brings with it: 0 for every block but Columns, 1 for a Columns block of plain blocks,
 * 2 when one of its blocks is a Columns block, and so on.
 */
export function columnsDepth(block: Block): number {
    return block.type === 'columns' ? 1 + Math.max(0, ...block.props.columns.flatMap((column) => column.blocks.map(columnsDepth))) : 0;
}

/** Whether a block may sit in a column of level `columnLevel` (1 = a section's column) without nesting columns too deep. */
export const fitsColumnLevel = (block: Block, columnLevel: number): boolean => columnLevel + columnsDepth(block) <= COLUMNS_LIMITS.depth;

const TOO_DEEP = `Columns can sit inside columns ${COLUMNS_LIMITS.depth} levels deep at most.`;

/**
 * The pages a footer section prints on (CRM-426); omitted = every page. A one-page PDF's page is both its first and
 * its last page.
 */
export const SECTION_PAGES = ['first', 'last', 'notFirst', 'notLast'] as const;
export type SectionPages = (typeof SECTION_PAGES)[number];

export const sectionSchema = z
    .object({ id, name: layerName, columns: z.array(columnSchema).min(1).max(4), style: styleSchema, showWhen: showRuleSchema.optional(), pages: z.enum(SECTION_PAGES).optional(), locked, synced })
    .superRefine((section, ctx) =>
        section.columns.forEach((column, ci) =>
            column.blocks.forEach((block, bi) => {
                if (!fitsColumnLevel(block, 1)) ctx.addIssue({ code: 'custom', message: TOO_DEEP, path: ['columns', ci, 'blocks', bi] });
            }),
        ),
    );
export type Section = z.infer<typeof sectionSchema>;

const marginsSchema = z.object({ top: mm(120), right: mm(80), bottom: mm(120), left: mm(80), header: mm(60), footer: mm(60) });
export type PageMargins = z.infer<typeof marginsSchema>;

/** One named text style as a template restyles it (textStyles.ts): only what is set is applied. */
export const textStyleSchema = z.object({
    font: z.enum(PDF_FONT_KEYS).optional(),
    fontSize: z.number().min(5).max(48).optional(),
    fontWeight: z.enum(['normal', 'bold']).optional(),
    fontStyle: z.enum(['normal', 'italic']).optional(),
    color: colorSchema.optional(),
    lineHeight: z.number().min(0.8).max(3).optional(),
    letterSpacing: z.number().min(0).max(10).optional(),
    textTransform: z.enum(['none', 'uppercase']).optional(),
});

const hexColor = z.string().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, { message: 'Invalid colour.' });

const paletteSchema = z
    .array(z.object({ id: z.string().regex(new RegExp(`^${PALETTE_ID_PATTERN}$`)), name: z.string().trim().min(1, { message: 'Name the colour.' }).max(40), color: hexColor }))
    .max(PALETTE_LIMIT)
    .refine((colors) => new Set(colors.map((c) => c.id)).size === colors.length, { message: 'Two palette colours share an id.' });

export const themeSchema = z.object({
    accentColor: hexColor,
    textColor: hexColor,
    /** Named brand colours a colour anywhere in the document can point at (palette.ts). */
    palette: paletteSchema.optional(),
    /** The named text styles this template restyled; a style not listed keeps its default. */
    textStyles: z.object(Object.fromEntries(TEXT_STYLE_KEYS.map((key) => [key, textStyleSchema.optional()])) as Record<(typeof TEXT_STYLE_KEYS)[number], z.ZodOptional<typeof textStyleSchema>>).optional(),
    /** Points. */
    fontSize: z.number().min(6).max(16),
    lineHeight: z.number().min(1).max(2.5),
    /** The fewest lines of a paragraph left alone at the top or bottom of a page (widows / orphans; CRM-422). Absent = 2. */
    minLines: z.number().int().min(1).max(5).optional(),
    /** Fonts from the bundled set (fonts.ts). Absent = Noto Sans; no heading font = headings follow the body. */
    fonts: z.object({ body: z.enum(PDF_FONT_KEYS).optional(), heading: z.enum(PDF_FONT_KEYS).optional() }).optional(),
    logoAssetKey: assetKey.optional(),
    /** The seal (stamp) an Image block set to Company seal prints. */
    sealAssetKey: assetKey.optional(),
    /** True = this template's logo, seal and accent colour print for every company (branding.ts). */
    ownBranding: z.boolean().optional(),
    /** An image printed edge to edge behind every page's content, or the first page's (CRM-423; pdf/letterhead.ts). */
    letterhead: z.object({ assetKey, pages: z.enum(['all', 'first']) }).optional(),
    /** A large faint text across every page (DRAFT, COPY), optionally only for the records its rule picks (CRM-423). */
    watermark: z
        .object({
            /** Empty prints nothing (Check warns). */
            text: z.string().trim().max(60),
            color: hexColor.optional(),
            /** Percent (3 to 60). */
            opacityPct: z.number().int().min(3).max(60),
            /** Points. */
            sizePt: z.number().min(24).max(200),
            /** Degrees, anticlockwise. */
            angle: z.number().min(-90).max(90),
            showWhen: showRuleSchema.optional(),
        })
        .optional(),
    /** PDF document properties, each a text with `{path}` fields; unset = the module's default (CRM-434, pdfInfo.ts). */
    pdfInfo: z
        .object({ title: z.string().trim().max(300).optional(), author: z.string().trim().max(300).optional(), subject: z.string().trim().max(300).optional() })
        .optional(),
    companyName: shortText(200),
    companyAddress: shortText(1000),
    companyPhone: shortText(100),
    companyEmail: shortText(200),
    companyGstNumber: shortText(50),
    companyWebsite: shortText(200),
});
export type Theme = z.infer<typeof themeSchema>;

/** A template's document, brought up to DOCUMENT_VERSION first (upgrades.ts). */
export const documentSchema = z.preprocess(upgradeDocument, z.object({
    version: z.literal(DOCUMENT_VERSION),
    page: z.object({
        size: z.enum(PAGE_SIZES),
        orientation: z.enum(ORIENTATIONS),
        margins: marginsSchema,
        headerOn: z.enum(HEADER_PAGES),
    }),
    theme: themeSchema,
    header: z.array(sectionSchema).max(10),
    body: z.array(sectionSchema).max(100),
    footer: z.array(sectionSchema).max(10),
}));
export type PdfDocument = z.infer<typeof documentSchema>;

/** A saved (library) item: one section or one block. */
export const savedItemContentSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('section'), section: sectionSchema }),
    z.object({ kind: z.literal('block'), block: blockSchema.refine((block) => fitsColumnLevel(block, 1), { message: TOO_DEEP }) }),
]);
export type SavedItemContent = z.infer<typeof savedItemContentSchema>;

// ─── Registry-aware checks ──────────────────────────────────────────────────────

export interface DocumentIssue {
    path: (string | number)[];
    message: string;
}

/** What `validateDocumentRefs` needs from the field registry. */
/** Blocks that print one module's own record data (a quotation's items, totals and terms); others refuse them (CRM-433). */
export const RECORD_BLOCKS = ['lineItems', 'totals', 'amountInWords', 'terms'] as const;
export type RecordBlockType = (typeof RECORD_BLOCKS)[number];
export const isRecordBlock = (type: BlockType): type is RecordBlockType => (RECORD_BLOCKS as readonly string[]).includes(type);

export interface RegistryRefs {
    /** Field path → field type. */
    fieldTypes: Map<string, string>;
    /** The RECORD_BLOCKS the module offers; omitted = all of them. */
    recordBlocks?: ReadonlySet<string>;
    lineItemColumnKeys: Set<string>;
    /** List key (context path) → its item fields' types, for Table blocks (CRM-371). */
    lists: Map<string, Map<string, string>>;
}

/** Every list has this field: the repeated row's number (1, 2, 3…) after sorting and the limit. */
export const TABLE_ROW_NO_KEY = 'rowNo';
const SUMMABLE_TYPES: ReadonlySet<string> = new Set(['number', 'currency']);

const walkInline = (content: RichText, visit: (path: string, at: (string | number)[]) => void, at: (string | number)[]) => {
    content.content.forEach((p, pi) => p.content?.forEach((n, ni) => n.type === 'field' && visit(n.attrs.path, [...at, 'content', pi, 'content', ni])));
};

/**
 * Checks a schema-valid document against the module's registry and band rules: field paths must exist (and not
 * be image fields), line-item columns must be known, band-restricted blocks must sit in an allowed band,
 * column widths of a section must add up to 100% and a first-page-only header holds no page number.
 */
export function validateDocumentRefs(doc: PdfDocument, refs: RegistryRefs): DocumentIssue[] {
    const issues = BANDS.flatMap((band) =>
        doc[band].flatMap((section, si) => {
            const issues = validateSectionRefs(section, band, refs, [band, si]);
            const total = section.columns.reduce((sum, c) => sum + c.widthPct, 0);
            if (Math.abs(total - 100) > 0.5) issues.push({ path: [band, si], message: 'Column widths must add up to 100%.' });
            if (section.pages && band !== 'footer') issues.push({ path: [band, si, 'pages'], message: 'Only footer sections can print on some pages only.' });
            return issues;
        }),
    );
    for (const key of ['title', 'author', 'subject'] as const) {
        for (const path of codeFieldPaths(doc.theme.pdfInfo?.[key] ?? '')) {
            const type = refs.fieldTypes.get(path);
            if (!type || type === 'image') issues.push({ path: ['theme', 'pdfInfo', key], message: `PDF ${key}: ${type ? `"${path}" is an image.` : `unknown field "${path}".`}` });
        }
    }
    // A first-page-only header prints in the body, where Chromium can't fill in page numbers.
    if (doc.page.headerOn === 'firstPage') {
        doc.header.forEach((section, si) =>
            walkBlocks(section.columns, ['header', si], (block, path) => {
                if (block.type === 'pageNumber') issues.push({ path, message: 'A page number can only print in a header shown on every page, or in the footer.' });
            }),
        );
    }
    return issues;
}

/** Registry checks for one section; `band` null skips the band rules (saved library items). */
export function validateSectionRefs(section: Section, band: Band | null, refs: RegistryRefs, at: (string | number)[] = []): DocumentIssue[] {
    const issues: DocumentIssue[] = [];
    walkBlocks(section.columns, at, (block, path) => issues.push(...validateBlockRefs(block, band, refs, path)));
    return issues;
}

/** Registry and band checks of one block. The blocks inside a Columns block are checked by the caller's walk (`walkBlocks`), or here with `deep`. */
export function validateBlockRefs(block: Block, band: Band | null, refs: RegistryRefs, at: (string | number)[] = [], deep = false): DocumentIssue[] {
    const issues: DocumentIssue[] = [];
    const checkPath = (path: string, where: (string | number)[]) => {
        const type = refs.fieldTypes.get(path);
        if (!type) issues.push({ path: where, message: `Unknown field "${path}".` });
        else if (type === 'image') issues.push({ path: where, message: `"${path}" is an image; use an Image block for it.` });
    };
    const allowed = BLOCK_BANDS[block.type];
    if (band && allowed && !allowed.includes(band)) issues.push({ path: at, message: `A ${block.type} block can only be placed in the ${allowed.join(' or ')}.` });
    if (refs.recordBlocks && isRecordBlock(block.type) && !refs.recordBlocks.has(block.type)) issues.push({ path: at, message: "This block shows line items, totals or terms, which this module's records don't have." });
    switch (block.type) {
        case 'title':
        case 'text':
            walkInline(block.props.content, checkPath, [...at, 'props', 'content']);
            break;
        case 'field':
            checkPath(block.props.path, [...at, 'props', 'path']);
            break;
        case 'code':
            for (const path of codeFieldPaths(block.props.value)) checkPath(path, [...at, 'props', 'value']);
            break;
        case 'detailsList':
            block.props.rows.forEach((row, ri) => checkPath(row.path, [...at, 'props', 'rows', ri, 'path']));
            break;
        case 'lineItems':
            block.props.columns.forEach((col, ki) => {
                if (!refs.lineItemColumnKeys.has(col.key)) issues.push({ path: [...at, 'props', 'columns', ki], message: `Unknown line-item column "${col.key}".` });
                col.parts?.forEach((part, pi) => {
                    if (!refs.lineItemColumnKeys.has(part.key)) issues.push({ path: [...at, 'props', 'columns', ki, 'parts', pi], message: `Unknown line-item field "${part.key}" in the ${col.label || col.key} column.` });
                });
            });
            break;
        case 'image':
            if (block.props.source === 'asset' && !block.props.assetKey) issues.push({ path: [...at, 'props', 'assetKey'], message: 'Choose an image.' });
            break;
        case 'columns': {
            const total = block.props.columns.reduce((sum, c) => sum + c.widthPct, 0);
            if (Math.abs(total - 100) > 0.5) issues.push({ path: at, message: 'Column widths must add up to 100%.' });
            if (deep) walkBlocks(block.props.columns, [...at, 'props'], (inner, path) => issues.push(...validateBlockRefs(inner, band, refs, path)));
            break;
        }
        case 'table': {
            const repeat = block.props.body.find((row) => row.repeat)?.repeat;
            const fields = repeat ? refs.lists.get(repeat.list) : undefined;
            const repeatAt = [...at, 'props', 'body', block.props.body.findIndex((row) => row.repeat), 'repeat'];
            if (repeat && !fields) issues.push({ path: repeatAt, message: `Unknown list "${repeat.list}".` });
            const itemType = (key: string) => (key === TABLE_ROW_NO_KEY ? 'number' : fields?.get(key));
            if (repeat?.sortBy && fields && !itemType(repeat.sortBy)) issues.push({ path: [...repeatAt, 'sortBy'], message: `Unknown field "${repeat.sortBy}" to sort by.` });
            if (repeat?.onlyWith && fields && !itemType(repeat.onlyWith)) issues.push({ path: [...repeatAt, 'onlyWith'], message: `Unknown field "${repeat.onlyWith}" to pick items by.` });
            for (const zone of TABLE_ZONES) {
                block.props[zone].forEach((row, ri) =>
                    row.cells.forEach((cell, ci) =>
                        cell.parts.forEach((part, pi) => {
                            const where = [...at, 'props', zone, ri, 'cells', ci, 'parts', pi];
                            if (part.kind === 'field') checkPath(part.path, [...where, 'path']);
                            else if (part.kind === 'item' && fields && !itemType(part.key)) issues.push({ path: where, message: `Unknown field "${part.key}" of the list.` });
                            else if (part.kind === 'aggregate' && part.key && fields) {
                                const type = itemType(part.key);
                                if (!type) issues.push({ path: where, message: `Unknown field "${part.key}" of the list.` });
                                else if (part.fn !== 'count' && !SUMMABLE_TYPES.has(type)) issues.push({ path: where, message: `"${part.key}" isn't a number, so it can't be added up.` });
                            }
                        }),
                    ),
                );
            }
            break;
        }
        default:
            break;
    }
    return issues;
}

import type { Band, Block, BlockOf, Box, CellPart, Column, PdfDocument, RichMark, RichText, Section, SectionPages, ShowRule, Style, TableAggregate, TableCell, TableCellStyle, TablePart, TableRow, TableZone, TermsSectionKey, Theme } from './schema.js';
import { firstPageTopMm } from './bandFit.js';
import { bodyFontCss, fontStack, headingFontCss } from './fonts.js';
import { paletteColorOf, paletteIdOf } from './palette.js';
import { HEADING_STYLE, textStyleOf, TITLE_SIZES, type TextStyle } from './textStyles.js';
import { formatFieldValue, type FieldFormat, type RawFieldValue } from './fieldFormat.js';
import { blocksIn, columnHidesWhenEmpty, tableZoneGrid, TABLE_ROW_NO_KEY } from './schema.js';
import { formattedTextHtml, formattedTextToPlain, isFormattedText } from './formattedText.js';
import { code128Svg, fillCodeValue, qrSvg } from './codes.js';

/**
 * PdfDocument + record context → HTML. The server feeds the result to Chromium; the builder canvas renders each
 * block with the same functions (mode `editor`), so what admins see is what prints.
 *
 * Every value is HTML-escaped and every style comes from validated numbers / enums / colours, so the output
 * needs no sanitizing. Styles are inline (Chromium's header / footer templates get no page CSS).
 */

/** The record context (PdfContext on the server): values are looked up by dotted path. */
export type RenderContext = Record<string, unknown>;

export interface RenderOptions {
    /** `pdf`: empty / hidden things are dropped. `editor`: they render as faded placeholders. */
    mode: 'pdf' | 'editor';
    /** `src` for an uploaded image (data: URI on the server, API URL in the browser); null when unknown. */
    assetSrc: (key: string) => string | null;
    /** Label of a field path, for editor placeholders. */
    fieldLabel?: (path: string) => string;
    /** Whether a show / hide rule lets its part print for this record (CRM-420); without it every part prints. */
    shows?: (rule: ShowRule) => boolean;
}

/** A part its show / hide rule leaves out of the PDF. The builder draws every part, whatever its rule. */
const ruledOut = (rule: ShowRule | undefined, opts: RenderOptions): boolean => opts.mode === 'pdf' && rule !== undefined && rule.when.conditions.length > 0 && opts.shows !== undefined && !opts.shows(rule);

// ─── Helpers ────────────────────────────────────────────────────────────────────

export const escapeHtml = (value: string): string =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const multiline = (value: string): string => escapeHtml(value).replace(/\r?\n/g, '<br>');
const num = (value: number): string => String(Math.round(value * 100) / 100);
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export const MUTED = '#64748b';
export const BORDER = '#cbd5e1';

export function resolveColor(color: string | null | undefined, theme: Theme): string | undefined {
    if (!color) return undefined;
    if (color === 'accent') return theme.accentColor;
    // A palette colour that was removed from the template (or came in with pasted content) counts as no colour.
    if (paletteIdOf(color) !== undefined) return paletteColorOf(color, theme.palette)?.color;
    return color;
}

/** Text (never markup) at a dotted path; '' when missing. Numbers and booleans are stringified. */
export function getValue(ctx: RenderContext, path: string): string {
    let current: unknown = ctx;
    for (const part of path.split('.')) {
        if (!isRecord(current) || !Object.prototype.hasOwnProperty.call(current, part)) return '';
        current = current[part];
    }
    if (current === null || current === undefined) return '';
    // Formatted text (CRM-383) prints as plain text wherever a value is printed as text; the Terms block keeps its styling.
    if (typeof current === 'string') return formattedTextToPlain(current);
    if (typeof current === 'number' || typeof current === 'boolean') return String(current);
    return '';
}

/**
 * The text a field prints with its format options (CRM-418); without a format, the context's own text. Dates and
 * numbers are formatted again from `raw[<path>]` (the value before formatting), which the record context provides.
 */
export function getFieldText(ctx: RenderContext, path: string, format: FieldFormat | undefined): string {
    const text = getValue(ctx, path);
    if (!format) return text;
    const raw = isRecord(ctx.raw) ? (ctx.raw[path] as RawFieldValue | undefined) : undefined;
    return formatFieldValue(text, raw, format, { locale: getValue(ctx, 'meta.numberLocale') === 'en-US' ? 'en-US' : 'en-IN', currency: getValue(ctx, 'currency') || 'INR' });
}

/**
 * The text a QR code / barcode holds (CRM-425): its value with each `{path}` filled in, as data rather than as printed:
 * numbers plain (322081.5), dates YYYY-MM-DD, other fields as printed. In a link they are percent-encoded (CRM-748).
 */
export function codeText(value: string, ctx: RenderContext): string {
    return fillCodeValue(value, (path) => {
        const raw = isRecord(ctx.raw) ? (ctx.raw[path] as RawFieldValue | undefined) : undefined;
        return raw ? String(raw.value) : getValue(ctx, path);
    });
}

/** A QR code or barcode with its text under it when asked; in the builder, a note where nothing can be drawn. */
function codeHtml(block: BlockOf<'code'>, ctx: RenderContext, theme: Theme, opts: RenderOptions): BlockRender {
    const p = block.props;
    const text = codeText(p.value, ctx);
    const note = (message: string) => (opts.mode === 'editor' ? `<div style="text-align:${p.align}">${placeholder(message)}</div>` : '');
    if (!text) return { html: note(`${p.kind === 'qr' ? 'QR code' : 'Barcode'}: nothing to encode for this record`), empty: true };
    const color = resolveColor(p.color, theme) ?? '#000000';
    const svg = p.kind === 'qr' ? qrSvg(text, p.sizeMm, color) : code128Svg(text, p.sizeMm, p.heightMm, color);
    if (!svg) return { html: note(p.kind === 'qr' ? 'Too long for a QR code' : 'A barcode takes only plain letters, digits and symbols: use a QR code for this text'), empty: true };
    const caption = p.showText ? `<div style="font-size:0.85em;line-height:1.2;margin-top:0.6mm;overflow-wrap:anywhere">${escapeHtml(text)}</div>` : '';
    return { html: `<div style="text-align:${p.align}"><div style="display:inline-block;max-width:100%;text-align:center">${svg}${caption}</div></div>`, empty: false };
}

/** A value as it is stored, formatted text (CRM-383) included: for the blocks that print it styled. */
function getStoredValue(ctx: RenderContext, path: string): string {
    let current: unknown = ctx;
    for (const part of path.split('.')) {
        if (!isRecord(current) || !Object.prototype.hasOwnProperty.call(current, part)) return '';
        current = current[part];
    }
    return typeof current === 'string' ? current : getValue(ctx, path);
}

const boxCss = (prop: 'padding' | 'margin', box: Box | undefined): string =>
    box ? `${prop}:${num(box.top)}mm ${num(box.right)}mm ${num(box.bottom)}mm ${num(box.left)}mm;` : '';

/**
 * Inline CSS declarations of a named text style (CRM-416). `own` is the style of the element it is applied to: a
 * property the element sets itself is left to it.
 */
export function textStyleCss(text: TextStyle, theme: Theme, own: Style = {}): string {
    let css = text.font ? `font-family:${fontStack(text.font)};` : '';
    if (text.fontSize && !own.fontSize) css += `font-size:${num(text.fontSize)}pt;`;
    if (text.fontWeight && !own.fontWeight) css += `font-weight:${text.fontWeight === 'bold' ? 700 : 400};`;
    if (text.fontStyle && !own.fontStyle) css += `font-style:${text.fontStyle};`;
    const color = own.color ? undefined : resolveColor(text.color, theme);
    if (color) css += `color:${color};`;
    if (text.lineHeight && !own.lineHeight) css += `line-height:${num(text.lineHeight)};`;
    if (text.letterSpacing && !own.letterSpacing) css += `letter-spacing:${num(text.letterSpacing)}px;`;
    if (text.textTransform && !own.textTransform) css += `text-transform:${text.textTransform};`;
    return css;
}

/** Inline CSS declarations for a style object. */
export function styleToCss(style: Style | undefined, theme: Theme): string {
    if (!style) return '';
    let css = boxCss('padding', style.padding) + boxCss('margin', style.margin);
    const bg = resolveColor(style.background, theme);
    if (bg) css += `background:${bg};`;
    if (style.border && style.border.width > 0) {
        const b = style.border;
        const line = `${num(b.width)}px ${b.style} ${resolveColor(b.color, theme) ?? BORDER}`;
        const { top, right, bottom, left } = b.sides;
        if (top && right && bottom && left) css += `border:${line};`;
        else {
            if (top) css += `border-top:${line};`;
            if (right) css += `border-right:${line};`;
            if (bottom) css += `border-bottom:${line};`;
            if (left) css += `border-left:${line};`;
        }
    }
    if (style.border && style.border.radius > 0) css += `border-radius:${num(style.border.radius)}px;`;
    if (style.textStyle) css += textStyleCss(textStyleOf(theme, style.textStyle), theme, style);
    if (style.textAlign) css += `text-align:${style.textAlign};`;
    if (style.verticalAlign) css += `vertical-align:${style.verticalAlign};`;
    if (style.fontSize) css += `font-size:${num(style.fontSize)}pt;`;
    if (style.fontWeight) css += `font-weight:${style.fontWeight === 'bold' ? 700 : 400};`;
    if (style.fontStyle) css += `font-style:${style.fontStyle};`;
    const color = resolveColor(style.color, theme);
    if (color) css += `color:${color};`;
    if (style.lineHeight) css += `line-height:${num(style.lineHeight)};`;
    if (style.letterSpacing) css += `letter-spacing:${num(style.letterSpacing)}px;`;
    if (style.textTransform) css += `text-transform:${style.textTransform};`;
    if (style.width && style.width < 100) {
        css += `width:${num(style.width)}%;`;
        // Position the narrowed box in its column (auto margins override the left / right spacing on that side).
        if (style.blockAlign === 'center') css += 'margin-left:auto;margin-right:auto;';
        else if (style.blockAlign === 'right') css += 'margin-left:auto;';
    }
    if (style.minHeight) css += `min-height:${num(style.minHeight)}mm;`;
    if (style.avoidPageBreak) css += 'break-inside:avoid;page-break-inside:avoid;';
    if (style.breakBefore) css += 'break-before:page;page-break-before:always;';
    if (style.breakAfter) css += 'break-after:page;page-break-after:always;';
    else if (style.keepWithNext) css += 'break-after:avoid;page-break-after:avoid;';
    return css;
}

/** Base typography of a band (body / header / footer). */
export function bandBaseCss(theme: Theme): string {
    const lines = theme.minLines ? `orphans:${theme.minLines};widows:${theme.minLines};` : '';
    return `${bodyFontCss(theme.fonts)}font-size:${num(theme.fontSize)}pt;line-height:${num(theme.lineHeight)};color:${theme.textColor};${lines}`;
}

export function sectionCss(section: Section, theme: Theme): string {
    return styleToCss(section.style, theme);
}

export function columnCss(column: Column, theme: Theme): string {
    return `width:${num(column.widthPct)}%;vertical-align:${column.style.verticalAlign ?? 'top'};${styleToCss({ ...column.style, verticalAlign: undefined }, theme)}`;
}

export function blockCss(block: Block, theme: Theme): string {
    return styleToCss(block.style, theme);
}

const placeholder = (text: string): string =>
    `<span style="color:#94a3b8;font-style:italic;background:#f1f5f9;border-radius:3px;padding:0 3px">${escapeHtml(text)}</span>`;

// ─── Rich text ──────────────────────────────────────────────────────────────────

function applyMarks(html: string, marks: RichMark[] | undefined, theme: Theme): string {
    if (!marks) return html;
    let out = html;
    for (const mark of marks) {
        if (mark.type === 'bold') out = `<strong>${out}</strong>`;
        else if (mark.type === 'italic') out = `<em>${out}</em>`;
        else if (mark.type === 'underline') out = `<u>${out}</u>`;
        else if (mark.type === 'textStyle') {
            const color = resolveColor(mark.attrs.color ?? undefined, theme);
            if (color) out = `<span style="color:${color}">${out}</span>`;
        }
    }
    return out;
}

/** Whether rich text contains any visible text or a non-empty field. */
export function richTextHasContent(content: RichText, ctx: RenderContext): boolean {
    return content.content.some((p) => p.content?.some((n) => (n.type === 'text' && n.text.trim() !== '') || (n.type === 'field' && getValue(ctx, n.attrs.path) !== '')));
}

export function renderRichText(content: RichText, ctx: RenderContext, theme: Theme, opts: RenderOptions): string {
    return content.content
        .map((p) => {
            const align = p.attrs?.textAlign ? `text-align:${p.attrs.textAlign};` : '';
            const inner = (p.content ?? [])
                .map((n) => {
                    if (n.type === 'hardBreak') return '<br>';
                    if (n.type === 'text') return applyMarks(escapeHtml(n.text), n.marks, theme);
                    const value = getValue(ctx, n.attrs.path);
                    if (value) return applyMarks(multiline(value), n.marks, theme);
                    return opts.mode === 'editor' ? placeholder(opts.fieldLabel?.(n.attrs.path) ?? n.attrs.path) : '';
                })
                .join('');
            return `<p style="margin:0;${align}">${inner || '<br>'}</p>`;
        })
        .join('');
}

// ─── Blocks ─────────────────────────────────────────────────────────────────────

export interface BlockRender {
    html: string;
    /** True when the block has nothing to show for this record (hidden in the PDF when `hideIfEmpty`). */
    empty: boolean;
}

/**
 * Typography of a Title block's text: the text style it names, else Heading 1 to 3 by its level. A title in a style
 * the template never touched prints as titles always did.
 */
export function titleCss(block: BlockOf<'title'>, theme: Theme): string {
    const key = block.style.textStyle ?? HEADING_STYLE[block.props.level];
    const heading = block.style.textStyle === undefined || key === 'h1' || key === 'h2' || key === 'h3';
    if (block.style.textStyle === undefined && !theme.textStyles?.[key]) {
        const size = block.style.fontSize ? '' : `font-size:${TITLE_SIZES[block.props.level]}pt;`;
        const weight = block.style.fontWeight ? '' : 'font-weight:700;';
        return `${headingFontCss(theme.fonts)}${size}${weight}line-height:1.2`;
    }
    const text = textStyleOf(theme, key);
    return `${heading && !text.font ? headingFontCss(theme.fonts) : ''}${textStyleCss({ ...text, lineHeight: text.lineHeight ?? (heading ? 1.2 : undefined) }, theme, block.style)}`;
}

/** A label beside or above a value: the Label text style once the template restyled it, with the block's own colour / bold on top. */
function labelCss(color: string | undefined, bold: boolean, theme: Theme): string {
    const text = theme.textStyles?.label;
    if (!text) return `color:${resolveColor(color, theme) ?? MUTED};font-weight:${bold ? 700 : 600};`;
    const own = resolveColor(color, theme);
    return `${textStyleCss(text, theme)}${own ? `color:${own};` : ''}${bold ? 'font-weight:700;' : ''}`;
}

/** The Table heading text style, for heading cells of line items and tables, once the template restyled it. */
function tableHeadingCss(theme: Theme): string {
    const text = theme.textStyles?.tableHeading;
    return text ? textStyleCss(text, theme) : '';
}

function imageHtml(src: string | null, widthMm: number, heightMm: number, alt: string, opts: RenderOptions, emptyLabel: string): BlockRender {
    if (!src) return { html: opts.mode === 'editor' ? `<div style="border:1px dashed ${BORDER};color:#94a3b8;padding:6mm;text-align:center;font-size:9pt">${escapeHtml(emptyLabel)}</div>` : '', empty: true };
    const size = `${widthMm ? `width:${num(widthMm)}mm;` : 'max-width:100%;'}${heightMm ? `height:${num(heightMm)}mm;` : ''}`;
    return { html: `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" style="${size}object-fit:contain;display:inline-block;vertical-align:middle">`, empty: false };
}

/** A quotation in another currency than INR has no GST (CRM-291): its GST columns and rows are left out. */
const chargesGst = (ctx: RenderContext): boolean => !(isRecord(ctx.totals) && ctx.totals.chargesGst === false);
const GST_TOTAL_ROWS: readonly string[] = ['taxes', 'totalTax'];
/** Line-item columns that only mean something when GST is charged. */
const GST_LINE_COLUMNS: ReadonlySet<string> = new Set(['taxRate', 'gstAmount', 'cgstRate', 'cgst', 'sgstRate', 'sgst', 'igstRate', 'igst', 'amountWithGst']);

/**
 * What a line item shows in a column: its `<key>Formatted` text when it has one, else the value; `group.field` keys
 * (`productCustom.warranty`) read a field of a group of values.
 */
function lineItemValue(item: Record<string, unknown>, key: string): unknown {
    const dot = key.indexOf('.');
    if (dot > 0) {
        const group = item[key.slice(0, dot)];
        return isRecord(group) ? group[key.slice(dot + 1)] : undefined;
    }
    const formatted = item[`${key}Formatted`];
    return formatted !== undefined ? formatted : item[key];
}

/** Columns whose text keeps its line breaks (the rest print on one line). */
const isMultilineColumn = (key: string): boolean => key === 'description' || key === 'note' || key.includes('.');

/** True when a line item has nothing to show in a column: no value, a blank or "-" text, or zero. */
function isEmptyCell(item: Record<string, unknown>, key: string): boolean {
    const value = key.includes('.') ? lineItemValue(item, key) : item[key];
    if (value === null || value === undefined || value === 0) return true;
    if (typeof value === 'string' && value.trim() === '') return true;
    const formatted = item[`${key}Formatted`];
    return typeof formatted === 'string' && (formatted.trim() === '' || formatted.trim() === '-');
}

/** A line item's text for a column or cell part: escaped, line breaks kept only in multiline values. */
function lineItemText(item: Record<string, unknown>, key: string): string {
    const raw = lineItemValue(item, key);
    const text = raw === null || raw === undefined ? '' : String(raw);
    return isMultilineColumn(key) ? multiline(text) : escapeHtml(text.replace(/\r?\n/g, ' '));
}

/**
 * Whether a cell part prints anything for a line item: a value, or its fallback text. Printed parts are the cell's
 * element children in order, which is how the builder finds the part under the pointer.
 */
export function cellPartPrints(item: Record<string, unknown>, part: Pick<CellPart, 'key' | 'fallback'>): boolean {
    return !isEmptyCell(item, part.key) || Boolean(part.fallback);
}

/**
 * A cell part (CRM-369): its label and value in its own colour, size and weight, `below` on a line just under what
 * comes before it, `inline` after it on the same line (after its separator, a space by default). When the line item
 * has no value for it, its fallback text, or nothing.
 */
function cellPartHtml(item: Record<string, unknown>, part: CellPart, theme: Theme): string {
    if (!cellPartPrints(item, part)) return '';
    const empty = isEmptyCell(item, part.key);
    const color = resolveColor(part.color, theme);
    const css = `${color ? `color:${color};` : ''}${part.sizePct !== 100 ? `font-size:${num(part.sizePct / 100)}em;` : ''}${part.bold ? 'font-weight:700;' : ''}${part.italic ? 'font-style:italic;' : ''}`;
    const inner = `${escapeHtml(part.label)}${empty ? escapeHtml(part.fallback ?? '') : lineItemText(item, part.key)}`;
    if (part.placement === 'below') return `<div style="${css}margin-top:0.5mm">${inner}</div>`;
    return `${escapeHtml(part.separator ?? ' ')}<span${css ? ` style="${css}"` : ''}>${inner}</span>`;
}

function lineItemsHtml(block: BlockOf<'lineItems'>, ctx: RenderContext, theme: Theme): BlockRender {
    const p = block.props;
    const items = Array.isArray(ctx.lineItems) ? (ctx.lineItems as Record<string, unknown>[]) : [];
    const cellEmpty = (item: Record<string, unknown>, c: (typeof p.columns)[number]) => isEmptyCell(item, c.key) && (c.parts ?? []).every((part) => isEmptyCell(item, part.key));
    // A column set to hide when empty drops out when no line item has a value in it or its parts (CRM-347): blank, "-" or zero.
    const columns = p.columns
        .filter((c) => c.visible && (!GST_LINE_COLUMNS.has(c.key) || chargesGst(ctx)))
        .filter((c) => !items.length || !columnHidesWhenEmpty(c) || items.some((item) => !cellEmpty(item, c)));
    const border = resolveColor(p.borderColor, theme) ?? BORDER;
    const cellBorder = p.borders === 'grid' ? `border:1px solid ${border};` : p.borders === 'rows' ? `border-bottom:1px solid ${border};` : '';
    const font = p.fontSize ? `font-size:${num(p.fontSize)}pt;` : '';
    const headBg = resolveColor(p.headerBackground, theme);
    const headColor = resolveColor(p.headerColor, theme);
    const headingCss = tableHeadingCss(theme);
    const th = columns
        .map(
            (c) =>
                `<th data-col="${escapeHtml(c.key)}" style="text-align:${c.align};${c.widthPct ? `width:${num(c.widthPct)}%;` : ''}padding:1.5mm;font-weight:700;${headingCss}white-space:nowrap;${headBg ? `background:${headBg};` : ''}${headColor ? `color:${headColor};` : ''}${p.borders === 'grid' ? `border:1px solid ${headBg && headBg !== 'transparent' ? headBg : border};` : `border-bottom:1.5px solid ${border};`}">${escapeHtml(c.label)}</th>`,
        )
        .join('');
    const rows = items.length
        ? items
              .map((item, index) => {
                  const zebra = p.zebra && index % 2 === 1 ? 'background:#f8fafc;' : '';
                  return `<tr>${columns
                      .map((c) => {
                          const inner = lineItemText(item, c.key) + (c.parts ?? []).map((part) => cellPartHtml(item, part, theme)).join('');
                          return `<td style="text-align:${c.align};padding:1.5mm;vertical-align:top;${cellBorder}${zebra}${c.align === 'right' ? 'white-space:nowrap;' : ''}">${inner}</td>`;
                      })
                      .join('')}</tr>`;
              })
              .join('')
        : `<tr><td colspan="${columns.length || 1}" style="text-align:center;padding:2mm;color:${MUTED};${cellBorder}">${escapeHtml(p.emptyText)}</td></tr>`;
    return {
        html: `<table style="width:100%;border-collapse:collapse;${font}"><thead><tr>${th}</tr></thead><tbody>${rows}</tbody></table>`,
        empty: items.length === 0,
    };
}

function totalsHtml(block: BlockOf<'totals'>, ctx: RenderContext, theme: Theme, opts: RenderOptions): BlockRender {
    const p = block.props;
    const totals = isRecord(ctx.totals) ? ctx.totals : {};
    const border = p.bordered ? `border:1px solid ${BORDER};` : '';
    const grandBg = resolveColor(p.grandTotalBackground ?? 'accent', theme) ?? theme.accentColor;
    const grandColor = resolveColor(p.grandTotalColor ?? '#ffffff', theme) ?? '#ffffff';
    const line = (key: string, label: string, value: string) => {
        const grand = key === 'grandTotal' && p.highlightGrandTotal ? `background:${grandBg};color:${grandColor};font-weight:700;` : '';
        return `<tr><th data-total="${key}" style="text-align:left;font-weight:${key === 'grandTotal' ? 700 : 600};padding:1mm 2mm;width:${num(p.labelWidthPct)}%;${border}${grand}">${escapeHtml(label)}</th><td style="text-align:right;padding:1mm 2mm;white-space:nowrap;${border}${grand}">${escapeHtml(value)}</td></tr>`;
    };
    const rows = p.rows
        .filter((row) => row.visible && (chargesGst(ctx) || !GST_TOTAL_ROWS.includes(row.key)))
        .filter((row) => opts.mode === 'editor' || !row.hideIfZero || Number(totals[row.key] ?? 0) !== 0)
        .map((row) => {
            // One "Add: IGST" line (or "Add: CGST" and "Add: SGST"), combined over every GST rate, from totals.taxRows.
            if (row.key === 'taxes') {
                const taxRows = Array.isArray(totals.taxRows) ? totals.taxRows.filter(isRecord) : [];
                if (taxRows.length === 0) return opts.mode === 'editor' ? line('taxes', row.label, '') : '';
                return taxRows.map((tax) => line('taxes', String(tax.label ?? ''), String(tax.amountFormatted ?? ''))).join('');
            }
            const value = getValue(ctx, `totals.${row.key}Formatted`);
            const minus = (row.key === 'totalDiscount' || row.key === 'lumpSumDiscount') && value ? '- ' : '';
            return line(row.key, row.label, `${minus}${value}`);
        })
        .join('');
    return { html: `<table style="width:100%;border-collapse:collapse">${rows}</table>`, empty: rows === '' };
}

/**
 * Title of a titled section (Terms & Conditions, Payment Terms, Bank Details, Custom Fields): bold, coloured, with a
 * rule under it. With a background the title becomes a padded band and the rule sits under the band.
 */
function sectionTitle(text: string, colors: { titleColor?: string; titleBackground?: string }, theme: Theme): string {
    const color = resolveColor(colors.titleColor, theme) ?? theme.accentColor;
    const bg = resolveColor(colors.titleBackground, theme);
    const band = bg && bg !== 'transparent' ? `background:${bg};padding:0.8mm 1.5mm;` : 'padding-bottom:0.5mm;';
    return `<div style="${headingFontCss(theme.fonts)}font-weight:700;color:${color};${band}border-bottom:1px solid ${BORDER};margin-bottom:1mm;break-after:avoid;page-break-after:avoid">${escapeHtml(text)}</div>`;
}

/** Path of the set name each terms section prints, from the quotation's picked Payment Terms / Terms & Conditions. */
const TERMS_NAME_PATHS: Partial<Record<TermsSectionKey, string>> = { paymentTerms: 'terms.paymentTerms', termsAndConditions: 'terms.termsAndCondition' };
const TERMS_DETAIL_PATHS: Record<TermsSectionKey, string> = {
    paymentTerms: 'terms.paymentTermsDescription',
    termsAndConditions: 'terms.termsAndConditionDescription',
    remarks: 'record.remarks',
};

function termsHtml(block: BlockOf<'terms'>, ctx: RenderContext, theme: Theme, opts: RenderOptions): BlockRender {
    const p = block.props;
    const parts = p.sections
        .filter((s) => s.visible)
        .map((s) => {
            const namePath = TERMS_NAME_PATHS[s.key];
            const name = namePath ? getValue(ctx, namePath) : '';
            const display = s.nameDisplay ?? 'subheading';
            // "In title" needs a title to sit in; with titles off the name falls back to the sub-heading line.
            const nameInTitle = display === 'inTitle' && p.showTitles && !!s.title;
            const nameLine = name && (display === 'subheading' || (display === 'inTitle' && !nameInTitle));
            // Payment Terms / Terms & Condition descriptions keep their bold, lists… (CRM-383).
            const detail = getStoredValue(ctx, TERMS_DETAIL_PATHS[s.key]);
            const detailHtml = isFormattedText(detail) ? formattedTextHtml(detail) : multiline(detail);
            const body = (nameLine ? `<div style="font-weight:700">${escapeHtml(name)}</div>` : '') + (formattedTextToPlain(detail).trim() ? `<div>${detailHtml}</div>` : '');
            if (!body && opts.mode === 'pdf') return '';
            const content = body || placeholder(`${s.title} (empty for this record)`);
            const title = p.showTitles && s.title ? sectionTitle(nameInTitle && name ? `${s.title} – ${name}` : s.title, p, theme) : '';
            return `<div style="margin-bottom:3mm;break-inside:avoid;page-break-inside:avoid">${title}${content}</div>`;
        })
        .join('');
    return { html: parts, empty: parts === '' };
}

function kvTable(rows: { label: string; value: string }[], labelWidthPct: number, labelStyle: string, valueStyle: string, bordered: boolean): string {
    const border = bordered ? `border:1px solid ${BORDER};padding:1mm 2mm;` : 'padding:0.5mm 2mm 0.5mm 0;';
    return `<table style="width:100%;border-collapse:collapse">${rows
        .map(
            (r) =>
                `<tr><th style="text-align:left;vertical-align:top;width:${num(labelWidthPct)}%;${border}${labelStyle}">${escapeHtml(r.label)}</th><td style="vertical-align:top;${border}${valueStyle}">${r.value}</td></tr>`,
        )
        .join('')}</table>`;
}

/** The issuing company's accounts the block prints: the default one, or all active ones (`company.bankAccounts`). */
function bankAccountsOf(ctx: RenderContext, which: 'default' | 'all'): Record<string, unknown>[] {
    const company = isRecord(ctx.company) ? ctx.company : {};
    const list = Array.isArray(company.bankAccounts) ? company.bankAccounts.filter(isRecord) : [];
    if (which === 'all') return list;
    const chosen = list.find((a) => a.isDefault === true) ?? list[0];
    return chosen ? [chosen] : [];
}

function bankDetailsHtml(block: BlockOf<'bankDetails'>, ctx: RenderContext, theme: Theme, opts: RenderOptions): BlockRender {
    const p = block.props;
    const title = p.title ? sectionTitle(p.title, p, theme) : '';
    const shown = p.rows.filter((r) => r.visible);
    const tables = bankAccountsOf(ctx, p.accounts)
        .map((account) =>
            shown
                .map((r) => ({ label: r.label, raw: typeof account[r.key] === 'string' ? (account[r.key] as string).trim() : '' }))
                .filter((r) => r.raw !== '')
                .map((r) => ({ label: r.label, value: multiline(r.raw) })),
        )
        .filter((rows) => rows.length > 0)
        .map((rows, i) => {
            const gap = i > 0 ? `margin-top:2mm;padding-top:2mm;border-top:1px dashed ${BORDER};` : '';
            return `<div style="${gap}break-inside:avoid;page-break-inside:avoid">${kvTable(rows, p.labelWidthPct, labelCss(p.labelColor, false, theme), p.valueBold ? 'font-weight:700;' : '', p.bordered)}</div>`;
        });
    if (tables.length === 0) {
        return { html: opts.mode === 'editor' ? `${title}${placeholder("The issuing company's bank account (Admin › Company Details)")}` : '', empty: true };
    }
    return { html: `${title}${tables.join('')}`, empty: false };
}

// ─── Table block (CRM-371) ──────────────────────────────────────────────────────

type ListItem = Record<string, unknown>;

/** The items of a list at a context path (`lineItems`, `company.bankAccounts`); [] when there is none. */
export function tableListItems(ctx: RenderContext, list: string): ListItem[] {
    let current: unknown = ctx;
    for (const part of list.split('.')) current = isRecord(current) ? current[part] : undefined;
    return Array.isArray(current) ? current.filter(isRecord) : [];
}

/** An item field's own value (the number behind `taxableAmountFormatted`), for sorting and sums. */
function itemRaw(item: ListItem, key: string): unknown {
    const dot = key.indexOf('.');
    if (dot > 0) {
        const group = item[key.slice(0, dot)];
        return isRecord(group) ? group[key.slice(dot + 1)] : undefined;
    }
    return item[key];
}

/** The items a repeating row prints: those with a value in `onlyWith`, sorted, cut to the limit, each with its row number (`rowNo`). */
export function tableRowItems(ctx: RenderContext, repeat: NonNullable<TableRow['repeat']>): ListItem[] {
    let items = tableListItems(ctx, repeat.list);
    if (repeat.onlyWith) {
        const key = repeat.onlyWith;
        items = items.filter((item) => !isEmptyCell(item, key));
    }
    if (repeat.sortBy) {
        const key = repeat.sortBy;
        const dir = repeat.sortDir === 'desc' ? -1 : 1;
        items = items
            .map((item, index) => ({ item, index }))
            .sort((a, b) => {
                const x = itemRaw(a.item, key);
                const y = itemRaw(b.item, key);
                const order =
                    typeof x === 'number' && typeof y === 'number'
                        ? x - y
                        : String(x ?? '').localeCompare(String(y ?? ''), 'en', { numeric: true, sensitivity: 'base' });
                return order * dir || a.index - b.index;
            })
            .map(({ item }) => item);
    }
    if (repeat.limit) items = items.slice(0, repeat.limit);
    return items.map((item, index) => ({ ...item, [TABLE_ROW_NO_KEY]: index + 1 }));
}

/** An item's number for a field; null when it has none, or prints none (a blank or "-" text, as GST columns of a line without GST). */
function itemNumber(item: ListItem, key: string): number | null {
    const value = itemRaw(item, key);
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    const formatted = key.includes('.') ? undefined : item[`${key}Formatted`];
    return typeof formatted === 'string' && (formatted.trim() === '' || formatted.trim() === '-') ? null : value;
}

/** Sum, count, lowest, highest or average of an item field over the items that have a number; null when none has. */
export function tableAggregate(fn: TableAggregate, key: string | undefined, items: readonly ListItem[]): number | null {
    if (fn === 'count') return items.length;
    const values = key ? items.map((item) => itemNumber(item, key)).filter((v): v is number => v !== null) : [];
    if (!values.length) return null;
    // Added in whole paisa, like the totals, so 0.1 + 0.2 stays 0.3.
    const sum = values.reduce((total, v) => total + Math.round(v * 100), 0) / 100;
    if (fn === 'sum') return sum;
    if (fn === 'avg') return Math.round((sum / values.length) * 100) / 100;
    return fn === 'min' ? Math.min(...values) : Math.max(...values);
}

/** An aggregate as the record's other amounts print: its currency, or a plain number, digits grouped the company's way. */
function formatAggregate(value: number, part: Extract<TablePart, { kind: 'aggregate' }>, ctx: RenderContext): string {
    const locale = getValue(ctx, 'meta.numberLocale') === 'en-US' ? 'en-US' : 'en-IN';
    if (part.fn === 'count') return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
    if (part.format === 'currency') {
        try {
            return new Intl.NumberFormat(locale, { style: 'currency', currency: getValue(ctx, 'currency') || 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
        } catch {
            // An unknown currency code prints the plain number.
        }
    }
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
}

/** A value part's label, in its own colour / weight when it has one. */
function tablePartLabel(part: Exclude<TablePart, { kind: 'text' }>, theme: Theme): string {
    if (!part.label) return '';
    const color = resolveColor(part.labelColor, theme);
    const css = `${color ? `color:${color};` : ''}${part.labelBold === undefined ? '' : `font-weight:${part.labelBold ? 700 : 400};`}`;
    return css ? `<span style="${css}">${escapeHtml(part.label)}</span>` : escapeHtml(part.label);
}

/** What a table cell part prints (escaped), '' when it has nothing; `placeholder` marks an empty record field in the builder. */
function tablePartText(part: TablePart, ctx: RenderContext, item: ListItem | null, items: readonly ListItem[], theme: Theme, opts: RenderOptions): string {
    let value = '';
    switch (part.kind) {
        case 'text':
            return multiline(part.text);
        case 'field':
            value = multiline(getFieldText(ctx, part.path, part.format));
            break;
        case 'item':
            value = item && !isEmptyCell(item, part.key) ? multiline(String(lineItemValue(item, part.key) ?? '')) : '';
            break;
        case 'aggregate': {
            const result = tableAggregate(part.fn, part.key, items);
            value = result === null ? '' : escapeHtml(formatAggregate(result, part, ctx));
            break;
        }
    }
    if (value) return `${tablePartLabel(part, theme)}${value}`;
    if (part.fallback) return `${tablePartLabel(part, theme)}${escapeHtml(part.fallback)}`;
    if (opts.mode === 'editor' && part.kind === 'field') return placeholder(opts.fieldLabel?.(part.path) ?? part.path);
    if (opts.mode === 'editor' && part.kind === 'item' && !item) return placeholder(part.key);
    return '';
}

/** A cell's parts: the first printed one starts the cell, the next go under it (`below`) or after a separator (`inline`). */
function tableCellContent(cell: TableCell, ctx: RenderContext, item: ListItem | null, items: readonly ListItem[], theme: Theme, opts: RenderOptions): string {
    let html = '';
    for (const part of cell.parts) {
        const text = tablePartText(part, ctx, item, items, theme, opts);
        if (!text) continue;
        const color = resolveColor(part.color, theme);
        const css = `${color ? `color:${color};` : ''}${part.sizePct !== 100 ? `font-size:${num(part.sizePct / 100)}em;` : ''}${part.bold ? 'font-weight:700;' : ''}${part.italic ? 'font-style:italic;' : ''}`;
        if (!html) html = css ? `<span style="${css}">${text}</span>` : text;
        else if (part.placement === 'below') html += `<div style="${css}margin-top:0.5mm">${text}</div>`;
        else html += `${escapeHtml(part.separator ?? ' ')}<span${css ? ` style="${css}"` : ''}>${text}</span>`;
    }
    return html;
}

const ZEBRA = '#f8fafc';

/** A context value as it is (the number behind a `…Formatted` text), for "Hide this row when zero". */
function rawValue(ctx: RenderContext, path: string): unknown {
    let current: unknown = ctx;
    for (const part of path.split('.')) {
        if (!isRecord(current) || !Object.prototype.hasOwnProperty.call(current, part)) return undefined;
        current = current[part];
    }
    return current;
}

/** Whether a record field or sum of a row prints nothing ("" or "-"), or with `zero` also a zero amount (CRM-374). */
function tableValueBlank(part: TablePart, ctx: RenderContext, items: readonly ListItem[], zero: boolean): boolean {
    if (part.kind === 'field') {
        const value = getFieldText(ctx, part.path, part.format).trim();
        if (value === '' || value === '-') return true;
        if (!zero) return false;
        const raw = rawValue(ctx, part.path.endsWith('Formatted') ? part.path.slice(0, -'Formatted'.length) : part.path);
        return raw === 0;
    }
    if (part.kind === 'aggregate') {
        const result = tableAggregate(part.fn, part.key, items);
        return result === null || (zero && result === 0);
    }
    return true;
}

function tableHtml(block: BlockOf<'table'>, ctx: RenderContext, theme: Theme, opts: RenderOptions): BlockRender {
    const p = block.props;
    const editor = opts.mode === 'editor';
    const columnCount = p.columns.length;
    /** Columns a show / hide rule leaves out: their cells are dropped and a merged cell shrinks to the columns left. */
    const columnShown = p.columns.map((column) => !ruledOut(column.showWhen, opts));
    const shownColumns = columnShown.filter(Boolean).length;
    if (shownColumns === 0) return { html: '', empty: true };
    const border = resolveColor(p.borderColor, theme) ?? BORDER;
    const repeatRow = p.body.find((row) => row.repeat);
    const items = repeatRow?.repeat ? tableRowItems(ctx, repeatRow.repeat) : [];

    const cellCss = (zone: TableZone, style: TableCellStyle, zebra: boolean, lastHeadRow: boolean): string => {
        const background = resolveColor(style.background, theme) ?? (zone === 'head' ? resolveColor(p.headBackground, theme) : zone === 'foot' ? resolveColor(p.footBackground, theme) : undefined) ?? (zebra ? ZEBRA : undefined);
        const color = resolveColor(style.color, theme) ?? (zone === 'head' ? resolveColor(p.headColor, theme) : undefined);
        // A restyled Table heading decides the weight of heading cells; a cell's own Bold still wins.
        const headingCss = zone === 'head' ? tableHeadingCss(theme) : '';
        const bold = style.bold ?? (zone === 'head' && !headingCss);
        const lines =
            p.borders === 'grid'
                ? `border:1px solid ${border};`
                : p.borders === 'rows'
                  ? `border-bottom:${zone === 'head' && lastHeadRow ? 1.5 : 1}px solid ${border};`
                  : p.borders === 'outer' && zone === 'head' && lastHeadRow
                    ? `border-bottom:1px solid ${border};`
                    : '';
        return (
            `padding:${num(p.cellPadding)}mm;text-align:${style.align ?? 'left'};vertical-align:${style.valign ?? 'top'};${lines}` +
            `${headingCss}${background && background !== 'transparent' ? `background:${background};` : ''}${color ? `color:${color};` : ''}` +
            `${bold ? 'font-weight:700;' : style.bold === false ? 'font-weight:400;' : ''}${style.italic ? 'font-style:italic;' : ''}` +
            `${style.sizePct && style.sizePct !== 100 ? `font-size:${num(style.sizePct / 100)}em;` : ''}`
        );
    };

    /** One printed row: its cells (spans applied), each in its column's, row's and own style. */
    const rowHtml = (zone: TableZone, row: TableRow, grid: (TableCell | null)[], item: ListItem | null, zebra: boolean, lastHeadRow: boolean): string => {
        const tag = zone === 'head' ? 'th' : 'td';
        const cells = grid
            .map((cell, ci) => {
                if (!cell) return '';
                const across = columnShown.slice(ci, ci + Math.min(cell.colSpan ?? 1, columnCount - ci)).filter(Boolean).length;
                if (across === 0) return '';
                const style = { ...p.columns[ci]?.style, ...row.style, ...cell.style };
                const span = `${across > 1 ? ` colspan="${across}"` : ''}${zone !== 'body' && (cell.rowSpan ?? 1) > 1 ? ` rowspan="${cell.rowSpan}"` : ''}`;
                const id = editor ? ` data-cell="${escapeHtml(cell.id)}"` : '';
                // An empty cell keeps a line's height, so a blank row prints (and can be clicked in the builder) like the others.
                return `<${tag}${id}${span} style="${cellCss(zone, style, zebra, lastHeadRow)}">${tableCellContent(cell, ctx, item, items, theme, opts) || '&nbsp;'}</${tag}>`;
            })
            .join('');
        return `<tr${editor ? ` data-row="${escapeHtml(row.id)}"` : ''} style="break-inside:avoid;page-break-inside:avoid">${cells}</tr>`;
    };

    /** Body rows printed (a repeating row counts once per item): none = the block is empty (Hide when empty). */
    let bodyRows = 0;
    const zoneRows = (zone: TableZone): string => {
        const rows = p[zone];
        const grid = tableZoneGrid(zone, rows, columnCount);
        // Rows a merged cell runs down over always print, so the merge keeps its shape.
        const merged = new Set<number>();
        grid.forEach((line, ri) =>
            line.forEach((cell) => {
                for (let k = 1; k < (cell?.rowSpan ?? 1); k++) merged.add(ri).add(ri + k);
            }),
        );
        /** "Hide this row" (CRM-374): in the PDF a row whose record fields and sums all print nothing (or zero) is left out. */
        const hidden = (row: TableRow, ri: number): boolean => {
            if (merged.has(ri)) return false;
            if (ruledOut(row.showWhen, opts)) return true;
            if (!row.hideWhen || row.repeat || editor) return false;
            const values = grid[ri].flatMap((cell) => cell?.parts ?? []).filter((part) => part.kind === 'field' || part.kind === 'aggregate');
            return values.length > 0 && values.every((part) => tableValueBlank(part, ctx, items, row.hideWhen === 'zero'));
        };
        const shown = rows.map((row, ri) => !hidden(row, ri));
        const lastShown = shown.lastIndexOf(true);
        return rows
            .map((row, ri) => {
                if (!shown[ri]) return '';
                if (!row.repeat) {
                    if (zone === 'body') bodyRows++;
                    return rowHtml(zone, row, grid[ri], null, false, zone === 'head' && ri === lastShown);
                }
                bodyRows += items.length;
                if (items.length) return items.map((item, ii) => rowHtml(zone, row, grid[ri], item, p.zebra && ii % 2 === 1, false)).join('');
                // No items: the builder still shows the row (empty fields as placeholders); the PDF prints the empty text.
                if (editor) return rowHtml(zone, row, grid[ri], null, false, false);
                const text = row.repeat.emptyText;
                return text ? `<tr style="break-inside:avoid;page-break-inside:avoid"><td colspan="${shownColumns}" style="${cellCss(zone, { align: 'center', color: MUTED }, false, false)}">${escapeHtml(text)}</td></tr>` : '';
            })
            .join('');
    };

    const widths = p.columns.some((c) => c.widthPct) ? `<colgroup>${p.columns.map((c, ci) => (!columnShown[ci] ? '' : c.widthPct ? `<col style="width:${num(c.widthPct)}%">` : '<col>')).join('')}</colgroup>` : '';
    const head = zoneRows('head');
    const body = zoneRows('body');
    const foot = zoneRows('foot');
    const font = p.fontSize ? `font-size:${num(p.fontSize)}pt;` : '';
    const outer = p.borders === 'outer' ? `border:1px solid ${border};` : '';
    // Heading rows in <thead> repeat on every page the table runs onto; footer rows in a last <tbody> print once.
    // Fixed layout: columns keep their set widths (the rest share what is left), and long words wrap inside them.
    const html =
        `<table style="width:100%;border-collapse:collapse;table-layout:fixed;${font}${outer}">${widths}` +
        `${head ? (p.repeatHead ? `<thead>${head}</thead>` : `<tbody>${head}</tbody>`) : ''}${body ? `<tbody>${body}</tbody>` : ''}${foot ? `<tbody>${foot}</tbody>` : ''}</table>`;
    return { html, empty: bodyRows === 0 && (Boolean(repeatRow) || p.body.length > 0) };
}

/** The block's content (without its own wrapper / style). */
export function renderBlockContent(block: Block, ctx: RenderContext, theme: Theme, opts: RenderOptions): BlockRender {
    const editor = opts.mode === 'editor';
    switch (block.type) {
        case 'title': {
            return {
                // A bookmarked title is a heading to Chromium's outline (role + level); its look doesn't change.
                html: `<div${block.props.bookmark ? ` role="heading" aria-level="${block.props.level}"` : ''} style="${titleCss(block, theme)}">${renderRichText(block.props.content, ctx, theme, opts)}</div>`,
                empty: !richTextHasContent(block.props.content, ctx),
            };
        }
        case 'text':
            return { html: renderRichText(block.props.content, ctx, theme, opts), empty: !richTextHasContent(block.props.content, ctx) };
        case 'image': {
            const { source } = block.props;
            const key = source === 'logo' ? theme.logoAssetKey : source === 'seal' ? theme.sealAssetKey : block.props.assetKey;
            const emptyLabel =
                source === 'logo'
                    ? 'Company logo (Admin › Company Details, or one for this template in Document settings)'
                    : source === 'seal'
                      ? 'Company seal (Admin › Company Details › the company, or one for this template in Document settings)'
                      : 'Choose an image';
            const img = imageHtml(key ? opts.assetSrc(key) : null, block.props.widthMm, block.props.heightMm, block.props.alt, opts, emptyLabel);
            return { html: img.html ? `<div style="text-align:${block.props.align}">${img.html}</div>` : '', empty: img.empty };
        }
        case 'divider': {
            const p = block.props;
            const align = block.style.textAlign === 'center' ? 'margin-left:auto;margin-right:auto;' : block.style.textAlign === 'right' ? 'margin-left:auto;' : '';
            return { html: `<div style="border-top:${num(p.thickness)}px ${p.lineStyle} ${resolveColor(p.color, theme) ?? BORDER};width:${num(p.widthPct)}%;height:0;${align}"></div>`, empty: false };
        }
        case 'spacer':
            return { html: `<div style="height:${num(block.props.heightMm)}mm"></div>`, empty: false };
        case 'pageBreak':
            return editor
                ? { html: `<div style="border-top:1px dashed #94a3b8;text-align:center;color:#94a3b8;font-size:8pt;line-height:1;padding-top:1mm">Page break</div>`, empty: false }
                : { html: '<div style="break-before:page;page-break-before:always"></div>', empty: false };
        case 'field': {
            const p = block.props;
            const raw = getFieldText(ctx, p.path, p.format);
            const value = raw ? multiline(raw) : editor ? placeholder(opts.fieldLabel?.(p.path) ?? p.path) : '';
            const label = p.showLabel && p.label ? `<span style="${labelCss(p.labelColor, p.labelBold, theme)}">${escapeHtml(p.label)}${p.layout === 'inline' ? ':' : ''}</span>` : '';
            const html = p.layout === 'inline' ? `${label}${label ? ' ' : ''}${value}` : `${label ? `<div>${label}</div>` : ''}<div>${value}</div>`;
            return { html, empty: raw === '' };
        }
        case 'detailsList': {
            const p = block.props;
            const rows = p.rows
                .map((row) => ({ row, raw: getFieldText(ctx, row.path, row.format) }))
                .filter(({ row, raw }) => editor || raw !== '' || !row.hideIfEmpty)
                .map(({ row, raw }) => ({ label: row.label, value: raw ? multiline(raw) : editor ? placeholder('empty') : '' }));
            return {
                html: rows.length ? kvTable(rows, p.labelWidthPct, labelCss(p.labelColor, false, theme), p.valueBold ? 'font-weight:700;' : '', p.bordered) : '',
                empty: rows.length === 0,
            };
        }
        case 'address': {
            const p = block.props;
            const at = (part: string) => getValue(ctx, `${p.which}.${part}`);
            const cityLine = [p.parts.city ? at('city') : '', p.parts.state ? at('state') : ''].filter(Boolean).join(', ');
            const withPin = [cityLine, p.parts.postalCode ? at('postalCode') : ''].filter(Boolean).join(' - ');
            const lines = [p.parts.street ? at('street') : '', withPin, p.parts.country ? at('country') : ''].filter((l) => l.trim() !== '');
            const title = p.title ? `<div style="${headingFontCss(theme.fonts)}font-size:0.85em;text-transform:uppercase;letter-spacing:1px;font-weight:700;color:${theme.accentColor};margin-bottom:0.8mm">${escapeHtml(p.title)}</div>` : '';
            const body = lines.length ? lines.map(multiline).join('<br>') : editor ? placeholder(`${p.which === 'billing' ? 'Billing' : 'Shipping'} address`) : '';
            return { html: `${title}${body}`, empty: lines.length === 0 };
        }
        case 'lineItems':
            return lineItemsHtml(block, ctx, theme);
        case 'totals':
            return totalsHtml(block, ctx, theme, opts);
        case 'amountInWords': {
            const value = getValue(ctx, 'totals.amountInWords');
            const label = block.props.showLabel && block.props.label ? `<div style="${theme.textStyles?.label ? labelCss(undefined, false, theme) : `color:${MUTED};font-weight:600`}">${escapeHtml(block.props.label)}</div>` : '';
            return { html: `${label}<div style="font-weight:700">${value ? escapeHtml(value) : editor ? placeholder('Amount in words') : ''}</div>`, empty: value === '' };
        }
        case 'terms':
            return termsHtml(block, ctx, theme, opts);
        case 'customFields': {
            const list = Array.isArray(ctx.customList) ? (ctx.customList as { label?: unknown; value?: unknown }[]) : [];
            const rows = list.filter((r) => typeof r.label === 'string' && typeof r.value === 'string' && r.value !== '').map((r) => ({ label: String(r.label), value: multiline(String(r.value)) }));
            const title = block.props.title ? sectionTitle(block.props.title, block.props, theme) : '';
            if (!rows.length) return { html: editor ? `${title}${placeholder('Custom fields with values appear here')}` : '', empty: true };
            return { html: `${title}${kvTable(rows, block.props.labelWidthPct, labelCss(undefined, false, theme), '', false)}`, empty: false };
        }
        case 'bankDetails':
            return bankDetailsHtml(block, ctx, theme, opts);
        case 'table':
            return tableHtml(block, ctx, theme, opts);
        case 'columns': {
            const columns = block.props.columns;
            return { html: columnsRow(columns, ctx, theme, opts), empty: !columns.some((column) => column.blocks.some((inner) => blockPrints(inner, ctx, theme, opts))) };
        }
        case 'pageNumber': {
            const parts = block.props.format.split(/(\{page\}|\{total\})/);
            const html = parts
                .map((part) => {
                    if (part === '{page}') return editor ? '1' : '<span class="pageNumber"></span>';
                    if (part === '{total}') return editor ? '2' : '<span class="totalPages"></span>';
                    return escapeHtml(part);
                })
                .join('');
            return { html, empty: false };
        }
        case 'code':
            return codeHtml(block, ctx, theme, opts);
        case 'signature': {
            const p = block.props;
            const key = signatureAssetKey(block, ctx);
            const img = key ? opts.assetSrc(key) : null;
            const blank =
                editor && p.source === 'salesPerson'
                    ? `<div style="height:${num(p.heightMm)}mm;display:flex;align-items:center;justify-content:${p.align === 'center' ? 'center' : p.align === 'right' ? 'flex-end' : 'flex-start'}">${placeholder('The sales person’s signature (My Profile)')}</div>`
                    : `<div style="height:${num(p.heightMm)}mm"></div>`;
            const image = img ? `<img src="${escapeHtml(img)}" alt="Signature" style="height:${num(p.heightMm)}mm;max-width:100%;object-fit:contain">` : blank;
            const line = p.lineAbove ? `border-top:1px solid ${BORDER};padding-top:1mm;` : '';
            const caption = p.caption ? `<div style="display:inline-block;min-width:45mm;${line}">${escapeHtml(p.caption)}</div>` : '';
            return { html: `<div style="text-align:${p.align}">${image}<div>${caption}</div></div>`, empty: false };
        }
        default: {
            const unknown: never = block;
            return { html: '', empty: Boolean(unknown) };
        }
    }
}

/**
 * Whether a block prints anything for this record. The editor draws a placeholder for every hidden block, so the PDF
 * render is asked. A Columns block always draws its row of columns: it prints something when a block inside it does.
 */
function blockPrints(block: Block, ctx: RenderContext, theme: Theme, opts: RenderOptions): boolean {
    const pdf: RenderOptions = opts.mode === 'pdf' ? opts : { ...opts, mode: 'pdf' };
    if (ruledOut(block.showWhen, pdf)) return false;
    const { html, empty } = renderBlockContent(block, ctx, theme, pdf);
    return block.type === 'columns' ? !empty : html !== '' && !(empty && block.hideIfEmpty);
}

/** A block with its wrapper; '' in the PDF when it is hidden for this record. */
export function renderBlock(block: Block, ctx: RenderContext, theme: Theme, opts: RenderOptions): string {
    if (ruledOut(block.showWhen, opts)) return '';
    const { html, empty } = renderBlockContent(block, ctx, theme, opts);
    if (opts.mode === 'pdf' && (html === '' || (empty && block.hideIfEmpty))) return '';
    return `<div style="${blockCss(block, theme)}">${html}</div>`;
}

/** Columns side by side as one table row, each with its blocks: a section's, or a Columns block's. */
function columnsRow(columns: readonly Column[], ctx: RenderContext, theme: Theme, opts: RenderOptions): string {
    const cells = columns.map((column) => `<td style="${columnCss(column, theme)}">${column.blocks.map((b) => renderBlock(b, ctx, theme, opts)).join('')}</td>`).join('');
    return `<table style="width:100%;border-collapse:collapse;table-layout:fixed"><tr>${cells}</tr></table>`;
}

export function renderSection(section: Section, ctx: RenderContext, theme: Theme, opts: RenderOptions): string {
    if (ruledOut(section.showWhen, opts)) return '';
    return `<div style="${sectionCss(section, theme)}">${columnsRow(section.columns, ctx, theme, opts)}</div>`;
}

/** Where a page sits in the PDF, for footer sections that print on some pages only (CRM-426). */
export type PageSpot = 'first' | 'middle' | 'last' | 'only';
export const PAGE_SPOTS_OF_VARIANTS = ['first', 'last', 'only'] as const;

/** Whether a section set to print on `pages` prints on a page at `spot`. */
export function printsOnPage(pages: SectionPages | undefined, spot: PageSpot): boolean {
    switch (pages) {
        case undefined:
            return true;
        case 'first':
            return spot === 'first' || spot === 'only';
        case 'last':
            return spot === 'last' || spot === 'only';
        case 'notFirst':
            return spot === 'middle' || spot === 'last';
        case 'notLast':
            return spot === 'first' || spot === 'middle';
    }
}

/** A band's sections; with `spot`, only those that print on a page there (the builder draws them all). */
export function renderBand(doc: PdfDocument, band: Band, ctx: RenderContext, opts: RenderOptions, spot?: PageSpot): string {
    const sections = spot ? doc[band].filter((section) => printsOnPage(section.pages, spot)) : doc[band];
    if (sections.length === 0) return '';
    return `<div style="${bandBaseCss(doc.theme)}">${sections.map((s) => renderSection(s, ctx, doc.theme, opts)).join('')}</div>`;
}

export interface RenderedDocument {
    body: string;
    /** The repeating header; '' when there is none or it prints on the first page only. */
    header: string;
    /** The footer of every page, or of the pages between the first and the last when some sections pick pages. */
    footer: string;
    /** When some footer sections print on some pages only: the first page's, the last page's and a one-page PDF's footer. */
    footerPages?: Record<(typeof PAGE_SPOTS_OF_VARIANTS)[number], string>;
    /**
     * Set when the header prints on the first page only: it then opens the body, and page 1's top margin is the
     * header offset plus Chromium's band inset (`@page :first`), the spot a repeating header prints at,, so later pages keep the normal top margin and reserve nothing for it.
     */
    firstPageTopMm?: number;
}

/** The watermark's text box (its colour, size, angle and opacity); the page centres it (CRM-423). */
export function watermarkCss(watermark: NonNullable<Theme['watermark']>, theme: Theme): string {
    return (
        `${headingFontCss(theme.fonts)}font-weight:700;white-space:nowrap;line-height:1;font-size:${num(watermark.sizePt)}pt;` +
        `color:${watermark.color ?? theme.accentColor};opacity:${num(watermark.opacityPct / 100)};transform:rotate(${num(-watermark.angle)}deg)`
    );
}

/** The watermark across every printed page ('' in the builder, which draws its own, and when its rule leaves it out). */
function watermarkHtml(theme: Theme, opts: RenderOptions): string {
    const watermark = theme.watermark;
    if (!watermark?.text || opts.mode !== 'pdf' || ruledOut(watermark.showWhen, opts)) return '';
    // Fixed: Chromium repeats it on every page, centred in the area inside the margins, over the content.
    return `<div style="position:fixed;top:0;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:1000"><div style="${watermarkCss(watermark, theme)}">${escapeHtml(watermark.text)}</div></div>`;
}

export function renderDocument(doc: PdfDocument, ctx: RenderContext, opts: RenderOptions): RenderedDocument {
    const header = renderBand(doc, 'header', ctx, opts);
    const body = watermarkHtml(doc.theme, opts) + renderBand(doc, 'body', ctx, opts);
    const paged = opts.mode === 'pdf' && doc.footer.some((section) => section.pages);
    const footer = renderBand(doc, 'footer', ctx, opts, paged ? 'middle' : undefined);
    const footerPages = paged ? { first: renderBand(doc, 'footer', ctx, opts, 'first'), last: renderBand(doc, 'footer', ctx, opts, 'last'), only: renderBand(doc, 'footer', ctx, opts, 'only') } : undefined;
    const pages = footerPages ? { footerPages } : {};
    if (doc.page.headerOn === 'firstPage' && header) return { body: header + body, header: '', footer, ...pages, firstPageTopMm: firstPageTopMm(doc.page.margins) };
    return { body, header, footer, ...pages };
}

/** The image a Signature block prints: its own upload, or the record's sales person's (CRM-428). */
export function signatureAssetKey(block: BlockOf<'signature'>, ctx: RenderContext): string | undefined {
    return block.props.source === 'salesPerson' ? getValue(ctx, 'salesPerson.signatureAssetKey') || undefined : block.props.assetKey;
}

/** Images the record picks (the sales person's signature), which collectDocumentAssetKeys can't know. */
export function collectRecordAssetKeys(doc: PdfDocument, ctx: RenderContext): string[] {
    const keys = new Set<string>();
    for (const band of ['header', 'body', 'footer'] as const) {
        for (const section of doc[band]) {
            for (const block of blocksIn(section.columns)) {
                const key = block.type === 'signature' && block.props.source === 'salesPerson' ? signatureAssetKey(block, ctx) : undefined;
                if (key) keys.add(key);
            }
        }
    }
    return [...keys];
}

/** Every uploaded image the document references (logo included), for prefetching data: URIs. */
export function collectDocumentAssetKeys(doc: PdfDocument): string[] {
    const keys = new Set<string>();
    if (doc.theme.logoAssetKey) keys.add(doc.theme.logoAssetKey);
    if (doc.theme.sealAssetKey) keys.add(doc.theme.sealAssetKey);
    if (doc.theme.letterhead) keys.add(doc.theme.letterhead.assetKey);
    for (const band of ['header', 'body', 'footer'] as const) {
        for (const section of doc[band]) {
            for (const block of blocksIn(section.columns)) {
                if (block.type === 'image' && block.props.source === 'asset' && block.props.assetKey) keys.add(block.props.assetKey);
                if (block.type === 'signature' && block.props.source !== 'salesPerson' && block.props.assetKey) keys.add(block.props.assetKey);
            }
        }
    }
    return [...keys];
}

/**
 * A copy of the document with its uploaded images renamed (`rename[oldKey]` = new key; keys not listed stay). Used when
 * a template file is imported and one of its images has to take a new key in this CRM (CRM-429).
 */
export function renameDocumentAssetKeys(doc: PdfDocument, rename: Readonly<Record<string, string>>): PdfDocument {
    const to = (key: string) => (Object.hasOwn(rename, key) ? rename[key] : key);
    const copy = structuredClone(doc);
    if (copy.theme.logoAssetKey) copy.theme.logoAssetKey = to(copy.theme.logoAssetKey);
    if (copy.theme.sealAssetKey) copy.theme.sealAssetKey = to(copy.theme.sealAssetKey);
    if (copy.theme.letterhead) copy.theme.letterhead.assetKey = to(copy.theme.letterhead.assetKey);
    for (const band of ['header', 'body', 'footer'] as const) {
        for (const section of copy[band]) {
            for (const block of blocksIn(section.columns)) {
                if ((block.type === 'image' || block.type === 'signature') && block.props.assetKey) block.props.assetKey = to(block.props.assetKey);
            }
        }
    }
    return copy;
}

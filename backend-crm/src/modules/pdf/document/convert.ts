import { newId, newTableCell, newTableField, newTableItem, newTableText } from './defaults.js';
import { BORDER, MUTED } from './render.js';
import type { Block, BlockOf, TableCell, TableCellStyle, TablePart, TableRow } from './schema.js';

/**
 * "Turn into table" (Jira CRM-374): a Details list, Bank details or Totals block becomes a Table block printing the
 * same, which the admin can then change freely (undo brings the block back). It keeps the block's id, style and Hide
 * when empty. Rows that the block left out when empty (or zero) get the table row's "Hide this row"; the totals' GST
 * lines repeat over the `totals.taxRows` list. Looks are matched as the table can draw them: labels bold, a section
 * title as a heading row across the table.
 */

export const TABLE_CONVERTIBLE = ['detailsList', 'bankDetails', 'totals'] as const;
export type TableConvertible = (typeof TABLE_CONVERTIBLE)[number];

export const canTurnIntoTable = (block: Block): block is BlockOf<TableConvertible> => (TABLE_CONVERTIBLE as readonly string[]).includes(block.type);

type TableProps = BlockOf<'table'>['props'];

const withLabel = (part: TablePart, label: string): TablePart => ({ ...part, label }) as TablePart;
const cell = (parts: TablePart[], extra: Partial<TableCell> = {}): TableCell => ({ ...newTableCell(parts), ...extra });
const row = (cells: TableCell[], extra: Partial<TableRow> = {}): TableRow => ({ id: newId('r'), cells, ...extra });
const style = (value: TableCellStyle): TableCellStyle | undefined => {
    const kept = Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== false)) as TableCellStyle;
    return Object.keys(kept).length ? kept : undefined;
};

/** A two-column grid: labels on the left (in the label look), values on the right. */
function labelValueColumns(labelWidthPct: number, labelLook: TableCellStyle, valueLook: TableCellStyle): TableProps['columns'] {
    const label = style(labelLook);
    const value = style(valueLook);
    return [
        { id: newId('k'), widthPct: labelWidthPct, ...(label ? { style: label } : {}) },
        { id: newId('k'), ...(value ? { style: value } : {}) },
    ];
}

const baseProps = (columns: TableProps['columns'], bordered: boolean, padding: number): TableProps => ({
    columns,
    head: [],
    body: [],
    foot: [],
    borders: bordered ? 'grid' : 'none',
    borderColor: BORDER,
    zebra: false,
    fontSize: 0,
    cellPadding: padding,
    repeatHead: true,
});

/** A section title (Bank details) as a heading row spanning the table, in the title's colours. */
function titleRow(title: string, columnCount: number, colors: { titleColor?: string; titleBackground?: string }): TableRow {
    const first = cell([newTableText(title)], { ...(columnCount > 1 ? { colSpan: columnCount } : {}), style: style({ color: colors.titleColor ?? 'accent', background: colors.titleBackground, bold: true }) });
    return row([first, ...Array.from({ length: columnCount - 1 }, () => cell([]))]);
}

function detailsListTable(block: BlockOf<'detailsList'>): TableProps {
    const p = block.props;
    const props = baseProps(labelValueColumns(p.labelWidthPct, { color: p.labelColor ?? MUTED, bold: true }, { bold: p.valueBold }), p.bordered, p.bordered ? 1 : 0.5);
    props.body = p.rows.map((r) => row([cell([newTableText(r.label)]), cell([newTableField(r.path)])], r.hideIfEmpty ? { hideWhen: 'empty' } : {}));
    return props;
}

function bankDetailsTable(block: BlockOf<'bankDetails'>): TableProps {
    const p = block.props;
    const shown = p.rows.filter((r) => r.visible);
    if (p.accounts === 'default') {
        // The default account is the Company Bank fields; a row without a value is left out, as the block does.
        const props = baseProps(labelValueColumns(p.labelWidthPct, { color: p.labelColor ?? MUTED, bold: true }, { bold: p.valueBold }), p.bordered, p.bordered ? 1 : 0.5);
        if (p.title) props.head = [titleRow(p.title, 2, p)];
        props.body = shown.map((r) => row([cell([newTableText(r.label)]), cell([newTableField(`company.bank.${r.key}`)])], { hideWhen: 'empty' }));
        return props;
    }
    // Every active account: one row each, its details one under another ("Bank Name: …", labels in the label look), a line between accounts.
    const props = baseProps([{ id: newId('k') }], p.bordered, 1);
    if (!p.bordered) props.borders = 'rows';
    if (p.title) props.head = [titleRow(p.title, 1, p)];
    const parts = shown.map((r): TablePart => ({ ...newTableItem(r.key), label: `${r.label}: `, labelColor: p.labelColor ?? MUTED, labelBold: true, bold: p.valueBold }) as TablePart);
    props.body = [row([cell(parts)], { repeat: { list: 'company.bankAccounts' } })];
    return props;
}

/** Totals rows only GST-charging records print. */
const GST_TOTAL_ROWS: readonly string[] = ['taxes', 'totalTax'];

function totalsTable(block: BlockOf<'totals'>): TableProps {
    const p = block.props;
    // Labels print bold in the text colour, amounts on the right, as the totals do.
    const props = baseProps(labelValueColumns(p.labelWidthPct, { bold: true }, { align: 'right' }), p.bordered, 1);
    let taxLines = false;
    for (const total of p.rows.filter((r) => r.visible)) {
        if (total.key === 'taxes') {
            // "Add: IGST" (or CGST and SGST) over every rate: a row repeating over the totals' GST lines (none without GST).
            if (taxLines) continue;
            taxLines = true;
            const items = row([cell([newTableItem('label')]), cell([newTableItem('amount')])], { repeat: { list: 'totals.taxRows', ...(total.hideIfZero ? { onlyWith: 'amount' } : {}) } });
            props.body.push(items);
            continue;
        }
        const value = withLabel(newTableField(`totals.${total.key}Formatted`), total.key === 'totalDiscount' || total.key === 'lumpSumDiscount' ? '- ' : '');
        const grand = total.key === 'grandTotal';
        const look: TableCellStyle | undefined = grand
            ? style(p.highlightGrandTotal ? { background: p.grandTotalBackground ?? 'accent', color: p.grandTotalColor ?? '#ffffff', bold: true } : { bold: true })
            : undefined;
        // Without GST the GST total prints nothing: it is left out when zero.
        const hide = total.hideIfZero || GST_TOTAL_ROWS.includes(total.key) ? { hideWhen: 'zero' as const } : {};
        props.body.push(row([cell([newTableText(total.label)]), cell([value])], { ...hide, ...(look ? { style: look } : {}) }));
    }
    return props;
}

/** The Table block that prints what `block` prints: same id, style and Hide when empty. */
export function blockToTable(block: BlockOf<TableConvertible>): BlockOf<'table'> {
    const props = block.type === 'detailsList' ? detailsListTable(block) : block.type === 'bankDetails' ? bankDetailsTable(block) : totalsTable(block);
    // Bank details print nothing (not even the title) without an account: the table hides the same way.
    const hideIfEmpty = block.type === 'bankDetails' ? true : block.hideIfEmpty;
    // A JSON copy: the builder may pass an immer draft, which structuredClone can't copy.
    const blockStyle = JSON.parse(JSON.stringify(block.style)) as BlockOf<'table'>['style'];
    return { id: block.id, type: 'table', style: blockStyle, ...(hideIfEmpty !== undefined ? { hideIfEmpty } : {}), props };
}

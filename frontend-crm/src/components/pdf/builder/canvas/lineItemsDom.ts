import { cellPartPrints, type BlockOf, type LineItemsDrop } from '@/lib/pdf-document';

/**
 * The Line items table on the page is the renderer's HTML (Canvas → BlockView), so the builder finds columns, cells and
 * printed cell parts in the DOM: a column by its heading (`th[data-col]`) and position, a part as the cell's n-th
 * element child among the parts that print for that line item. Marks for the selected column and drop targets are CSS
 * classes on the cells, styled by BlockView (CRM-370).
 */

export const MARK = {
    /** The column being worked on. */
    focus: 'pdfb-col-focus',
    /** A column lands before / after this one. */
    before: 'pdfb-ins-before',
    after: 'pdfb-ins-after',
    /** A field lands in these cells. */
    into: 'pdfb-drop-into',
    /** What is being dragged. */
    source: 'pdfb-drag-source',
} as const;

const DROP_MARKS = [MARK.before, MARK.after, MARK.into];

type LineItemColumn = BlockOf<'lineItems'>['props']['columns'][number];

export const lineItemsTable = (root: Element | null): HTMLTableElement | null => root?.querySelector('table') ?? null;

const headings = (table: HTMLTableElement): HTMLTableCellElement[] => Array.from(table.querySelectorAll<HTMLTableCellElement>('thead th[data-col]'));

/** Every cell of the printed column at `index` (the "no line items" row spans the table and is left out). */
function columnCells(table: HTMLTableElement, index: number): HTMLTableCellElement[] {
    const count = headings(table).length;
    return Array.from(table.rows)
        .filter((row) => row.cells.length === count)
        .map((row) => row.cells[index])
        .filter((cell): cell is HTMLTableCellElement => Boolean(cell));
}

/** The key of the column a heading or body cell is in. */
export function columnKeyOf(table: HTMLTableElement, cell: Element | null): string | null {
    if (!(cell instanceof HTMLTableCellElement) || !table.contains(cell)) return null;
    const heads = headings(table);
    const row = cell.parentElement as HTMLTableRowElement | null;
    if (!row || row.cells.length !== heads.length) return null;
    return heads[cell.cellIndex]?.dataset.col ?? null;
}

export function markColumn(table: HTMLTableElement, key: string, mark: string): void {
    const index = headings(table).findIndex((th) => th.dataset.col === key);
    if (index >= 0) columnCells(table, index).forEach((cell) => cell.classList.add(mark));
}

export function clearMarks(table: HTMLTableElement, marks: readonly string[]): void {
    const selector = marks.map((m) => `.${m}`).join(',');
    table.querySelectorAll(selector).forEach((el) => el.classList.remove(...marks));
}

export function markDrop(table: HTMLTableElement, drop: LineItemsDrop | null): void {
    clearMarks(table, DROP_MARKS);
    if (!drop) return;
    if (drop.zone === 'column') markColumn(table, drop.key, drop.side === 'before' ? MARK.before : MARK.after);
    else markColumn(table, drop.key, MARK.into);
}

/** Room around the table where a drop still counts (px), so the first and last columns are easy to reach. */
const SLACK = 24;

/**
 * Where a drag at (x, y) would land: in the heading row, next to the nearer side of the heading under the pointer (a
 * column there); below it, in the cells of the column under the pointer.
 */
export function dropAt(table: HTMLTableElement, x: number, y: number): LineItemsDrop | null {
    const heads = headings(table);
    if (!heads.length) return null;
    const box = table.getBoundingClientRect();
    if (x < box.left - SLACK || x > box.right + SLACK || y < box.top - SLACK || y > box.bottom + SLACK) return null;
    const rects = heads.map((th) => th.getBoundingClientRect());
    let index = rects.findIndex((r) => x >= r.left && x <= r.right);
    if (index < 0) index = x < rects[0].left ? 0 : rects.length - 1;
    const key = heads[index].dataset.col ?? '';
    const headBottom = Math.max(...rects.map((r) => r.bottom));
    if (y <= headBottom) return { zone: 'column', key, side: x < rects[index].left + rects[index].width / 2 ? 'before' : 'after' };
    return { zone: 'cell', key };
}

/** The printed cell part an element is in: its column, its id, and its element. */
export function cellPartAt(
    table: HTMLTableElement,
    target: Element,
    columns: readonly LineItemColumn[],
    lineItems: readonly Record<string, unknown>[],
): { columnKey: string; partId: string; element: HTMLElement } | null {
    const cell = target.closest('td');
    if (!cell || !table.tBodies[0]?.contains(cell)) return null;
    let element: Element = target;
    while (element.parentElement && element.parentElement !== cell) element = element.parentElement;
    if (element.parentElement !== cell || !(element instanceof HTMLElement) || !['DIV', 'SPAN'].includes(element.tagName)) return null;
    const columnKey = columnKeyOf(table, cell);
    const column = columns.find((c) => c.key === columnKey);
    const item = lineItems[(cell.parentElement as HTMLTableRowElement).sectionRowIndex];
    if (!columnKey || !column?.parts || !item) return null;
    const printed = column.parts.filter((part) => cellPartPrints(item, part));
    const elements = Array.from(cell.children).filter((child) => child.tagName === 'DIV' || child.tagName === 'SPAN');
    const part = printed[elements.indexOf(element)];
    return part ? { columnKey, partId: part.id, element } : null;
}

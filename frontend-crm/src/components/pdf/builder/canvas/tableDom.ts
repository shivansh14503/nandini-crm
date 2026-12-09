import { TABLE_ZONES, tableCellPlaces, type BlockOf, type TableZone } from '@/lib/pdf-document';

/**
 * A Table block on the page is the renderer's HTML (Canvas → BlockView). In the builder its cells carry `data-cell`
 * (the cell's id) and its rows `data-row` (a repeating row prints once per item, all with the same id), which is how
 * the builder finds them (CRM-372). Positions are kept as fractions of the table, so they hold at any canvas zoom.
 */

export type TableProps = BlockOf<'table'>['props'];

/** Classes put on cells, styled by BlockView. */
export const TABLE_MARK = {
    /** The selected cell (every printed copy of it in a repeating row). */
    focus: 'pdfb-cell-focus',
} as const;

export const tableElement = (root: Element | null): HTMLTableElement | null => root?.querySelector('table') ?? null;

/** Every printed copy of a cell. */
export const cellElements = (table: HTMLTableElement, cellId: string): HTMLElement[] => Array.from(table.querySelectorAll<HTMLElement>(`[data-cell="${CSS.escape(cellId)}"]`));

/** The id of the cell an element is in, when it is in this table. */
export function cellIdAt(table: HTMLTableElement, target: EventTarget | null): string | null {
    if (!(target instanceof Element)) return null;
    const cell = target.closest<HTMLElement>('[data-cell]');
    return cell && table.contains(cell) ? (cell.dataset.cell ?? null) : null;
}

export function markCell(table: HTMLTableElement, cellId: string | null): void {
    table.querySelectorAll(`.${TABLE_MARK.focus}`).forEach((el) => el.classList.remove(TABLE_MARK.focus));
    if (cellId) cellElements(table, cellId).forEach((el) => el.classList.add(TABLE_MARK.focus));
}

/** A row of the template (all printed copies of a repeating row together), from the table's top, in fractions. */
export interface RowBand {
    zone: TableZone;
    row: number;
    top: number;
    bottom: number;
}

/** The table's place in its block and its column edges and rows, as fractions (0–1). */
export interface TableLayout {
    /** The table within the block's box. */
    box: { left: number; top: number; width: number; height: number };
    /** Column edges across the table: columns + 1 values from 0 to 1. */
    edges: number[];
    rows: RowBand[];
}

/**
 * Measures the table against the block's box. Column edges come from the cells (a cell's left is the edge before its
 * first column, its right the edge after its last); an edge no cell shows (merged across in every row) is placed
 * evenly between the known ones.
 */
export function measureTable(box: HTMLElement, table: HTMLTableElement, props: TableProps): TableLayout | null {
    const b = box.getBoundingClientRect();
    const t = table.getBoundingClientRect();
    if (!b.width || !b.height || !t.width || !t.height) return null;
    const places = tableCellPlaces(props);
    const count = props.columns.length;
    const sums = new Array<number>(count + 1).fill(0);
    const hits = new Array<number>(count + 1).fill(0);
    const add = (edge: number, x: number) => {
        sums[edge] += (x - t.left) / t.width;
        hits[edge] += 1;
    };
    table.querySelectorAll<HTMLElement>('[data-cell]').forEach((el) => {
        const place = places.get(el.dataset.cell ?? '');
        if (!place) return;
        const r = el.getBoundingClientRect();
        add(place.col, r.left);
        add(place.col + place.colSpan, r.right);
    });
    const edges = sums.map((sum, i) => (hits[i] ? sum / hits[i] : NaN));
    edges[0] = 0;
    edges[count] = 1;
    for (let i = 1; i < count; i++) {
        if (!Number.isNaN(edges[i])) continue;
        let next = i + 1;
        while (Number.isNaN(edges[next])) next++;
        edges[i] = edges[i - 1] + (edges[next] - edges[i - 1]) / (next - i + 1);
    }

    const rows: RowBand[] = [];
    for (const zone of TABLE_ZONES) {
        props[zone].forEach((row, index) => {
            const lines = Array.from(table.querySelectorAll<HTMLElement>(`tr[data-row="${CSS.escape(row.id)}"]`));
            if (!lines.length) return;
            const top = Math.min(...lines.map((l) => l.getBoundingClientRect().top));
            const bottom = Math.max(...lines.map((l) => l.getBoundingClientRect().bottom));
            rows.push({ zone, row: index, top: (top - t.top) / t.height, bottom: (bottom - t.top) / t.height });
        });
    }
    return { box: { left: (t.left - b.left) / b.width, top: (t.top - b.top) / b.height, width: t.width / b.width, height: t.height / b.height }, edges, rows };
}

/** Where a dragged column would go: the edge nearest the pointer (0 = before the first column … columns = after the last). */
export function columnEdgeAt(table: HTMLTableElement, layout: TableLayout, clientX: number): number {
    const t = table.getBoundingClientRect();
    const x = (clientX - t.left) / t.width;
    let best = 0;
    layout.edges.forEach((edge, i) => {
        if (Math.abs(edge - x) < Math.abs(layout.edges[best] - x)) best = i;
    });
    return best;
}

/** Where a dragged row would go: before or after the row under the pointer (the nearer half). */
export function rowSlotAt(table: HTMLTableElement, layout: TableLayout, clientY: number): { zone: TableZone; index: number; y: number } | null {
    if (!layout.rows.length) return null;
    const t = table.getBoundingClientRect();
    const y = (clientY - t.top) / t.height;
    const band = layout.rows.find((r) => y >= r.top && y <= r.bottom) ?? (y < layout.rows[0].top ? layout.rows[0] : layout.rows[layout.rows.length - 1]);
    const before = y < (band.top + band.bottom) / 2;
    return { zone: band.zone, index: before ? band.row : band.row + 1, y: before ? band.top : band.bottom };
}

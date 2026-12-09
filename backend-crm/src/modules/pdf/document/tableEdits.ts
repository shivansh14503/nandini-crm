import { newId, newTableCell, newTableRow } from './defaults.js';
import { MAX_CELL_PARTS } from './lineItemEdits.js';
import { TABLE_LIMITS, TABLE_ZONES, tableIssues, type TableCell, type TableGridProps, type TablePart, type TableRowRepeat, type TableZone } from './schema.js';

/**
 * Edits of a Table block's grid made on the builder's page (Jira CRM-372): rows and columns added, removed and moved,
 * cells merged and split, column widths, a cell's text, which row repeats over a list (CRM-373). Pure and in place on the props, so the builder runs them on a
 * copy (to learn whether they apply and what to select) and the tests on plain objects. Every edit leaves a sound grid
 * (`tableIssues` empty) or changes nothing and says why.
 */

/** A cell's place: its part of the table, its row in that part and its column. */
export interface TableCellPlace {
    zone: TableZone;
    row: number;
    col: number;
    colSpan: number;
    rowSpan: number;
}

export type TableEdit =
    | { kind: 'insertRow'; zone: TableZone; at: number; col?: number }
    | { kind: 'deleteRow'; zone: TableZone; row: number; col?: number }
    | { kind: 'insertColumn'; at: number; row?: { zone: TableZone; row: number } }
    | { kind: 'deleteColumn'; col: number; row?: { zone: TableZone; row: number } }
    /** `to` = the row's index in `toZone` once moved. */
    | { kind: 'moveRow'; zone: TableZone; row: number; toZone: TableZone; to: number }
    /** `to` = the column's index once moved. */
    | { kind: 'moveColumn'; col: number; to: number }
    | { kind: 'merge'; cellId: string; direction: 'right' | 'down' }
    | { kind: 'split'; cellId: string }
    /** Every column's width in percent of the table (rounded to 0.5, 2–95). */
    | { kind: 'columnWidths'; widths: number[] }
    /** A cell of fixed text only (or empty) gets this text: one text part, keeping the first one's look. */
    | { kind: 'text'; cellId: string; text: string }
    /** Empties a cell (its fields, text and look). */
    | { kind: 'clear'; cellId: string }
    /** A body row repeats over a list (`null` = prints once). Only one row repeats. */
    | { kind: 'repeat'; zone: TableZone; row: number; repeat: TableRowRepeat | null };

export interface TableEditResult {
    /** False when the edit changed nothing. */
    changed: boolean;
    /** Why it changed nothing, when the user should be told. */
    message?: string;
    /** The cell to select afterwards. */
    focusCellId?: string;
}

const ZONE_NAMES: Record<TableZone, string> = { head: 'heading', body: 'body', foot: 'footer' };
const MAX_TEXT = 1000;

/** How far a cell reaches: body rows never merge down. */
const spanOf = (zone: TableZone, cell: TableCell) => ({ colSpan: cell.colSpan ?? 1, rowSpan: zone === 'body' ? 1 : (cell.rowSpan ?? 1) });

/** For every slot of a zone, the [row, col] of the cell that prints there (itself, or the merged cell covering it). */
function owners(props: TableGridProps, zone: TableZone): [number, number][][] {
    const rows = props[zone];
    const count = props.columns.length;
    const grid: ([number, number] | null)[][] = rows.map(() => new Array<[number, number] | null>(count).fill(null));
    rows.forEach((row, r) =>
        row.cells.slice(0, count).forEach((cell, c) => {
            if (grid[r][c]) return;
            const { colSpan, rowSpan } = spanOf(zone, cell);
            for (let rr = r; rr < Math.min(r + rowSpan, rows.length); rr++) {
                for (let cc = c; cc < Math.min(c + colSpan, count); cc++) grid[rr][cc] ??= [r, c];
            }
        }),
    );
    return grid.map((line, r) => line.map((owner, c) => owner ?? [r, c]));
}

/** Where every printed cell of the table is, by cell id (covered cells are left out). */
export function tableCellPlaces(props: TableGridProps): Map<string, TableCellPlace> {
    const places = new Map<string, TableCellPlace>();
    for (const zone of TABLE_ZONES) {
        const grid = owners(props, zone);
        props[zone].forEach((row, r) =>
            row.cells.slice(0, props.columns.length).forEach((cell, c) => {
                if (grid[r][c][0] !== r || grid[r][c][1] !== c) return;
                const { colSpan, rowSpan } = spanOf(zone, cell);
                places.set(cell.id, { zone, row: r, col: c, colSpan: Math.min(colSpan, props.columns.length - c), rowSpan: Math.min(rowSpan, props[zone].length - r) });
            }),
        );
    }
    return places;
}

/** The printed cell at a slot (the merged cell covering it, if any). */
function cellAt(props: TableGridProps, zone: TableZone, row: number, col: number): TableCell | null {
    const rows = props[zone];
    if (row < 0 || row >= rows.length || col < 0 || col >= props.columns.length) return null;
    const [r, c] = owners(props, zone)[row][col];
    return rows[r]?.cells[c] ?? null;
}

/**
 * The printed cell next to a cell (arrow keys on the page): left / right within its rows, up / down across the
 * heading, body and footer. Null at the table's edge.
 */
export function tableCellNeighbour(props: TableGridProps, cellId: string, direction: 'left' | 'right' | 'up' | 'down'): string | null {
    const place = tableCellPlaces(props).get(cellId);
    if (!place) return null;
    if (direction === 'left' || direction === 'right') {
        const col = direction === 'left' ? place.col - 1 : place.col + place.colSpan;
        return cellAt(props, place.zone, place.row, col)?.id ?? null;
    }
    // Rows top to bottom across the three parts.
    const lines = TABLE_ZONES.flatMap((zone) => props[zone].map((_, row) => ({ zone, row })));
    const index = lines.findIndex((l) => l.zone === place.zone && l.row === place.row);
    const next = direction === 'up' ? lines[index - 1] : lines[index + place.rowSpan];
    return next ? (cellAt(props, next.zone, next.row, place.col)?.id ?? null) : null;
}

/** When every column has a width, they add up to 100 again (a share of the rest otherwise). */
function balanceWidths(props: TableGridProps): void {
    const widths = props.columns.map((c) => c.widthPct);
    if (widths.some((w) => w === undefined)) return;
    const total = widths.reduce<number>((t, w) => t + (w ?? 0), 0);
    if (!total) return;
    props.columns.forEach((c) => (c.widthPct = clampWidth(((c.widthPct ?? 0) / total) * 100)));
}

const clampWidth = (pct: number): number => Math.min(95, Math.max(2, Math.round(pct * 2) / 2));

const totalRows = (props: TableGridProps) => props.head.length + props.body.length + props.foot.length;

/** The id of the printed cell at a slot after an edit, to keep the selection near where it was. */
const focusAt = (props: TableGridProps, zone: TableZone, row: number, col: number): string | undefined => {
    const rows = props[zone];
    if (!rows.length) return undefined;
    return cellAt(props, zone, Math.min(Math.max(row, 0), rows.length - 1), Math.min(Math.max(col, 0), props.columns.length - 1))?.id;
};

function insertRow(props: TableGridProps, zone: TableZone, at: number, col: number): TableEditResult {
    const rows = props[zone];
    if (rows.length >= TABLE_LIMITS[zone]) return { changed: false, message: `The table's ${ZONE_NAMES[zone]} has at most ${TABLE_LIMITS[zone]} rows.` };
    const index = Math.min(Math.max(at, 0), rows.length);
    // A cell merged down across the new row's place reaches over it too.
    if (zone !== 'body') {
        rows.forEach((row, r) =>
            row.cells.forEach((cell) => {
                if (r < index && r + (cell.rowSpan ?? 1) > index) cell.rowSpan = (cell.rowSpan ?? 1) + 1;
            }),
        );
    }
    const row = newTableRow(props.columns.length);
    rows.splice(index, 0, row);
    return { changed: true, focusCellId: focusAt(props, zone, index, col) };
}

function deleteRow(props: TableGridProps, zone: TableZone, index: number, col: number): TableEditResult {
    const rows = props[zone];
    if (!rows[index]) return { changed: false };
    if (totalRows(props) === 1) return { changed: false, message: 'A table needs at least one row.' };
    if (zone !== 'body') {
        rows.forEach((row, r) =>
            row.cells.forEach((cell, c) => {
                const span = cell.rowSpan ?? 1;
                if (r < index && r + span > index) cell.rowSpan = span - 1 > 1 ? span - 1 : undefined;
                // A cell merged down from this row carries on from the next row.
                if (r === index && span > 1 && rows[index + 1]) rows[index + 1].cells[c] = { ...cell, rowSpan: span - 1 > 1 ? span - 1 : undefined };
            }),
        );
    }
    rows.splice(index, 1);
    if (rows.length) return { changed: true, focusCellId: focusAt(props, zone, Math.min(index, rows.length - 1), col) };
    const other = TABLE_ZONES.find((z) => props[z].length) ?? 'body';
    return { changed: true, focusCellId: focusAt(props, other, zone === 'head' ? 0 : props[other].length - 1, col) };
}

function insertColumn(props: TableGridProps, at: number, focusRow?: { zone: TableZone; row: number }): TableEditResult {
    if (props.columns.length >= TABLE_LIMITS.columns) return { changed: false, message: `A table has at most ${TABLE_LIMITS.columns} columns.` };
    const index = Math.min(Math.max(at, 0), props.columns.length);
    const allSized = props.columns.every((c) => c.widthPct !== undefined);
    const share = 100 / (props.columns.length + 1);
    if (allSized) props.columns.forEach((c) => (c.widthPct = (c.widthPct ?? 0) * (1 - share / 100)));
    props.columns.splice(index, 0, { id: newId('k'), ...(allSized ? { widthPct: share } : {}) });
    if (allSized) balanceWidths(props);
    for (const zone of TABLE_ZONES) {
        for (const row of props[zone]) {
            // A cell merged across the new column's place reaches over it too.
            row.cells.forEach((cell, c) => {
                if (c < index && c + (cell.colSpan ?? 1) > index) cell.colSpan = (cell.colSpan ?? 1) + 1;
            });
            row.cells.splice(index, 0, newTableCell());
        }
    }
    return { changed: true, focusCellId: focusRow ? focusAt(props, focusRow.zone, focusRow.row, index) : undefined };
}

function deleteColumn(props: TableGridProps, index: number, focusRow?: { zone: TableZone; row: number }): TableEditResult {
    if (!props.columns[index]) return { changed: false };
    if (props.columns.length === 1) return { changed: false, message: 'A table needs at least one column.' };
    for (const zone of TABLE_ZONES) {
        for (const row of props[zone]) {
            row.cells.forEach((cell, c) => {
                const span = cell.colSpan ?? 1;
                if (c < index && c + span > index) cell.colSpan = span - 1 > 1 ? span - 1 : undefined;
                // A cell merged across from this column carries on from the next one.
                if (c === index && span > 1 && row.cells[index + 1]) row.cells[index + 1] = { ...cell, colSpan: span - 1 > 1 ? span - 1 : undefined };
            });
            row.cells.splice(index, 1);
        }
    }
    props.columns.splice(index, 1);
    balanceWidths(props);
    return { changed: true, focusCellId: focusRow ? focusAt(props, focusRow.zone, focusRow.row, Math.min(index, props.columns.length - 1)) : undefined };
}

function moveColumn(props: TableGridProps, from: number, to: number): TableEditResult {
    const count = props.columns.length;
    if (!props.columns[from] || to < 0 || to >= count || to === from) return { changed: false };
    for (const zone of TABLE_ZONES) {
        const grid = owners(props, zone);
        for (let r = 0; r < props[zone].length; r++) {
            const [or, oc] = grid[r][from];
            if ((props[zone][or].cells[oc].colSpan ?? 1) > 1) return { changed: false, message: 'Split the merged cells in this column before moving it.' };
        }
    }
    // Without the column, the place it goes to must not be inside a merged cell.
    for (const zone of TABLE_ZONES) {
        for (const row of props[zone]) {
            const rest = row.cells.filter((_, c) => c !== from);
            let start = 0;
            for (const cell of rest) {
                const span = cell.colSpan ?? 1;
                if (start < to && start + span > to) return { changed: false, message: "A column can't be moved into merged cells." };
                start += 1;
            }
        }
    }
    const [column] = props.columns.splice(from, 1);
    props.columns.splice(to, 0, column);
    for (const zone of TABLE_ZONES) {
        for (const row of props[zone]) {
            const [cell] = row.cells.splice(from, 1);
            row.cells.splice(to, 0, cell);
        }
    }
    return { changed: true };
}

function moveRow(props: TableGridProps, zone: TableZone, from: number, toZone: TableZone, to: number): TableEditResult {
    const rows = props[zone];
    const row = rows[from];
    if (!row) return { changed: false };
    const target = props[toZone];
    const max = zone === toZone ? rows.length - 1 : target.length;
    const index = Math.min(Math.max(to, 0), max);
    if (zone === toZone && index === from) return { changed: false };
    if (zone !== toZone && target.length >= TABLE_LIMITS[toZone]) return { changed: false, message: `The table's ${ZONE_NAMES[toZone]} has at most ${TABLE_LIMITS[toZone]} rows.` };
    if (row.repeat && toZone !== 'body') return { changed: false, message: 'A row that repeats over a list stays in the body: turn its Repeat off first.' };
    if (zone !== 'body') {
        const grid = owners(props, zone);
        for (let c = 0; c < props.columns.length; c++) {
            const [or, oc] = grid[from][c];
            if ((rows[or].cells[oc].rowSpan ?? 1) > 1) return { changed: false, message: 'Split the merged cells in this row before moving it.' };
        }
    }
    if (toZone !== 'body') {
        const rest = toZone === zone ? target.filter((_, r) => r !== from) : target;
        const crosses = rest.some((line, r) => line.cells.some((cell) => r < index && r + (cell.rowSpan ?? 1) > index));
        if (crosses) return { changed: false, message: "A row can't be moved into merged cells." };
    }
    rows.splice(from, 1);
    target.splice(index, 0, row);
    return { changed: true };
}

function merge(props: TableGridProps, cellId: string, direction: 'right' | 'down'): TableEditResult {
    const place = tableCellPlaces(props).get(cellId);
    if (!place) return { changed: false };
    const rows = props[place.zone];
    const cell = rows[place.row].cells[place.col];
    let row = place.row;
    let col = place.col;
    if (direction === 'right') {
        col = place.col + place.colSpan;
        if (col >= props.columns.length) return { changed: false, message: "There's no cell to the right to merge with." };
    } else {
        if (place.zone === 'body') return { changed: false, message: 'Cells can be merged down in heading and footer rows only.' };
        row = place.row + place.rowSpan;
        if (row >= rows.length) return { changed: false, message: `There's no cell below it in the table's ${ZONE_NAMES[place.zone]} to merge with.` };
    }
    const [or, oc] = owners(props, place.zone)[row][col];
    if (or !== row || oc !== col) return { changed: false, message: 'That cell is part of another merged cell: split it first.' };
    const other = rows[row].cells[col];
    const span = spanOf(place.zone, other);
    if (direction === 'right' && span.rowSpan !== place.rowSpan) return { changed: false, message: "Cells of different heights can't be merged." };
    if (direction === 'down' && span.colSpan !== place.colSpan) return { changed: false, message: "Cells of different widths can't be merged." };
    if (cell.parts.length + other.parts.length > MAX_CELL_PARTS) return { changed: false, message: `A cell holds at most ${MAX_CELL_PARTS} fields and texts.` };
    cell.parts.push(...other.parts);
    if (direction === 'right') cell.colSpan = place.colSpan + span.colSpan;
    else cell.rowSpan = place.rowSpan + span.rowSpan;
    rows[row].cells[col] = { id: other.id, parts: [] };
    return { changed: true, focusCellId: cell.id };
}

function split(props: TableGridProps, cellId: string): TableEditResult {
    const place = tableCellPlaces(props).get(cellId);
    if (!place) return { changed: false };
    if (place.colSpan === 1 && place.rowSpan === 1) return { changed: false, message: "This cell isn't merged." };
    const cell = props[place.zone][place.row].cells[place.col];
    delete cell.colSpan;
    delete cell.rowSpan;
    return { changed: true, focusCellId: cell.id };
}

function findCell(props: TableGridProps, cellId: string): TableCell | null {
    for (const zone of TABLE_ZONES) {
        for (const row of props[zone]) {
            const cell = row.cells.find((c) => c.id === cellId);
            if (cell) return cell;
        }
    }
    return null;
}

/** True when a cell holds only fixed text (or nothing), so its text can be typed on the page. */
export const tableCellIsText = (cell: TableCell): boolean => cell.parts.every((part) => part.kind === 'text');

function setText(props: TableGridProps, cellId: string, value: string): TableEditResult {
    const cell = findCell(props, cellId);
    if (!cell) return { changed: false };
    if (!tableCellIsText(cell)) return { changed: false, message: 'This cell prints fields: change it in the panel.' };
    const text = value.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '').slice(0, MAX_TEXT);
    const current = cell.parts.map((p) => (p.kind === 'text' ? p.text : '')).join('\n');
    if (text === current) return { changed: false };
    const first = cell.parts[0] as Extract<TablePart, { kind: 'text' }> | undefined;
    cell.parts = text.trim() ? [{ ...(first ?? { id: newId('p'), placement: 'below', sizePct: 100, bold: false, italic: false }), kind: 'text', text }] : [];
    return { changed: true, focusCellId: cell.id };
}

function clear(props: TableGridProps, cellId: string): TableEditResult {
    const cell = findCell(props, cellId);
    if (!cell || (!cell.parts.length && !cell.style)) return { changed: false };
    cell.parts = [];
    delete cell.style;
    return { changed: true, focusCellId: cell.id };
}

function columnWidths(props: TableGridProps, widths: readonly number[]): TableEditResult {
    if (widths.length !== props.columns.length || widths.some((w) => !Number.isFinite(w))) return { changed: false };
    const next = widths.map(clampWidth);
    if (next.every((w, i) => props.columns[i].widthPct === w)) return { changed: false };
    props.columns.forEach((c, i) => (c.widthPct = next[i]));
    return { changed: true };
}

function setRepeat(props: TableGridProps, zone: TableZone, index: number, repeat: TableRowRepeat | null): TableEditResult {
    const row = props[zone][index];
    if (!row) return { changed: false };
    if (!repeat) {
        if (!row.repeat) return { changed: false };
        if (row.cells.some((cell) => cell.parts.some((part) => part.kind === 'item'))) {
            return { changed: false, message: 'This row prints fields of the list: remove them before it stops repeating.' };
        }
        const sums = TABLE_ZONES.some((z) => props[z].some((line) => line.cells.some((cell) => cell.parts.some((part) => part.kind === 'aggregate'))));
        if (sums) return { changed: false, message: "The table adds up this row's entries: remove its sums before the row stops repeating." };
        delete row.repeat;
        return { changed: true };
    }
    if (zone !== 'body') return { changed: false, message: 'Only a body row can repeat over a list: move it to the body first.' };
    if (props.body.some((line, r) => r !== index && line.repeat)) return { changed: false, message: 'Only one row of a table can repeat over a list.' };
    const next = Object.fromEntries(Object.entries(repeat).filter(([, v]) => v !== undefined && v !== '')) as TableRowRepeat;
    if (JSON.stringify(next) === JSON.stringify(row.repeat)) return { changed: false };
    row.repeat = next;
    delete row.hideWhen;
    return { changed: true };
}

function run(props: TableGridProps, edit: TableEdit): TableEditResult {
    switch (edit.kind) {
        case 'insertRow':
            return insertRow(props, edit.zone, edit.at, edit.col ?? 0);
        case 'deleteRow':
            return deleteRow(props, edit.zone, edit.row, edit.col ?? 0);
        case 'insertColumn':
            return insertColumn(props, edit.at, edit.row);
        case 'deleteColumn':
            return deleteColumn(props, edit.col, edit.row);
        case 'moveRow':
            return moveRow(props, edit.zone, edit.row, edit.toZone, edit.to);
        case 'moveColumn':
            return moveColumn(props, edit.col, edit.to);
        case 'merge':
            return merge(props, edit.cellId, edit.direction);
        case 'split':
            return split(props, edit.cellId);
        case 'columnWidths':
            return columnWidths(props, edit.widths);
        case 'text':
            return setText(props, edit.cellId, edit.text);
        case 'clear':
            return clear(props, edit.cellId);
        case 'repeat':
            return setRepeat(props, edit.zone, edit.row, edit.repeat);
    }
}

/**
 * Applies an edit to a table's props in place. When the grid it leaves isn't sound (a sum left without a repeating row,
 * a repeating row moved into the heading…) the result says why, and the caller must drop these props: run it on a copy.
 */
export function editTable(props: TableGridProps, edit: TableEdit): TableEditResult {
    const result = run(props, edit);
    if (!result.changed) return result;
    const issue = tableIssues(props)[0];
    return issue ? { changed: false, message: issue } : result;
}


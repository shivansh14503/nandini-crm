import { lineItemColumnFrom, newId, type LineItemColumnInfo } from './defaults.js';
import { MUTED } from './render.js';
import type { BlockOf, CellPart } from './schema.js';

/**
 * Edits of a Line items block's columns made by dragging on the builder's page (Jira CRM-370). Pure and in place, so the
 * builder runs them inside its immer edits and the tests run them on plain arrays.
 */

type LineItemColumn = BlockOf<'lineItems'>['props']['columns'][number];

/** Most fields one cell prints besides its own (the schema's limit). */
export const MAX_CELL_PARTS = 8;

/** A new cell part: secondary information under the column's value, muted and a little smaller. */
export const newCellPart = (key: string, label = ''): CellPart => ({ id: newId('p'), key, label, placement: 'below', color: MUTED, sizePct: 90, bold: false, italic: false });

/** What is dragged onto a Line items table: a field from the panel, a column by its heading, or a field printed in a column's cells. */
export type LineItemsDragItem = { kind: 'field'; key: string } | { kind: 'column'; key: string } | { kind: 'part'; columnKey: string; partId: string };

/** Where it lands: next to a column's heading (it becomes a column there), or on a column's cells (it prints in them). */
export type LineItemsDrop = { zone: 'column'; key: string; side: 'before' | 'after' } | { zone: 'cell'; key: string };

export interface LineItemsDropResult {
    /** False when the drop changed nothing. */
    changed: boolean;
    /** Why it changed nothing, when the user should be told. */
    message?: string;
    /** The column to show as selected afterwards. */
    focusKey?: string;
}

const partLabelFor = (columnLabel: string): string => (columnLabel.trim() ? `${columnLabel.trim().slice(0, 38)}: ` : '');

/**
 * Applies a drop to the columns:
 * - next to a heading: a field or a cell's field becomes a column there (an existing column of that field moves there
 *   and is shown); a column moves there;
 * - on a column's cells: a field is added to them, a cell's field moves to them (keeping its look), and a column is
 *   folded into them (its heading becomes the field's label, its own fields come along) and leaves the table.
 */
export function dropOnLineItems(columns: LineItemColumn[], item: LineItemsDragItem, drop: LineItemsDrop, registry: readonly LineItemColumnInfo[]): LineItemsDropResult {
    const indexOf = (key: string) => columns.findIndex((c) => c.key === key);
    if (indexOf(drop.key) < 0) return { changed: false };
    const nameOf = (key: string) => registry.find((c) => c.key === key)?.label ?? key;

    let part: CellPart | null = null;
    if (item.kind === 'part') {
        part = columns[indexOf(item.columnKey)]?.parts?.find((p) => p.id === item.partId) ?? null;
        if (!part) return { changed: false };
    }
    const takePart = () => {
        if (item.kind !== 'part') return;
        const from = columns[indexOf(item.columnKey)];
        const rest = (from.parts ?? []).filter((p) => p.id !== item.partId);
        if (rest.length) from.parts = rest;
        else delete from.parts;
    };
    const key = part ? part.key : (item as { key: string }).key;

    if (drop.zone === 'column') {
        if (item.kind === 'column' && item.key === drop.key) return { changed: false };
        const existing = indexOf(key);
        let column: LineItemColumn;
        if (existing >= 0) {
            [column] = columns.splice(existing, 1);
            column.visible = true;
        } else {
            const definition = registry.find((c) => c.key === key);
            if (!definition) return { changed: false, message: `${nameOf(key)} is not a line-item field any more, so it can't become a column.` };
            column = { ...lineItemColumnFrom(definition), visible: true };
        }
        const at = indexOf(drop.key);
        // The target column is the moved one when a field lands next to its own column: it goes back where it was.
        columns.splice(at < 0 ? Math.min(existing, columns.length) : drop.side === 'after' ? at + 1 : at, 0, column);
        takePart();
        return { changed: true, focusKey: key };
    }

    const target = columns[indexOf(drop.key)];
    if ((item.kind === 'column' && item.key === drop.key) || (item.kind === 'part' && item.columnKey === drop.key)) return { changed: false };
    const inTarget = (k: string) => target.key === k || Boolean(target.parts?.some((p) => p.key === k));
    if (inTarget(key)) return { changed: false, message: `${nameOf(key)} is already in the ${target.label || nameOf(target.key)} column.` };
    const room = MAX_CELL_PARTS - (target.parts?.length ?? 0);
    const full = { changed: false, message: `A cell holds up to ${MAX_CELL_PARTS} more fields. Remove one from the ${target.label || nameOf(target.key)} column first.` };

    if (item.kind === 'column') {
        const column = columns[indexOf(item.key)];
        const moved = [newCellPart(column.key, partLabelFor(column.label)), ...(column.parts ?? []).filter((p) => !inTarget(p.key))];
        if (moved.length > room) return full;
        target.parts = [...(target.parts ?? []), ...moved];
        columns.splice(indexOf(item.key), 1);
        return { changed: true, focusKey: target.key };
    }
    if (room < 1) return full;
    if (part) {
        const moved = part;
        takePart();
        target.parts = [...(target.parts ?? []), moved];
    } else {
        target.parts = [...(target.parts ?? []), newCellPart(key)];
    }
    return { changed: true, focusKey: target.key };
}

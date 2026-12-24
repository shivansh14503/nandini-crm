import type { Widget, WidgetSize } from '@/types/dashboard.types';

/**
 * How the widgets of a board stand: one after the other, row by row, and under each other where one says so (`under`). A
 * widget with the ones under it is a cell of the grid, as wide as its first one. Pure.
 */

type Placed = Pick<Widget, 'id' | 'size' | 'under'>;

/** A place in the grid: one widget, or a column of them. */
export interface Cell<W extends Placed = Placed> {
    /** The id of its first widget. */
    id: string;
    size: WidgetSize;
    widgets: W[];
}

export function cellsOf<W extends Placed>(widgets: readonly W[]): Cell<W>[] {
    const cells: Cell<W>[] = [];
    for (const widget of widgets) {
        const above = widget.under ? cells.at(-1) : undefined;
        if (above) above.widgets.push(widget);
        else cells.push({ id: widget.id, size: widget.size, widgets: [widget] });
    }
    return cells;
}

/** The same widgets with nothing left over from a move: the first one stands under nobody, and those under one are as wide as it is. */
const settled = <W extends Placed>(widgets: readonly W[]): W[] =>
    cellsOf(widgets).flatMap(({ size, widgets: held }) => held.map((widget, i) => (widget.under === i > 0 && widget.size === size ? widget : { ...widget, under: i > 0, size })));

/** The widgets without one; what stood under it takes its place. */
export function without<W extends Placed>(widgets: readonly W[], id: string): W[] {
    const led = takenFrom(widgets, id)?.led;
    // The first of a column goes: the one under it leads the column from now on.
    return settled(widgets.filter((widget) => widget.id !== id).map((widget) => (widget.id === led ? { ...widget, under: false } : widget)));
}

/** A place a widget can take among the others: before the one at `at` (or at the end) in the grid, or under the one before that. */
export interface Slot {
    at: number;
    under: boolean;
}

/** Every place among `others`, in reading order. Under a widget as wide as the page there is none: that is the next row. */
export function slotsOf(others: readonly Placed[]): Slot[] {
    const slots: Slot[] = [];
    let at = 0;
    for (const { size, widgets } of cellsOf(others)) {
        slots.push({ at, under: false });
        for (let i = 1; i <= widgets.length; i += 1) if (size !== 'large') slots.push({ at: at + i, under: true });
        at += widgets.length;
    }
    return [...slots, { at, under: false }];
}

export const sameSlot = (a: Slot, b: Slot) => a.at === b.at && a.under === b.under;

/** Where a widget stands among the others. */
export function slotOf(widgets: readonly Placed[], id: string): Slot {
    const at = widgets.findIndex((widget) => widget.id === id);
    return { at, under: at > 0 && widgets[at].under };
}

/** Puts a widget at a place among the others. */
export const put = <W extends Placed>(others: readonly W[], widget: W, { at, under }: Slot): W[] => settled([...others.slice(0, at), { ...widget, under }, ...others.slice(at)]);

/** One more widget at a place among the others; the same list when it is there already. */
export const withOne = <W extends Placed>(widgets: readonly W[], widget: W, slotIn: (widgets: readonly W[]) => Slot): readonly W[] =>
    widgets.some(({ id }) => id === widget.id) ? widgets : put(widgets, widget, slotIn(widgets));

/** After all the others. */
export const atEnd = (widgets: readonly Placed[]): Slot => ({ at: widgets.length, under: false });

/** Where a copy of a widget goes: beside it where its row has room for one more as wide, else right under it, so that no row breaks open. One as wide as the page gets the next row. */
export function besideOf(widgets: readonly Placed[], id: string): Slot {
    const cells = cellsOf(widgets);
    const index = cells.findIndex(({ widgets: held }) => held.some((widget) => widget.id === id));
    if (index < 0) return atEnd(widgets);
    const cell = cells[index];
    const taken = rowsOf(cells).find((row) => row.includes(cell))!.reduce((sum, { size }) => sum + SPAN[size], 0);
    if (cell.size !== 'large' && taken + SPAN[cell.size] > COLUMNS) return { at: widgets.findIndex((widget) => widget.id === id) + 1, under: true };
    return { at: cells.slice(0, index + 1).reduce((sum, { widgets: held }) => sum + held.length, 0), under: false };
}

/** What is needed to put a widget back that was taken off: where it stood, and what had stood under it. */
export interface Taken<W extends Placed> {
    widget: W;
    at: number;
    led: string | null;
}
export function takenFrom<W extends Placed>(widgets: readonly W[], id: string): Taken<W> | null {
    const at = widgets.findIndex((widget) => widget.id === id);
    if (at < 0) return null;
    const next = widgets[at + 1];
    return { widget: widgets[at], at, led: next?.under && !widgets[at].under ? next.id : null };
}
/** Puts it back; one that is there already stays where it is. */
export const putBack = <W extends Placed>(widgets: readonly W[], { widget, at, led }: Taken<W>): readonly W[] =>
    widgets.some(({ id }) => id === widget.id)
        ? widgets
        : settled([...widgets.slice(0, at), widget, ...widgets.slice(at)].map((other) => (other.id === led ? { ...other, under: true } : other)));

/** Gives a widget another width, and with it the whole column it stands in. */
export function resize<W extends Placed>(widgets: readonly W[], id: string, size: WidgetSize): W[] {
    const cell = cellsOf(widgets).find(({ widgets: held }) => held.some((widget) => widget.id === id));
    return widgets.map((widget) => (cell?.widgets.includes(widget) ? { ...widget, size } : widget));
}

// ── Rows ─────────────────────────────────────────────────────────────────────

const COLUMNS = 12;
/** Columns of the twelve a widget takes on a wide screen. */
export const SPAN: Readonly<Record<WidgetSize, number>> = { small: 4, medium: 6, wide: 8, large: 12 };

/** The cells row by row: a cell that doesn't fit beside the ones before it starts the next row. */
export function rowsOf<C extends Pick<Cell, 'size'>>(cells: readonly C[]): C[][] {
    const rows: C[][] = [];
    let taken = COLUMNS;
    for (const cell of cells) {
        if (taken + SPAN[cell.size] > COLUMNS) {
            rows.push([]);
            taken = 0;
        }
        rows.at(-1)!.push(cell);
        taken += SPAN[cell.size];
    }
    return rows;
}

/**
 * The widgets that are left when some can't be shown at all, each row as full as it was: what those left open goes to the
 * others for good.
 */
export function keepOnly<W extends Placed>(widgets: readonly W[], shows: (widget: W) => boolean): W[] {
    const sizes = Object.entries(SPAN) as [WidgetSize, number][];
    return rowsOf(cellsOf(widgets)).flatMap((row) => {
        const shares = shareRow(row, (cell) => cell.widgets.some(shows));
        return row.flatMap((cell, i) => {
            const size = sizes.find(([, span]) => span === shares[i])?.[0] ?? cell.size;
            return cell.widgets.filter(shows).map((widget, j) => (widget.size === size && widget.under === j > 0 ? widget : { ...widget, size, under: j > 0 }));
        });
    });
}

/**
 * Where cards of a column have little or nothing to show (`shows` false), a longer column beside it would end far below it:
 * the last cards of that one get rows of their own then, as wide as the page.
 */
export function evened<W extends Placed>(widgets: readonly W[], shows: (widget: W) => boolean): W[] {
    return rowsOf(cellsOf(widgets)).flatMap((row) => {
        const there = row.map(({ widgets: held }) => held.filter(shows));
        const short = Math.min(...row.flatMap(({ widgets: held }, i) => (there[i].length > 0 && there[i].length < held.length ? [there[i].length] : [])));
        const leaving = there.flatMap((held) => held.slice(Math.min(short, held.length)));
        return [...row.flatMap(({ widgets: held }) => held.filter((widget) => !leaving.includes(widget))), ...leaving.map((widget): W => ({ ...widget, under: false, size: 'large' }))];
    });
}

/**
 * The columns each cell of a row takes when some of them have nothing to show (`shows` false): what those leave open is
 * shared by the others, so that the row stays full. 0 = it isn't there.
 */
export function shareRow<C extends Pick<Cell, 'size'>>(row: readonly C[], shows: (cell: C) => boolean): number[] {
    const there = row.filter(shows);
    const own = there.reduce((sum, { size }) => sum + SPAN[size], 0);
    let open = row.reduce((sum, { size }) => sum + SPAN[size], 0) - own;
    let left = own;
    return row.map((cell) => {
        if (!shows(cell)) return 0;
        const span = SPAN[cell.size];
        const more = Math.round((open * span) / left);
        open -= more;
        left -= span;
        return span + more;
    });
}

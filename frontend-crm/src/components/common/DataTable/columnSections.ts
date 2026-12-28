import type { DataTableColumn } from './types';

/**
 * pinned: the frozen columns, in pin order (draggable).
 * order:  "Display Columns": every shown, unpinned column in table order (draggable; columns added from any section land here).
 * group:  one per form tab, plus "More Columns" for the columns that aren't form fields. Each lists all of its
 *         columns, shown or not, with its own Select all / Clear all, so a column the user unticks stays in the list.
 */
export type SectionKind = 'pinned' | 'order' | 'group';

export interface ColumnSection<T> {
    key: string;
    label: string;
    kind: SectionKind;
    columns: DataTableColumn<T>[];
}

/** Section of the columns that aren't form fields (record number, dates, derived values). */
export const OTHER_COLUMNS_LABEL = 'More Columns';

/** The sections of Modify Columns. Every column is in exactly one `group` section, whether it is shown or not. */
export function buildColumnSections<T>(columns: DataTableColumn<T>[], visible: ReadonlySet<string>, pinnedIds: readonly string[]): ColumnSection<T>[] {
    const byId = new Map(columns.map((c) => [c.id, c]));
    const pinnedSet = new Set(pinnedIds);
    const pinned = pinnedIds.map((id) => byId.get(id)).filter((c): c is DataTableColumn<T> => Boolean(c));
    const shown = columns.filter((c) => visible.has(c.id) && !pinnedSet.has(c.id));

    // Form fields in the form's tab and field order.
    const groups = new Map<string, ColumnSection<T>>();
    const order = (c: DataTableColumn<T>) => c.groupOrder ?? Number.MAX_SAFE_INTEGER;
    for (const c of columns.filter((col) => col.group).sort((a, b) => order(a) - order(b))) {
        const key = `group:${c.group}`;
        if (!groups.has(key)) groups.set(key, { key, label: c.group as string, kind: 'group', columns: [] });
        groups.get(key)!.columns.push(c);
    }

    return [
        { key: 'pinned', label: 'Pinned · fixed while scrolling', kind: 'pinned' as const, columns: pinned },
        { key: 'order', label: 'Display Columns', kind: 'order' as const, columns: shown },
        ...groups.values(),
        { key: 'other', label: OTHER_COLUMNS_LABEL, kind: 'group' as const, columns: columns.filter((c) => !c.group) },
    ].filter((s) => s.columns.length > 0);
}

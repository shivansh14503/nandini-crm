'use client';

import React from 'react';
import {
    Box,
    Checkbox,
    Skeleton,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
} from '@mui/material';
import { styled } from '@mui/material/styles';
import ArrowDropUpIcon from '@mui/icons-material/ArrowDropUp';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import type { DataTableProps, DataTableColumn } from './types';
import { DataTableEmptyState } from './DataTableEmptyState';
import { useDoubleClickCopy } from '../useDoubleClickCopy';
import { TableRowActions } from './TableRowActions';
import { useTableScroll } from './useTableScroll';
import { FINE_POINTER_QUERY, useStickyScrollbar } from './useStickyScrollbar';
import { useFrozenColumns } from './useFrozenColumns';
import { TablePageScrollContext, pageScrollHeadSx, usePageScrollHeader } from './usePageScrollHeader';
import { useDisplayFormats } from '@/utils/formats';
import type { DisplayFormats } from '@/lib/display-formats/displayFormats';

/**
 * Widest a cell gets (unless its column sets `width`). The table sizes columns to their content, so without
 * this cap long text would just widen the column; with it, longer text wraps onto the next line.
 */
const CELL_MAX_WIDTH = 320;

/** Placeholder rows shown while `loading`. */
const LOADING_ROWS = 8;

/** Rows of a page drawn with its first paint: a screenful. The rest follow right after (`rowsToDraw`). */
const FIRST_ROWS = 25;

/**
 * How long a single click on a row waits before opening it, so a double-click (which selects and copies a
 * cell's value instead) can cancel it. Shorter than the OS double-click interval to keep rows feeling instant,
 * so a slow double-click may open the row.
 */
const ROW_CLICK_DELAY_MS = 200;

/**
 * Class names of the body rows and cells. They are plain `tr` / `td` / `a` / `div` elements styled by the one set of
 * rules on the table (`RowsTable`), not MUI `TableRow` / `TableCell` / `Box` components with an `sx` each: a page of
 * 100 rows is about 1,300 cells, and as components every cell ran the styling engine three times and cost 13 React
 * nodes. The header row, a single row, keeps the MUI components.
 */
const cx = {
    row: 'crm-dt-row',
    rowClickable: 'crm-dt-row-clickable',
    rowSelected: 'crm-dt-row-selected',
    rowActive: 'crm-dt-row-active',
    cell: 'crm-dt-cell',
    checkboxCell: 'crm-dt-cell-checkbox',
    actionsCell: 'crm-dt-cell-actions',
    dataCell: 'crm-dt-cell-data',
    center: 'crm-dt-cell-center',
    right: 'crm-dt-cell-right',
    linked: 'crm-dt-cell-linked',
    frozen: 'crm-dt-cell-frozen',
    frozenEdge: 'crm-dt-cell-frozen-edge',
    rowLink: 'crm-dt-row-link',
    content: 'crm-dt-content',
    contentLinked: 'crm-dt-content-linked',
    customActions: 'crm-dt-custom-actions',
} as const;

const linkedContentClass = `${cx.content} ${cx.contentLinked}`;

/** The last frozen column's edge: a line and a soft shadow over the cells that scroll beneath it. */
const frozenEdgeSx = {
    borderRight: '1px solid var(--mui-palette-border-main)',
    boxShadow: '6px 0 8px -6px rgba(15, 23, 42, 0.18)',
} as const;

const RowsTable = styled(Table)(({ theme }) => ({
    minWidth: 'max-content',
    width: '100%',
    tableLayout: 'auto',

    // ── Rows
    [`& .${cx.row}`]: {
        // Explicit so frozen cells (background: inherit) cover what scrolls beneath them.
        backgroundColor: 'var(--crm-table-row-bg, var(--mui-palette-background-paper))',
        cursor: 'default',
        transition: 'background-color 0.12s ease',
    },
    // Opaque: frozen cells inherit the row colour, so a translucent one would let scrolled cells show through them.
    [`& .${cx.row}:hover`]: { backgroundColor: 'var(--crm-table-row-hover-bg, var(--mui-palette-background-subtle))' },
    [`& .${cx.rowClickable}`]: { cursor: 'pointer' },
    [`& .${cx.rowSelected}`]: { backgroundColor: 'var(--mui-palette-primary-soft)' },
    [`& .${cx.rowSelected}:hover`]: { backgroundColor: 'var(--crm-blue-100)' },
    [`& .${cx.rowActive}`]: { boxShadow: 'inset 3px 0 0 var(--mui-palette-primary-main)' },

    // ── Cells
    [`& .${cx.cell}`]: {
        ...theme.typography.body2,
        padding: theme.spacing(1),
        borderBottom: '1px solid var(--mui-palette-border-light)',
        color: 'var(--mui-palette-text-primary)',
        textAlign: 'left',
    },
    [`& .${cx.checkboxCell}`]: {
        width: 24,
        padding: '0 12px 0 16px',
        // MUI's own cell line, as this column has always had.
        borderBottomColor: 'var(--mui-palette-TableCell-border)',
    },
    [`& .${cx.dataCell}`]: {
        padding: `${theme.spacing(1.2)} 16px`,
        fontSize: '0.8rem',
        color: 'var(--crm-slate-700)',
    },
    [`& .${cx.center}`]: { textAlign: 'center' },
    [`& .${cx.right}`]: { textAlign: 'right' },
    // Anchors the row link; a frozen cell's sticky position (next rule) does too.
    [`& .${cx.linked}`]: { position: 'relative' },
    // Above scrolling cells (and anything positioned inside them). `left` is set on the cell itself.
    [`& .${cx.frozen}`]: { position: 'sticky', zIndex: 2, backgroundColor: 'inherit' },
    [`& .${cx.frozenEdge}`]: frozenEdgeSx,
    [`& .${cx.customActions}`]: { display: 'flex', alignItems: 'center', width: '100%' },

    /**
     * Rows whose record has a page get a hidden link filling each data cell, beneath the cell's content, so a
     * right-click anywhere on the row shows the browser's own link menu (Open link in new tab…) and middle / Ctrl /
     * Shift clicks are the browser's. The cell's content lets the pointer through to it; links in the content
     * (RecordLink) opt back in with their own `pointer-events: auto`, and columns holding other controls are marked
     * `interactive` instead.
     *
     * No descendant selector re-enables pointer events here: one (e.g. `'& a, & button': { pointerEvents: 'auto' }`)
     * froze the whole page in Chromium / Brave once the rows rendered.
     */
    [`& .${cx.rowLink}`]: { position: 'absolute', inset: 0, zIndex: 0, cursor: 'inherit' },
    [`& .${cx.contentLinked}`]: { position: 'relative', zIndex: 1, pointerEvents: 'none' },

    /**
     * Cell text wraps within the column width, never cut off: full text is always visible. Applies inside custom
     * cell renders too (overrides `noWrap`). Very long unbroken values (emails, URLs) break rather than overflow.
     * Chip labels stay whole; a row of chips wraps onto the next line instead.
     *
     * `:where(&)` keeps these rules as weak as one class name, so what a cell draws can still override them
     * (`& .x` would count the table's class too and win over a cell's own styles).
     */
    // max-width on a <td> is ignored by auto table layout: the box inside the cell is capped instead.
    [`:where(&) .${cx.content}`]: { whiteSpace: 'normal', overflowWrap: 'anywhere', maxWidth: CELL_MAX_WIDTH },
    [`:where(&) .${cx.content} *`]: { whiteSpace: 'normal !important', textOverflow: 'clip !important' },
    // Text beside an icon wraps next to it instead of pushing the cell wider.
    [`:where(&) .${cx.content} .MuiBox-root, :where(&) .${cx.content} .MuiTypography-root, :where(&) .${cx.content} a`]: {
        minWidth: 0,
    },
    [`:where(&) .${cx.content} .MuiChip-label`]: { whiteSpace: 'nowrap !important' },
    [`:where(&) .${cx.content} svg, :where(&) .${cx.content} .MuiChip-root, :where(&) .${cx.content} .MuiCheckbox-root`]: {
        flexShrink: 0,
    },
}));

/** A plain click on a row's hidden link keeps the row's own behaviour; any other click is the browser's. */
function onRowLinkClick(e: React.MouseEvent<HTMLAnchorElement>) {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) {
        // New tab / window: the browser opens the href; the row mustn't also open its drawer.
        e.stopPropagation();
        return;
    }
    // A plain click keeps the row's own behaviour (e.g. opening the drawer).
    e.preventDefault();
}

/** Clicks on a row's checkbox and action buttons never open the row. */
function stopPropagation(e: React.SyntheticEvent) {
    e.stopPropagation();
}

const rowCheckboxSx = {
    p: 0,
    color: 'var(--crm-slate-300)',
    '&.Mui-checked': { color: 'var(--crm-text-blue-600)' },
} as const;

/** Custom action buttons follow the same alignment as the built-in ones. */
const CUSTOM_ACTIONS_STYLE = {
    left: { justifyContent: 'flex-start' },
    center: { justifyContent: 'center' },
    right: { justifyContent: 'flex-end' },
} as const;

/**
 * Frozen columns: pinned columns (listed first) stay at the left edge while the table scrolls sideways, together
 * with the checkbox and left-hand actions columns before them. Each of those is a frozen "slot".
 */
interface FrozenLayout {
    /** Number of frozen slots (0 when no column is pinned). */
    count: number;
    /** Left offset (px) of each frozen slot. */
    lefts: number[];
    /** Slot of the first data column, after the checkbox and left-hand actions slots. */
    firstColumnSlot: number;
    pinnedCount: number;
}

const isFrozen = (frozen: FrozenLayout, slot: number) => slot >= 0 && slot < frozen.count;

/** Frozen slot of the data column at `columnIndex` (-1 when it isn't pinned). */
const columnSlot = (frozen: FrozenLayout, columnIndex: number) =>
    columnIndex < frozen.pinnedCount ? frozen.firstColumnSlot + columnIndex : -1;

/**
 * Header cell stacking: unfrozen sticky header cells (MUI: 2) sit above the frozen body cells (2) too, and frozen
 * header cells above both.
 */
const headerSx = (frozen: FrozenLayout, slot: number) =>
    isFrozen(frozen, slot)
        ? ({
              position: 'sticky',
              left: frozen.lefts[slot] ?? 0,
              zIndex: 4,
              ...(slot === frozen.count - 1 && frozenEdgeSx),
          } as const)
        : { zIndex: 3 };

/** Class names that freeze a body cell in frozen slot `slot` (none when the slot isn't frozen). */
const frozenClass = (frozen: FrozenLayout, slot: number) =>
    !isFrozen(frozen, slot) ? '' : slot === frozen.count - 1 ? ` ${cx.frozen} ${cx.frozenEdge}` : ` ${cx.frozen}`;

/** Where a frozen body cell sticks: the only part of its look that can't be a class. */
const frozenLeft = (frozen: FrozenLayout, slot: number) => (isFrozen(frozen, slot) ? frozen.lefts[slot] ?? 0 : undefined);

const alignClass = (align: 'left' | 'center' | 'right' | undefined) =>
    align === 'center' ? ` ${cx.center}` : align === 'right' ? ` ${cx.right}` : '';

/** What the body cells of one column share. */
interface BodyColumn<T> {
    col: DataTableColumn<T>;
    className: string;
    /** Class names of the cell in a row that has a page (the cell then holds the row's hidden link). */
    linkedClassName: string;
    style: React.CSSProperties;
    /** A column's own width replaces the cap every other cell's content has. */
    contentStyle: React.CSSProperties | undefined;
}

/**
 * What a row does on a click, as functions that never change: each calls the handler the list passed on its latest
 * draw. Lists often pass new functions on every draw, and a new function alone must not draw 100 rows again.
 */
interface RowEvents<T> {
    toggle: (rowId: string) => void;
    click: (row: T, e: React.MouseEvent) => void;
    view: (row: T) => void;
    edit: (row: T) => void;
    remove: (row: T) => void;
}

/**
 * Everything the rows of a table share, worked out once per table instead of for every row. It stays the very same
 * object until one of its parts changes, which is what lets a row skip being drawn again (`BodyRow`).
 */
interface RowShared<T> {
    rowClass: string;
    /** Rows open on a click (a drawer, or the record's page in a new tab with Ctrl / Cmd). */
    clickable: boolean;
    columns: BodyColumn<T>[];
    /** The checkbox cell, when rows can be selected. */
    checkbox: { className: string; style: React.CSSProperties } | null;
    /** The actions cell: the side of the row it sits on and which buttons the list offers. */
    actions: {
        side: 'left' | 'right';
        className: string;
        style: React.CSSProperties;
        align: 'left' | 'center' | 'right';
        /** The list's own buttons, in place of the built-in ones. */
        custom: ((row: T, index: number) => React.ReactNode) | undefined;
        view: boolean;
        edit: boolean;
        remove: boolean;
        viewTooltip: string | undefined;
        editTooltip: string | undefined;
        deleteTooltip: string | undefined;
    } | null;
    on: RowEvents<T>;
    copyCell: (e: React.MouseEvent<HTMLElement>) => void;
    /** Cells format dates and amounts while they are drawn: new company formats draw every row again. */
    formats: DisplayFormats;
}

interface BodyRowProps<T> {
    row: T;
    index: number;
    rowId: string;
    selected: boolean;
    /** The row whose record is open in the drawer. */
    active: boolean;
    /** The record's page, when it has one: the row's hidden link. */
    href: string | undefined;
    viewHref: string | undefined;
    editHref: string | undefined;
    canEdit: boolean;
    canDelete: boolean;
    shared: RowShared<T>;
}

function BodyRowInner<T>({ row, index, rowId, selected, active, href, viewHref, editHref, canEdit, canDelete, shared }: BodyRowProps<T>) {
    const { rowClass, checkbox, actions, on } = shared;
    const actionsCell = actions && (
        <td className={actions.className} style={actions.style} onClick={stopPropagation}>
            {actions.custom ? (
                <div className={cx.customActions} style={CUSTOM_ACTIONS_STYLE[actions.align]}>
                    {actions.custom(row, index)}
                </div>
            ) : (
                <TableRowActions
                    onView={actions.view ? () => on.view(row) : undefined}
                    onEdit={actions.edit && canEdit ? () => on.edit(row) : undefined}
                    viewHref={viewHref}
                    editHref={editHref}
                    onDelete={actions.remove && canDelete ? () => on.remove(row) : undefined}
                    viewTooltip={actions.viewTooltip}
                    editTooltip={actions.editTooltip}
                    deleteTooltip={actions.deleteTooltip}
                    align={actions.align}
                />
            )}
        </td>
    );

    return (
        <tr
            className={
                active ? `${rowClass} ${cx.rowSelected} ${cx.rowActive}` : selected ? `${rowClass} ${cx.rowSelected}` : rowClass
            }
            onClick={shared.clickable ? (e) => on.click(row, e) : undefined}
        >
            {checkbox && (
                <td className={checkbox.className} style={checkbox.style} onClick={stopPropagation}>
                    <Checkbox
                        size="small"
                        checked={selected}
                        onChange={() => on.toggle(rowId)}
                        onClick={stopPropagation}
                        sx={rowCheckboxSx}
                    />
                </td>
            )}

            {actions?.side === 'left' && actionsCell}

            {shared.columns.map(({ col, className, linkedClassName, style, contentStyle }) => {
                let cellContent: React.ReactNode = null;

                if (col.render) {
                    cellContent = col.render(row, index);
                } else if (typeof col.accessor === 'function') {
                    cellContent = col.accessor(row);
                } else if (col.accessor) {
                    cellContent = (row as Record<string, React.ReactNode>)[String(col.accessor)];
                } else {
                    cellContent = (row as Record<string, React.ReactNode>)[col.id];
                }

                const cellRowHref = col.interactive ? undefined : href;
                return (
                    <td
                        key={col.id}
                        className={cellRowHref ? linkedClassName : className}
                        style={style}
                        // Double-clicking a cell selects and copies its value (e.g. a GST number).
                        onDoubleClick={shared.copyCell}
                    >
                        {cellRowHref && (
                            <a
                                className={cx.rowLink}
                                href={cellRowHref}
                                data-row-link=""
                                tabIndex={-1}
                                aria-hidden
                                draggable={false}
                                onClick={onRowLinkClick}
                            />
                        )}
                        <div className={cellRowHref ? linkedContentClass : cx.content} style={contentStyle}>
                            {cellContent}
                        </div>
                    </td>
                );
            })}

            {actions?.side === 'right' && actionsCell}
        </tr>
    );
}

/**
 * One body row. Drawn again only when its own record, its selection or what all rows share changes: ticking a row
 * or opening one in the drawer used to draw all 100 rows again (about 0.1 s on a fast PC, far more on a slow one).
 */
const BodyRow = React.memo(BodyRowInner) as typeof BodyRowInner;

/** Scrollbar look shared by the table's scroll box and its pinned bottom rail. */
const tableScrollbarSx = {
    scrollbarWidth: 'auto',
    scrollbarColor: 'var(--mui-palette-text-muted) var(--crm-slate-100)',
    '&::-webkit-scrollbar': {
        width: '10px',
        height: '12px',
    },
    '&::-webkit-scrollbar-track': {
        backgroundColor: 'var(--mui-palette-background-hover)',
        borderRadius: '6px',
    },
    '&::-webkit-scrollbar-thumb': {
        backgroundColor: 'var(--crm-slate-400)',
        borderRadius: '6px',
        border: '2px solid var(--mui-palette-border-light)',
        '&:hover': {
            backgroundColor: 'var(--crm-slate-500)',
        },
    },
} as const;

/**
 * Universal Production-Grade Enterprise Data Table.
 * Reusable across all CRM modules (Organizations, Contacts, Leads, Opportunities, Invoices, etc.).
 */
export function DataTable<T>({
    data,
    columns,
    keyExtractor = (row: T, idx: number) =>
        String((row as Record<string, unknown>)?.id || `row-${idx}`),
    selectable = true,
    selectedIds,
    onToggleSelectRow,
    onToggleSelectAll,
    isAllSelected,
    isIndeterminate,
    sortField,
    sortOrder = 'asc',
    onSort,
    renderActions,
    onViewRow,
    onEditRow,
    canEditRow,
    getViewHref,
    getEditHref,
    onDeleteRow,
    canDeleteRow,
    viewTooltip,
    editTooltip,
    deleteTooltip,
    actionsPosition = 'left',
    actionsWidth = 80,
    actionsAlign = 'center',
    actionsHeaderLabel = 'ACTIONS',
    onRowClick,
    getRowHref,
    activeRowId,
    emptyState,
    emptyIcon,
    emptyTitle,
    emptyDescription,
    emptyActionLabel,
    onEmptyAction,
    minHeight = 280,
    stickyHeader = true,
    loading = false,
}: DataTableProps<T>) {
    const formats = useDisplayFormats();
    const { setContainer, isPanning, onPointerDown } = useTableScroll();

    // List pages scroll as a whole: no vertical scrollbar here, header docked under the navbar instead.
    const pageScroll = React.useContext(TablePageScrollContext);
    const containerRef = React.useRef<HTMLDivElement | null>(null);
    const headRef = React.useRef<HTMLTableSectionElement | null>(null);
    const setContainerRef = React.useCallback(
        (el: HTMLDivElement | null) => {
            containerRef.current = el;
            setContainer(el);
        },
        [setContainer]
    );
    usePageScrollHeader(pageScroll, { container: containerRef, head: headRef });
    const { setRail, scrollWidth: railWidth, overflowing: railOverflowing } = useStickyScrollbar(pageScroll, containerRef);

    // A single click opens the row only once it's clear no second click follows (a double-click selects a value).
    const pendingRowClick = React.useRef<number | null>(null);
    const cancelPendingRowClick = React.useCallback(() => {
        if (pendingRowClick.current !== null) window.clearTimeout(pendingRowClick.current);
        pendingRowClick.current = null;
    }, []);
    React.useEffect(() => cancelPendingRowClick, [cancelPendingRowClick]);

    // Row click opens the view.
    const handleRowClick = onRowClick || onViewRow;
    const rowsClickable = Boolean(handleRowClick || getRowHref);

    // The handlers as the list passed them on its latest draw, for `rowEvents` (see RowEvents).
    const latest = React.useRef({ onToggleSelectRow, handleRowClick, getRowHref, onViewRow, onEditRow, onDeleteRow });
    React.useLayoutEffect(() => {
        latest.current = { onToggleSelectRow, handleRowClick, getRowHref, onViewRow, onEditRow, onDeleteRow };
    });
    const rowEvents = React.useMemo<RowEvents<T>>(
        () => ({
            toggle: (rowId) => latest.current.onToggleSelectRow?.(rowId),
            click: (row, e) => {
                const { handleRowClick: open, getRowHref: hrefOf } = latest.current;
                cancelPendingRowClick();
                // Ctrl / Cmd + click anywhere on the row opens the record's page in a new tab.
                if (e.ctrlKey || e.metaKey) {
                    const href = hrefOf?.(row);
                    if (href) {
                        window.open(href, '_blank', 'noopener');
                        return;
                    }
                }
                if (!open) return;
                // Second click of a double-click: the cell selects its value instead.
                if (e.detail > 1) return;
                pendingRowClick.current = window.setTimeout(() => {
                    pendingRowClick.current = null;
                    open(row);
                }, ROW_CLICK_DELAY_MS);
            },
            view: (row) => latest.current.onViewRow?.(row),
            edit: (row) => latest.current.onEditRow?.(row),
            remove: (row) => latest.current.onDeleteRow?.(row),
        }),
        [cancelPendingRowClick]
    );

    // Only a cell event: drag-to-pan is unaffected.
    const { onDoubleClick: copyCell, toast: copyToast } = useDoubleClickCopy();

    // A page of 100 rows is thousands of elements: drawn in one go they froze the page for a quarter of a second or
    // more on every list visit. So the rows that replace the loading skeleton (or the empty state) come in two
    // steps: a screenful at once, the rest right after as a deferred render the browser can interrupt for a click, a
    // key or a scroll. Rows already on screen are never taken away: once a list shows rows, every later page is
    // drawn whole, so the page doesn't jump.
    const hasRows = !loading && data.length > 0;
    const allRowsDrawn = React.useDeferredValue(hasRows, false);
    const rowsToDraw = allRowsDrawn || data.length <= FIRST_ROWS ? data : data.slice(0, FIRST_ROWS);

    // Action presence check (view is now triggered by clicking the row)
    const hasActions = Boolean(renderActions || onEditRow || getEditHref || onDeleteRow);

    // ── Frozen columns (see FrozenLayout).
    const pinnedCount = columns.filter((c) => c.pinned).length;
    const checkboxSlot = pinnedCount > 0 && selectable ? 0 : -1;
    const actionsSlot = pinnedCount > 0 && hasActions && actionsPosition === 'left' ? (selectable ? 1 : 0) : -1;
    const firstColumnSlot = pinnedCount > 0 ? (selectable ? 1 : 0) + (actionsSlot >= 0 ? 1 : 0) : 0;
    const frozenCount = pinnedCount > 0 ? firstColumnSlot + pinnedCount : 0;
    const { registerHeaderCell, lefts } = useFrozenColumns(
        frozenCount,
        `${columns.filter((c) => c.pinned).map((c) => c.id).join('|')}#${selectable}#${actionsSlot}`
    );
    const frozen = React.useMemo<FrozenLayout>(
        () => ({ count: frozenCount, lefts, firstColumnSlot, pinnedCount }),
        [frozenCount, lefts, firstColumnSlot, pinnedCount]
    );

    const hasView = Boolean(onViewRow);
    const hasEdit = Boolean(onEditRow);
    const hasDelete = Boolean(onDeleteRow);
    const rowShared = React.useMemo<RowShared<T>>(() => {
        const actionsCellClass = `${cx.cell} ${cx.actionsCell}${alignClass(actionsAlign)}`;
        const actionsCellStyle = { width: actionsWidth, minWidth: actionsWidth };
        const actionButtons = {
            align: actionsAlign,
            custom: renderActions,
            view: hasView,
            edit: hasEdit,
            remove: hasDelete,
            viewTooltip,
            editTooltip,
            deleteTooltip,
        };
        return {
            rowClass: rowsClickable ? `${cx.row} ${cx.rowClickable}` : cx.row,
            clickable: rowsClickable,
            columns: columns.map((col: DataTableColumn<T>, columnIndex: number) => {
                const slot = columnSlot(frozen, columnIndex);
                const className = `${cx.cell} ${cx.dataCell}${alignClass(col.align)}${frozenClass(frozen, slot)}`;
                return {
                    col,
                    className,
                    linkedClassName: `${className} ${cx.linked}`,
                    style: { left: frozenLeft(frozen, slot) },
                    contentStyle: col.width === undefined ? undefined : { maxWidth: col.width },
                };
            }),
            checkbox: selectable
                ? {
                      className: `${cx.cell} ${cx.checkboxCell}${frozenClass(frozen, checkboxSlot)}`,
                      style: { left: frozenLeft(frozen, checkboxSlot) },
                  }
                : null,
            actions: !hasActions
                ? null
                : actionsPosition === 'left'
                ? {
                      side: 'left',
                      className: `${actionsCellClass}${frozenClass(frozen, actionsSlot)}`,
                      style: { ...actionsCellStyle, left: frozenLeft(frozen, actionsSlot) },
                      ...actionButtons,
                  }
                : { side: 'right', className: actionsCellClass, style: actionsCellStyle, ...actionButtons },
            on: rowEvents,
            copyCell,
            formats,
        };
    }, [
        columns,
        frozen,
        checkboxSlot,
        actionsSlot,
        selectable,
        hasActions,
        actionsPosition,
        actionsAlign,
        actionsWidth,
        renderActions,
        hasView,
        hasEdit,
        hasDelete,
        viewTooltip,
        editTooltip,
        deleteTooltip,
        rowsClickable,
        rowEvents,
        copyCell,
        formats,
    ]);

    // Determine row selection state helper
    const isRowSelected = (rowId: string): boolean => {
        if (!selectedIds) return false;
        if (selectedIds instanceof Set) {
            return selectedIds.has(rowId);
        }
        if (Array.isArray(selectedIds)) {
            return selectedIds.includes(rowId);
        }
        return false;
    };

    // Calculate selection states if not passed explicitly
    const computedAllSelected =
        isAllSelected !== undefined
            ? isAllSelected
            : data.length > 0 &&
              data.every((item, idx) => isRowSelected(keyExtractor(item, idx)));

    const computedSomeSelected =
        isIndeterminate !== undefined
            ? isIndeterminate
            : !computedAllSelected &&
              data.some((item, idx) => isRowSelected(keyExtractor(item, idx)));

    // Empty state fallback (not while the first load is still running: the skeleton rows show instead)
    if (data.length === 0 && !loading) {
        if (emptyState) {
            return <>{emptyState}</>;
        }
        return (
            <DataTableEmptyState
                icon={emptyIcon}
                title={emptyTitle}
                description={emptyDescription}
                actionLabel={emptyActionLabel}
                onAction={onEmptyAction}
            />
        );
    }

    // Actions cell renderer
    const renderActionsHeader = (slot = -1) => (
        <TableCell
            align={actionsAlign}
            ref={slot >= 0 ? registerHeaderCell(slot) : undefined}
            sx={{
                ...headerSx(frozen, slot),
                backgroundColor: 'var(--crm-table-header-bg, var(--mui-palette-background-subtle))',
                borderBottom: '1px solid var(--crm-table-header-border, var(--mui-palette-border-main))',
                color: 'var(--crm-slate-600)',
                fontWeight: 700,
                fontSize: '0.74rem',
                letterSpacing: '0.04em',
                py: 1.2,
                px: 1,
                width: actionsWidth,
                minWidth: actionsWidth,
                whiteSpace: 'nowrap',
                textAlign: actionsAlign,
            }}
        >
            {actionsHeaderLabel}
        </TableCell>
    );

    return (
        <Box
            // Page scroll: grow with the rows (never squeezed into a scroll box of its own).
            sx={{ position: 'relative', flex: pageScroll ? '1 0 auto' : 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }}
        >
        <TableContainer
            ref={setContainerRef}
            onPointerDown={onPointerDown}
            // Middle (scroll-wheel) button pans the table; stop the browser's autoscroll cursor.
            onMouseDown={(e) => {
                if (e.button === 1) e.preventDefault();
            }}
            sx={{
                flex: pageScroll ? '1 0 auto' : 1,
                minHeight,
                // In a page that scrolls as a whole the table only scrolls sideways; elsewhere it is bounded so
                // the horizontal scrollbar stays on screen instead of below the last row.
                maxHeight: pageScroll ? 'none' : 'max(360px, calc(100vh - 270px))',
                width: '100%',
                maxWidth: '100%',
                overflowX: 'auto',
                overflowY: pageScroll ? 'hidden' : 'auto',
                WebkitOverflowScrolling: 'touch',
                cursor: isPanning ? 'grabbing' : undefined,
                userSelect: isPanning ? 'none' : undefined,
                ...tableScrollbarSx,
                // Page scroll with a mouse: the sideways scrollbar is the rail pinned to the window's bottom edge
                // (below), so the table's own one, under its last row, is hidden.
                ...(pageScroll && {
                    [FINE_POINTER_QUERY]: {
                        scrollbarWidth: 'none',
                        '&::-webkit-scrollbar:horizontal': { height: 0 },
                    },
                }),
            }}
        >
            <RowsTable stickyHeader={stickyHeader} size="small">
                {/* ── Table Header ───────────────────────────────────────────── */}
                <TableHead ref={headRef} sx={pageScroll ? pageScrollHeadSx : undefined}>
                    <TableRow sx={{ backgroundColor: 'var(--crm-table-header-bg, var(--mui-palette-background-subtle))' }}>
                        {/* Checkbox Column */}
                        {selectable && (
                            <TableCell
                                padding="checkbox"
                                ref={checkboxSlot >= 0 ? registerHeaderCell(checkboxSlot) : undefined}
                                sx={{
                                    ...headerSx(frozen, checkboxSlot),
                                    backgroundColor: 'var(--crm-table-header-bg, var(--mui-palette-background-subtle))',
                                    borderBottom: '1px solid var(--crm-table-header-border, var(--mui-palette-border-main))',
                                    width: 40,
                                    pl: 1.5,
                                }}
                            >
                                <Checkbox
                                    size="small"
                                    checked={computedAllSelected}
                                    indeterminate={computedSomeSelected}
                                    onChange={(e) => onToggleSelectAll?.(e.target.checked)}
                                    sx={{
                                        p: 0.5,
                                        color: 'var(--mui-palette-text-muted)',
                                        '&.Mui-checked': { color: 'var(--crm-text-blue-600)' },
                                    }}
                                />
                            </TableCell>
                        )}

                        {/* Actions on Left */}
                        {hasActions && actionsPosition === 'left' && renderActionsHeader(actionsSlot)}

                        {/* Configurable Columns */}
                        {columns.map((col: DataTableColumn<T>, columnIndex: number) => {
                            const isSorted = sortField && (col.sortKey || col.id) === sortField;
                            const isSortable = col.sortable && onSort;
                            const slot = columnSlot(frozen, columnIndex);

                            return (
                                <TableCell
                                    key={col.id}
                                    align={col.align || 'left'}
                                    ref={slot >= 0 ? registerHeaderCell(slot) : undefined}
                                    onClick={
                                        isSortable
                                            ? () => onSort?.(col.sortKey || col.id)
                                            : undefined
                                    }
                                    sx={{
                                        ...headerSx(frozen, slot),
                                        backgroundColor: 'var(--crm-table-header-bg, var(--mui-palette-background-subtle))',
                                        borderBottom: '1px solid var(--crm-table-header-border, var(--mui-palette-border-main))',
                                        color: isSorted ? 'var(--crm-text-blue-900)' : 'var(--crm-slate-600)',
                                        fontWeight: 700,
                                        fontSize: '0.74rem',
                                        letterSpacing: '0.04em',
                                        py: 1.2,
                                        width: col.width,
                                        minWidth: col.minWidth,
                                        cursor: isSortable ? 'pointer' : 'default',
                                        userSelect: 'none',
                                        whiteSpace: 'nowrap',
                                        transition: 'color 0.15s ease',
                                        '&:hover': isSortable ? { color: 'var(--crm-text-blue-600)' } : {},
                                    }}
                                >
                                    <Box
                                        sx={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 0.5,
                                            justifyContent:
                                                col.align === 'right'
                                                    ? 'flex-end'
                                                    : col.align === 'center'
                                                    ? 'center'
                                                    : 'flex-start',
                                        }}
                                    >
                                        <span>{col.label}</span>
                                        {isSortable && (
                                            <Box
                                                component="span"
                                                sx={{
                                                    display: 'inline-flex',
                                                    color: isSorted ? 'var(--crm-text-blue-600)' : 'var(--mui-palette-text-muted)',
                                                }}
                                            >
                                                {isSorted ? (
                                                    sortOrder === 'asc' ? (
                                                        <ArrowDropUpIcon sx={{ fontSize: 18 }} />
                                                    ) : (
                                                        <ArrowDropDownIcon sx={{ fontSize: 18 }} />
                                                    )
                                                ) : (
                                                    <UnfoldMoreIcon sx={{ fontSize: 14 }} />
                                                )}
                                            </Box>
                                        )}
                                    </Box>
                                </TableCell>
                            );
                        })}

                        {/* Actions on Right */}
                        {hasActions && actionsPosition === 'right' && renderActionsHeader()}
                    </TableRow>
                </TableHead>

                {/* ── Table Body ───────────────────────────────────────────── */}
                <TableBody>
                    {loading &&
                        Array.from({ length: LOADING_ROWS }, (_, rowIndex) => (
                            <TableRow key={`skeleton-${rowIndex}`}>
                                {Array.from(
                                    { length: columns.length + (selectable ? 1 : 0) + (hasActions ? 1 : 0) },
                                    (_, cellIndex) => (
                                        <TableCell
                                            key={cellIndex}
                                            sx={{ py: 2, px: 1.5, borderBottom: '1px solid var(--mui-palette-border-light)' }}
                                        >
                                            <Skeleton
                                                variant="rounded"
                                                height={12}
                                                // Varied widths so the rows read as text, not a grid of bars.
                                                width={cellIndex === 0 && selectable ? 16 : `${55 + ((rowIndex * 7 + cellIndex * 13) % 40)}%`}
                                                sx={{ bgcolor: 'var(--mui-palette-background-hover)', minWidth: 16 }}
                                            />
                                        </TableCell>
                                    )
                                )}
                            </TableRow>
                        ))}
                    {!loading &&
                        rowsToDraw.map((row: T, index: number) => {
                            const rowId = keyExtractor(row, index);
                            return (
                                <BodyRow
                                    key={rowId}
                                    row={row}
                                    index={index}
                                    rowId={rowId}
                                    selected={isRowSelected(rowId)}
                                    active={Boolean(activeRowId && activeRowId === rowId)}
                                    // Worked out here, so a row compares the answers, not the list's functions.
                                    href={getRowHref?.(row)}
                                    viewHref={getViewHref?.(row)}
                                    editHref={getEditHref?.(row)}
                                    canEdit={canEditRow?.(row) ?? true}
                                    canDelete={canDeleteRow?.(row) ?? true}
                                    shared={rowShared}
                                />
                            );
                        })}
                </TableBody>
            </RowsTable>
        </TableContainer>
        {pageScroll && (
            <Box
                ref={setRail}
                aria-hidden
                // Scrolling the table is not a click away from an open record drawer.
                data-keep-drawer-open
                sx={{
                    display: 'none',
                    [FINE_POINTER_QUERY]: { display: railOverflowing ? 'block' : 'none' },
                    // Sticks to the bottom of the window while the table is on screen; under the last row at the end.
                    position: 'sticky',
                    bottom: 0,
                    zIndex: 3,
                    width: '100%',
                    overflowX: 'auto',
                    overflowY: 'hidden',
                    backgroundColor: 'var(--mui-palette-background-paper)',
                    borderTop: '1px solid var(--mui-palette-border-light)',
                    ...tableScrollbarSx,
                }}
            >
                <Box sx={{ width: railWidth, height: '1px' }} />
            </Box>
        )}
        {copyToast}
        </Box>
    );
}

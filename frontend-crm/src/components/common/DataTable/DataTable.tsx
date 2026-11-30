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
import ArrowDropUpIcon from '@mui/icons-material/ArrowDropUp';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import type { DataTableProps, DataTableColumn } from './types';
import { DataTableEmptyState } from './DataTableEmptyState';
import { useDoubleClickCopy } from '../useDoubleClickCopy';
import { TableRowActions } from './TableRowActions';
import { useTableScroll } from './useTableScroll';
import { FINE_POINTER_QUERY, useStickyScrollbar } from './useStickyScrollbar';
import { useFrozenColumns } from './useFrozenColumns';
import { TablePageScrollContext, pageScrollHeadSx, usePageScrollHeader } from './usePageScrollHeader';
import { useDisplayFormats } from '@/utils/formats';

/**
 * Widest a cell gets (unless its column sets `width`). The table sizes columns to their content, so without
 * this cap long text would just widen the column; with it, longer text wraps onto the next line.
 */
const CELL_MAX_WIDTH = 320;

/** Placeholder rows shown while `loading`. */
const LOADING_ROWS = 8;

/**
 * How long a single click on a row waits before opening it, so a double-click (which selects and copies a
 * cell's value instead) can cancel it. Shorter than the OS double-click interval to keep rows feeling instant,
 * so a slow double-click may open the row.
 */
const ROW_CLICK_DELAY_MS = 200;

/**
 * Rows whose record has a page get a hidden link filling each data cell, beneath the cell's content, so a right-click
 * anywhere on the row shows the browser's own link menu (Open link in new tab…) and middle / Ctrl / Shift clicks are
 * the browser's. The cell's content lets the pointer through to it; links in the content (RecordLink) opt back in
 * with their own `pointer-events: auto`, and columns holding other controls are marked `interactive` instead.
 *
 * No descendant selector re-enables pointer events here: one (e.g. `'& a, & button': { pointerEvents: 'auto' }`)
 * froze the whole page in Chromium / Brave once the rows rendered.
 */
const rowLinkContentSx = {
    position: 'relative',
    zIndex: 1,
    pointerEvents: 'none',
} as const;

function RowLink({ href }: { href: string }) {
    return (
        <Box
            component="a"
            href={href}
            data-row-link=""
            tabIndex={-1}
            aria-hidden
            draggable={false}
            onClick={(e: React.MouseEvent<HTMLAnchorElement>) => {
                if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) {
                    // New tab / window: the browser opens the href; the row mustn't also open its drawer.
                    e.stopPropagation();
                    return;
                }
                // A plain click keeps the row's own behaviour (e.g. opening the drawer).
                e.preventDefault();
            }}
            sx={{ position: 'absolute', inset: 0, zIndex: 0, cursor: 'inherit' }}
        />
    );
}

/**
 * Cell text wraps within the column width, never cut off: full text is always visible. Applies inside custom
 * cell renders too (overrides `noWrap`). Very long unbroken values (emails, URLs) break rather than overflow.
 * Chip labels stay whole; a row of chips wraps onto the next line instead.
 */
const wrappingCellSx = {
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
    '& *': { whiteSpace: 'normal !important', textOverflow: 'clip !important' },
    // Text beside an icon wraps next to it instead of pushing the cell wider.
    '& .MuiBox-root, & .MuiTypography-root, & a': { minWidth: 0 },
    '& .MuiChip-label': { whiteSpace: 'nowrap !important' },
    '& svg, & .MuiChip-root, & .MuiCheckbox-root': { flexShrink: 0 },
} as const;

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

/** Press-and-hold arrow at one edge of the table; scrolls sideways for as long as it is held. */
function ScrollArrow({
    direction,
    visible,
    onStart,
    onStop,
    offset = 0,
}: {
    direction: -1 | 1;
    visible: boolean;
    onStart: (direction: -1 | 1) => void;
    onStop: () => void;
    /** Distance from its edge, e.g. past the frozen columns. */
    offset?: number;
}) {
    const Icon = direction < 0 ? ChevronLeftIcon : ChevronRightIcon;
    return (
        <Box
            role="button"
            aria-label={direction < 0 ? 'Scroll table left' : 'Scroll table right'}
            tabIndex={-1}
            // Scrolling the table is not a click away from an open record drawer.
            data-keep-drawer-open
            onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                onStart(direction);
            }}
            onPointerUp={onStop}
            onPointerCancel={onStop}
            onLostPointerCapture={onStop}
            sx={{
                position: 'absolute',
                // Page-scrolled tables keep the arrows in the on-screen part of the table (usePageScrollHeader).
                top: 'var(--table-arrow-top, 50%)',
                // The right arrow clears the table's 10px vertical scrollbar.
                [direction < 0 ? 'left' : 'right']: (direction < 0 ? 6 : 18) + offset,
                transform: 'translateY(-50%)',
                zIndex: 4,
                width: 30,
                height: 30,
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'var(--mui-palette-background-paper)',
                border: '1px solid var(--mui-palette-border-strong)',
                boxShadow: '0 2px 8px rgba(15, 23, 42, 0.15)',
                color: 'var(--crm-slate-700)',
                cursor: 'pointer',
                userSelect: 'none',
                opacity: visible ? 1 : 0,
                pointerEvents: visible ? 'auto' : 'none',
                transition: 'opacity 0.15s ease, background-color 0.15s ease',
                '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-blue-700)', borderColor: 'var(--crm-blue-300)' },
                '&:active': { backgroundColor: 'var(--crm-blue-100)' },
            }}
        >
            <Icon sx={{ fontSize: 20 }} />
        </Box>
    );
}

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
    // Cells format dates and amounts while rendering: re-render them when the company formats change.
    useDisplayFormats();
    const { setContainer, canScrollLeft, canScrollRight, isPanning, onPointerDown, startHold, stopHold } = useTableScroll();

    // List pages scroll as a whole: no vertical scrollbar here, header docked under the navbar instead.
    const pageScroll = React.useContext(TablePageScrollContext);
    const wrapperRef = React.useRef<HTMLDivElement | null>(null);
    const containerRef = React.useRef<HTMLDivElement | null>(null);
    const headRef = React.useRef<HTMLTableSectionElement | null>(null);
    const setContainerRef = React.useCallback(
        (el: HTMLDivElement | null) => {
            containerRef.current = el;
            setContainer(el);
        },
        [setContainer]
    );
    usePageScrollHeader(pageScroll, { wrapper: wrapperRef, container: containerRef, head: headRef });
    const { setRail, scrollWidth: railWidth, overflowing: railOverflowing } = useStickyScrollbar(pageScroll, containerRef);

    // A single click opens the row only once it's clear no second click follows (a double-click selects a value).
    const pendingRowClick = React.useRef<number | null>(null);
    const cancelPendingRowClick = () => {
        if (pendingRowClick.current !== null) window.clearTimeout(pendingRowClick.current);
        pendingRowClick.current = null;
    };
    React.useEffect(() => cancelPendingRowClick, []);

    // Double-clicking a cell selects and copies its value (e.g. a GST number). Only a cell event: drag-to-pan is unaffected.
    const { onDoubleClick: copyCell, toast: copyToast } = useDoubleClickCopy();

    // Action presence check (view is now triggered by clicking the row)
    const hasActions = Boolean(renderActions || onEditRow || getEditHref || onDeleteRow);

    // ── Frozen columns: pinned columns (listed first) stay at the left edge while the table scrolls sideways,
    // together with the checkbox and left-hand actions columns before them.
    const pinnedCount = columns.filter((c) => c.pinned).length;
    const checkboxSlot = pinnedCount > 0 && selectable ? 0 : -1;
    const actionsSlot = pinnedCount > 0 && hasActions && actionsPosition === 'left' ? (selectable ? 1 : 0) : -1;
    const firstColumnSlot = pinnedCount > 0 ? (selectable ? 1 : 0) + (actionsSlot >= 0 ? 1 : 0) : 0;
    const frozenCount = pinnedCount > 0 ? firstColumnSlot + pinnedCount : 0;
    const { registerHeaderCell, lefts, frozenWidth } = useFrozenColumns(
        frozenCount,
        `${columns.filter((c) => c.pinned).map((c) => c.id).join('|')}#${selectable}#${actionsSlot}`
    );
    /** Sticky styles of a cell in frozen slot `slot` (none when the slot isn't frozen). */
    const frozenSx = (slot: number, header: boolean) => {
        if (slot < 0 || slot >= frozenCount) return {};
        return {
            position: 'sticky',
            left: lefts[slot] ?? 0,
            // Above scrolling cells (and anything positioned inside them); frozen header cells also above the
            // (sticky) header row and the frozen body cells.
            zIndex: header ? 4 : 2,
            ...(header ? {} : { backgroundColor: 'inherit' }),
            ...(slot === frozenCount - 1 && {
                borderRight: '1px solid var(--mui-palette-border-main)',
                boxShadow: '6px 0 8px -6px rgba(15, 23, 42, 0.18)',
            }),
        } as const;
    };
    /** Header cell stacking: unfrozen sticky header cells (MUI: 2) sit above the frozen body cells (2) too. */
    const headerSx = (slot: number) => ({ zIndex: 3, ...frozenSx(slot, true) });
    const columnSlot =(columnIndex: number) => (columnIndex < pinnedCount ? firstColumnSlot + columnIndex : -1);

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

    // Row click handler: row click opens the view
    const handleRowClick = onRowClick || onViewRow;

    const renderActionButtons = (row: T, index: number) => {
        if (renderActions) {
            // Wrap custom actions so they follow the same alignment as the built-in ones
            return (
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent:
                            actionsAlign === 'left'
                                ? 'flex-start'
                                : actionsAlign === 'right'
                                ? 'flex-end'
                                : 'center',
                        width: '100%',
                    }}
                >
                    {renderActions(row, index)}
                </Box>
            );
        }
        return (
            <TableRowActions
                onView={onViewRow ? () => onViewRow(row) : undefined}
                onEdit={onEditRow ? () => onEditRow(row) : undefined}
                viewHref={getViewHref?.(row)}
                editHref={getEditHref?.(row)}
                onDelete={onDeleteRow && (canDeleteRow?.(row) ?? true) ? () => onDeleteRow(row) : undefined}
                viewTooltip={viewTooltip}
                editTooltip={editTooltip}
                deleteTooltip={deleteTooltip}
                align={actionsAlign}
            />
        );
    };

    // Actions cell renderer
    const renderActionsHeader = (slot = -1) => (
        <TableCell
            align={actionsAlign}
            ref={slot >= 0 ? registerHeaderCell(slot) : undefined}
            sx={{
                ...headerSx(slot),
                backgroundColor: 'var(--crm-table-header-bg, var(--mui-palette-background-subtle))',
                borderBottom: '1px solid var(--crm-table-header-border, var(--mui-palette-border-main))',
                color: 'var(--mui-palette-text-secondary)',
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
            ref={wrapperRef}
            // Page scroll: grow with the rows (never squeezed into a scroll box of its own).
            sx={{ position: 'relative', flex: pageScroll ? '1 0 auto' : 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }}
        >
        <ScrollArrow direction={-1} visible={canScrollLeft} onStart={startHold} onStop={stopHold} offset={frozenWidth} />
        <ScrollArrow direction={1} visible={canScrollRight} onStart={startHold} onStop={stopHold} />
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
            <Table
                stickyHeader={stickyHeader}
                size="small"
                sx={{
                    minWidth: 'max-content',
                    width: '100%',
                    tableLayout: 'auto',
                }}
            >
                {/* ── Table Header ───────────────────────────────────────────── */}
                <TableHead ref={headRef} sx={pageScroll ? pageScrollHeadSx : undefined}>
                    <TableRow sx={{ backgroundColor: 'var(--crm-table-header-bg, var(--mui-palette-background-subtle))' }}>
                        {/* Checkbox Column */}
                        {selectable && (
                            <TableCell
                                padding="checkbox"
                                ref={checkboxSlot >= 0 ? registerHeaderCell(checkboxSlot) : undefined}
                                sx={{
                                    ...headerSx(checkboxSlot),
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
                            const slot = columnSlot(columnIndex);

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
                                        ...headerSx(slot),
                                        backgroundColor: 'var(--crm-table-header-bg, var(--mui-palette-background-subtle))',
                                        borderBottom: '1px solid var(--crm-table-header-border, var(--mui-palette-border-main))',
                                        color: isSorted ? 'var(--crm-text-blue-900)' : 'var(--mui-palette-text-secondary)',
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
                    {!loading && data.map((row: T, index: number) => {
                        const rowId = keyExtractor(row, index);
                        const isSelected = isRowSelected(rowId);
                        const isActive = Boolean(activeRowId && activeRowId === rowId);
                        const rowHref = getRowHref?.(row);

                        return (
                            <TableRow
                                key={rowId}
                                hover
                                selected={isSelected || isActive}
                                onClick={
                                    handleRowClick || getRowHref
                                        ? (e) => {
                                              cancelPendingRowClick();
                                              // Ctrl / Cmd + click anywhere on the row opens the record's page in a new tab.
                                              if (e.ctrlKey || e.metaKey) {
                                                  const href = getRowHref?.(row);
                                                  if (href) {
                                                      window.open(href, '_blank', 'noopener');
                                                      return;
                                                  }
                                              }
                                              if (!handleRowClick) return;
                                              // Second click of a double-click: the cell selects its value instead.
                                              if (e.detail > 1) return;
                                              pendingRowClick.current = window.setTimeout(() => {
                                                  pendingRowClick.current = null;
                                                  handleRowClick(row);
                                              }, ROW_CLICK_DELAY_MS);
                                          }
                                        : undefined
                                }
                                sx={{
                                    // Explicit so frozen cells (background: inherit) cover what scrolls beneath them.
                                    backgroundColor: 'var(--crm-table-row-bg, var(--mui-palette-background-paper))',
                                    cursor: handleRowClick || getRowHref ? 'pointer' : 'default',
                                    transition: 'background-color 0.12s ease',
                                    // Opaque, and as specific as MUI's own `hover` rule (a translucent action.hover): frozen
                                    // cells inherit the row colour, so a translucent one let scrolled cells show through them.
                                    '&:hover, &.MuiTableRow-hover:hover': { backgroundColor: 'var(--crm-table-row-hover-bg, var(--mui-palette-background-subtle))' },
                                    ...(isActive && {
                                        backgroundColor: 'var(--mui-palette-primary-soft) !important',
                                        boxShadow: 'inset 3px 0 0 var(--mui-palette-primary-main)',
                                    }),
                                    '&.Mui-selected': {
                                        backgroundColor: 'var(--mui-palette-primary-soft) !important',
                                    },
                                    '&.Mui-selected:hover': {
                                        backgroundColor: 'var(--crm-blue-100) !important',
                                    },
                                }}
                            >
                                {/* Checkbox Cell */}
                                {selectable && (
                                    <TableCell
                                        padding="checkbox"
                                        sx={{ ...frozenSx(checkboxSlot, false), pl: 1.5, py: 1 }}
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        <Checkbox
                                            size="small"
                                            checked={isSelected}
                                            onChange={() => onToggleSelectRow?.(rowId)}
                                            onClick={(e) => e.stopPropagation()}
                                            sx={{
                                                p: 0.5,
                                                color: 'var(--crm-slate-300)',
                                                '&.Mui-checked': { color: 'var(--crm-text-blue-600)' },
                                            }}
                                        />
                                    </TableCell>
                                )}

                                {/* Actions Cell Left */}
                                {hasActions && actionsPosition === 'left' && (
                                    <TableCell
                                        align={actionsAlign}
                                        sx={{
                                            ...frozenSx(actionsSlot, false),
                                            py: 1,
                                            px: 1,
                                            borderBottom: '1px solid var(--mui-palette-border-light)',
                                            width: actionsWidth,
                                            minWidth: actionsWidth,
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        {renderActionButtons(row, index)}
                                    </TableCell>
                                )}

                                {/* Column Data Cells */}
                                {columns.map((col: DataTableColumn<T>, columnIndex: number) => {
                                    let cellContent: React.ReactNode = null;

                                    if (col.render) {
                                        cellContent = col.render(row, index);
                                    } else if (typeof col.accessor === 'function') {
                                        cellContent = col.accessor(row);
                                    } else if (col.accessor) {
                                        cellContent = (row as Record<string, React.ReactNode>)[
                                            String(col.accessor)
                                        ];
                                    } else {
                                        cellContent = (row as Record<string, React.ReactNode>)[col.id];
                                    }

                                    const cellRowHref = col.interactive ? undefined : rowHref;
                                    return (
                                        <TableCell
                                            key={col.id}
                                            align={col.align || 'left'}
                                            onDoubleClick={copyCell}
                                            sx={{
                                                // Anchors the row link; frozen cells' sticky position (below) does too.
                                                ...(cellRowHref && { position: 'relative' as const }),
                                                ...frozenSx(columnSlot(columnIndex), false),
                                                py: 1.2,
                                                fontSize: '0.8rem',
                                                color: 'var(--crm-slate-700)',
                                                borderBottom: '1px solid var(--mui-palette-border-light)',
                                            }}
                                        >
                                            {cellRowHref && <RowLink href={cellRowHref} />}
                                            {/* max-width on a <td> is ignored by auto table layout: cap an inner box instead. */}
                                            <Box
                                                sx={{
                                                    ...wrappingCellSx,
                                                    maxWidth: col.width ?? CELL_MAX_WIDTH,
                                                    ...(cellRowHref && rowLinkContentSx),
                                                }}
                                            >
                                                {cellContent}
                                            </Box>
                                        </TableCell>
                                    );
                                })}

                                {/* Actions Cell Right */}
                                {hasActions && actionsPosition === 'right' && (
                                    <TableCell
                                        align={actionsAlign}
                                        sx={{
                                            py: 1,
                                            px: 1,
                                            borderBottom: '1px solid var(--mui-palette-border-light)',
                                            width: actionsWidth,
                                            minWidth: actionsWidth,
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        {renderActionButtons(row, index)}
                                    </TableCell>
                                )}
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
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

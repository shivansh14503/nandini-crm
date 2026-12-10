'use client';

import React, { useState } from 'react';
import { Box, Button, Divider, Menu, MenuItem, Popper } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { tableCellIsText, tableCellPlaces, type TableEdit, type TableZone } from '@/lib/pdf-document';
import type { TableProps } from './tableDom';

/**
 * What can be done to a Table cell's row, column and merge (CRM-372): the same list behind the toolbar under the
 * selected cell on the page and the buttons in the panel.
 */

export type TableActionGroup = 'row' | 'column' | 'merge';

export interface TableCellAction {
    id: string;
    group: TableActionGroup;
    label: string;
    edit: TableEdit;
    danger?: boolean;
}

export const TABLE_ZONE_LABELS: Record<TableZone, string> = { head: 'Heading', body: 'Body', foot: 'Footer' };

/** Where a cell is, in words: "Heading row 1, column 2 (merged 2 × 1)". */
export function tableCellCaption(props: TableProps, cellId: string): string | null {
    const place = tableCellPlaces(props).get(cellId);
    if (!place) return null;
    const merged = place.colSpan > 1 || place.rowSpan > 1 ? ` (merged ${place.colSpan} × ${place.rowSpan})` : '';
    return `${TABLE_ZONE_LABELS[place.zone]} row ${place.row + 1}, column ${place.col + 1}${merged}`;
}

export function tableCellActions(props: TableProps, cellId: string): TableCellAction[] {
    const place = tableCellPlaces(props).get(cellId);
    if (!place) return [];
    const { zone, row, col } = place;
    const at = { zone, row };
    const actions: TableCellAction[] = [
        { id: 'rowAbove', group: 'row', label: 'Insert row above', edit: { kind: 'insertRow', zone, at: row, col } },
        { id: 'rowBelow', group: 'row', label: 'Insert row below', edit: { kind: 'insertRow', zone, at: row + place.rowSpan, col } },
        { id: 'rowDelete', group: 'row', label: 'Delete row', edit: { kind: 'deleteRow', zone, row, col }, danger: true },
        { id: 'colLeft', group: 'column', label: 'Insert column left', edit: { kind: 'insertColumn', at: col, row: at } },
        { id: 'colRight', group: 'column', label: 'Insert column right', edit: { kind: 'insertColumn', at: col + place.colSpan, row: at } },
        { id: 'colDelete', group: 'column', label: 'Delete column', edit: { kind: 'deleteColumn', col, row: at }, danger: true },
        { id: 'mergeRight', group: 'merge', label: 'Merge with the cell on the right', edit: { kind: 'merge', cellId, direction: 'right' } },
    ];
    if (zone !== 'body') actions.push({ id: 'mergeDown', group: 'merge', label: 'Merge with the cell below', edit: { kind: 'merge', cellId, direction: 'down' } });
    if (place.colSpan > 1 || place.rowSpan > 1) actions.push({ id: 'split', group: 'merge', label: 'Split merged cell', edit: { kind: 'split', cellId } });
    return actions;
}

const GROUP_LABELS: Record<TableActionGroup, string> = { row: 'Row', column: 'Column', merge: 'Merge' };

const toolButtonSx = {
    minWidth: 0,
    minHeight: 30,
    px: 1,
    py: 0.25,
    borderRadius: '6px',
    textTransform: 'none',
    fontSize: '0.74rem',
    fontWeight: 600,
    color: 'var(--crm-text-blue-700)',
    whiteSpace: 'nowrap',
    '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)' },
} as const;

/** Keeps presses and clicks on the toolbar (and its menus, rendered elsewhere) from reaching the block under it. */
const stop = {
    onPointerDown: (e: React.SyntheticEvent) => e.stopPropagation(),
    onTouchStart: (e: React.SyntheticEvent) => e.stopPropagation(),
    onClick: (e: React.SyntheticEvent) => e.stopPropagation(),
    onDoubleClick: (e: React.SyntheticEvent) => e.stopPropagation(),
};

function GroupMenu({ group, actions, onRun }: { group: TableActionGroup; actions: TableCellAction[]; onRun: (action: TableCellAction) => void }) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const items = actions.filter((a) => a.group === group);
    return (
        <>
            <Button size="small" aria-haspopup="menu" aria-expanded={Boolean(anchor)} onClick={(e) => setAnchor(e.currentTarget)} endIcon={<ExpandMoreRoundedIcon sx={{ fontSize: '16px !important' }} />} sx={toolButtonSx}>
                {GROUP_LABELS[group]}
            </Button>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} {...stop} slotProps={{ paper: { sx: { minWidth: 200 } } }}>
                {items.map((action, i) => [
                    action.danger && i > 0 ? <Divider key={`${action.id}-divider`} /> : null,
                    <MenuItem
                        key={action.id}
                        onClick={() => {
                            setAnchor(null);
                            onRun(action);
                        }}
                        sx={{ fontSize: '0.82rem', ...(action.danger ? { color: 'var(--mui-palette-error-main)' } : {}) }}
                    >
                        {action.label}
                    </MenuItem>,
                ])}
            </Menu>
        </>
    );
}

/**
 * The toolbar under the selected cell on the page: Row, Column and Merge menus, and Type text for a cell of fixed text.
 * It follows the cell through `anchor` (the cell is redrawn with the table, so it is looked up each time).
 */
/** What the toolbar's owner needs of its popper: to place it again after the table is redrawn. */
export interface PopperHandle {
    update: () => unknown;
}

export function TableCellToolbar({
    open,
    anchor,
    contextRef,
    popperRef,
    props,
    cellId,
    onRun,
    onType,
    onClear,
}: {
    open: boolean;
    anchor: () => HTMLElement | null;
    /** An element inside the canvas, so the toolbar follows the canvas when it scrolls. */
    contextRef: React.RefObject<HTMLElement | null>;
    popperRef: React.MutableRefObject<PopperHandle | null>;
    props: TableProps;
    cellId: string;
    onRun: (action: TableCellAction) => void;
    onType: () => void;
    onClear: () => void;
}) {
    const actions = tableCellActions(props, cellId);
    const cell = [...props.head, ...props.body, ...props.foot].flatMap((r) => r.cells).find((c) => c.id === cellId);
    const virtual = {
        getBoundingClientRect: () => anchor()?.getBoundingClientRect() ?? new DOMRect(),
        get contextElement() {
            return contextRef.current ?? undefined;
        },
    };
    if (!open || !actions.length || !cell) return null;
    return (
        <Popper
            open
            anchorEl={virtual}
            popperRef={(instance) => {
                popperRef.current = instance;
            }}
            placement="bottom-start"
            modifiers={[{ name: 'offset', options: { offset: [0, 6] } }, { name: 'flip', enabled: true }, { name: 'preventOverflow', options: { padding: 8 } }]} sx={{ zIndex: 1200 }}>
            <Box
                role="toolbar"
                aria-label="Cell actions"
                {...stop}
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 0.25,
                    p: 0.25,
                    maxWidth: 'calc(100vw - 16px)',
                    borderRadius: '8px',
                    backgroundColor: 'var(--mui-palette-background-paper)',
                    border: '1px solid var(--mui-palette-primary-softBorder)',
                    boxShadow: '0 4px 12px rgb(15 23 42 / 0.12)',
                    fontFamily: 'Inter, "Segoe UI", Arial, sans-serif',
                }}
            >
                {tableCellIsText(cell) && (
                    <Button size="small" onClick={onType} sx={toolButtonSx}>
                        Type text
                    </Button>
                )}
                {(['row', 'column', 'merge'] as const).map((group) => (
                    <GroupMenu key={group} group={group} actions={actions} onRun={onRun} />
                ))}
                {(cell.parts.length > 0 || cell.style) && (
                    <Button size="small" onClick={onClear} sx={{ ...toolButtonSx, color: 'var(--mui-palette-error-main)', '&:hover': { backgroundColor: 'var(--mui-palette-error-soft)' } }}>
                        Clear
                    </Button>
                )}
            </Box>
        </Popper>
    );
}

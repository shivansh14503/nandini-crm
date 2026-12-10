'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box, Portal, Typography } from '@mui/material';
import type { Block, LineItemsDragItem, LineItemsDrop } from '@/lib/pdf-document';
import { useDropTarget } from '../dnd/BuilderDnd';
import { useBuilder, useBuilderEnv } from '../state/builderState';
import { useLineItemsDrop } from '../state/useLineItemsDrop';
import { cellPartAt, clearMarks, columnKeyOf, dropAt, lineItemsTable, MARK, markColumn, markDrop } from './lineItemsDom';

/**
 * Working on a selected Line items table on the page (CRM-370): a click on a heading or cell selects that column (the
 * panel opens it), a heading drags its column, a field printed in a cell drags that field. Dropped next to a heading
 * it becomes / moves a column there; dropped on a column's cells it prints in them (a column dragged there is folded
 * in). Fields from the panel land the same way (BuilderDnd). Touch drags start on the headings and fields of the
 * selected table only, so the rest of the page still scrolls; the panel's lists and menus do the same without dragging.
 */

const ACCENT = '#2563eb';
/** Pointer travel before a press becomes a drag (px), as the builder's other drags. */
const DRAG_DISTANCE = 6;

/** What is dragged by itself on a selected table: a column's heading, a field in a cell. */
const HANDLES = 'th[data-col], td > div, td > span';

/** Styles of the marks lineItemsDom puts on the table's cells, plus grab handles on a selected table. */
export function lineItemsMarkSx(handles: boolean): Record<string, object> {
    const line = (side: 'left' | 'right') => `inset ${side === 'left' ? 3 : -3}px 0 0 ${ACCENT}`;
    return {
        [`& .${MARK.focus}`]: { boxShadow: `inset 2px 0 0 ${ACCENT}, inset -2px 0 0 ${ACCENT}, inset 0 0 0 9999px rgba(37, 99, 235, 0.07)` },
        [`& .${MARK.before}`]: { boxShadow: line('left') },
        [`& .${MARK.after}`]: { boxShadow: line('right') },
        [`& .${MARK.into}`]: { boxShadow: `inset 0 0 0 2px ${ACCENT}, inset 0 0 0 9999px rgba(37, 99, 235, 0.14)` },
        [`& .${MARK.source}`]: { opacity: 0.4 },
        ...(handles ? { [HANDLES.split(', ').map((handle) => `& ${handle}`).join(', ')]: { cursor: 'grab', touchAction: 'none' } } : {}),
    };
}

export function useLineItemsCanvas({ block, selected, disabled, contentRef, html }: { block: Block; selected: boolean; disabled: boolean; contentRef: React.RefObject<HTMLDivElement | null>; html: string }) {
    const { focusedItem } = useBuilder();
    const { context } = useBuilderEnv();
    const isTable = block.type === 'lineItems';
    const focusKey = isTable && selected && focusedItem?.blockId === block.id ? focusedItem.key : null;
    const target = useDropTarget();
    const panelDrop = isTable && target?.kind === 'lineItems' && target.blockId === block.id ? target.drop : null;
    const panelDropKey = panelDrop ? JSON.stringify(panelDrop) : '';
    const suppressClick = useRef(false);
    const [ghost, setGhost] = useState<{ x: number; y: number; label: string } | null>(null);

    // Marks follow the state: the focused column, and where a field from the panel would land. They are put back
    // whenever the table's HTML is redrawn.
    useLayoutEffect(() => {
        const table = isTable ? lineItemsTable(contentRef.current) : null;
        if (!table) return;
        clearMarks(table, [MARK.focus]);
        if (focusKey) markColumn(table, focusKey, MARK.focus);
        markDrop(table, panelDropKey ? (JSON.parse(panelDropKey) as LineItemsDrop) : null);
    }, [isTable, contentRef, html, focusKey, panelDropKey]);

    const columnsRef = useRef(isTable ? block.props.columns : []);
    useEffect(() => {
        columnsRef.current = block.type === 'lineItems' ? block.props.columns : [];
    });

    const dropOnTable = useLineItemsDrop();
    const apply = (item: LineItemsDragItem, drop: LineItemsDrop) => dropOnTable(block.id, item, drop);

    /** Stops the running drag (listeners off, marks cleared); `commit` applies its drop. */
    const stopDrag = useRef<((commit: boolean) => void) | null>(null);
    // A drag still running when the block goes away (deleted, undone) is dropped.
    useEffect(() => () => stopDrag.current?.(false), []);

    /** Capture phase, so a press on a heading or a cell's field drags that and not the whole block. */
    const onPointerDownCapture = (e: React.PointerEvent) => {
        if (!isTable || !selected || disabled || e.button !== 0 || stopDrag.current) return;
        const table = lineItemsTable(contentRef.current);
        const el = e.target as Element;
        if (!table || el.closest('[contenteditable="true"]')) return;
        let item: LineItemsDragItem | null = null;
        let label = '';
        let source: HTMLElement | null = null;
        const heading = el.closest<HTMLElement>('th[data-col]');
        if (heading && table.contains(heading)) {
            item = { kind: 'column', key: heading.dataset.col ?? '' };
            label = heading.textContent ?? '';
        } else {
            const items = Array.isArray(context.lineItems) ? (context.lineItems as Record<string, unknown>[]) : [];
            const part = cellPartAt(table, el, columnsRef.current, items);
            if (part) {
                item = { kind: 'part', columnKey: part.columnKey, partId: part.partId };
                label = (part.element.textContent ?? '').trim();
                source = part.element;
            }
        }
        if (!item) return;
        e.stopPropagation();
        const dragged = item;
        const ghostLabel = label.length > 40 ? `${label.slice(0, 40)}…` : label || 'Field';
        const { pointerId, clientX: startX, clientY: startY } = e;
        let dragging = false;
        let drop: LineItemsDrop | null = null;

        const onMove = (ev: PointerEvent) => {
            const current = lineItemsTable(contentRef.current);
            if (ev.pointerId !== pointerId || !current) return;
            if (!dragging) {
                if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_DISTANCE) return;
                dragging = true;
                if (dragged.kind === 'column') markColumn(current, dragged.key, MARK.source);
                else source?.classList.add(MARK.source);
            }
            ev.preventDefault();
            window.getSelection()?.removeAllRanges();
            drop = dropAt(current, ev.clientX, ev.clientY);
            // Dropping where it already is does nothing: no mark.
            if (drop && ((dragged.kind === 'column' && drop.key === dragged.key) || (dragged.kind === 'part' && drop.zone === 'cell' && drop.key === dragged.columnKey))) drop = null;
            markDrop(current, drop);
            setGhost({ x: ev.clientX, y: ev.clientY, label: ghostLabel });
        };
        const onUp = (ev: PointerEvent) => {
            if (ev.pointerId === pointerId) stop(true);
        };
        const onCancel = () => stop(false);
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key === 'Escape' && dragging) {
                ev.stopPropagation();
                stop(false);
            }
        };
        const stop = (commit: boolean) => {
            stopDrag.current = null;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onCancel);
            window.removeEventListener('keydown', onKey, true);
            const current = lineItemsTable(contentRef.current);
            if (current) {
                clearMarks(current, [MARK.source]);
                markDrop(current, null);
            }
            source?.classList.remove(MARK.source);
            if (!dragging) return;
            setGhost(null);
            // The click that follows the release must not select another column.
            suppressClick.current = true;
            window.setTimeout(() => (suppressClick.current = false), 0);
            if (commit && drop) apply(dragged, drop);
        };
        stopDrag.current = stop;
        window.addEventListener('pointermove', onMove, { passive: false });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel);
        window.addEventListener('keydown', onKey, true);
    };

    /** The column a click on the table is in, to select it; false when the click ended a drag. */
    const clickedColumn = (eventTarget: EventTarget): string | null | false => {
        if (suppressClick.current) {
            suppressClick.current = false;
            return false;
        }
        const table = isTable ? lineItemsTable(contentRef.current) : null;
        if (!table || !(eventTarget instanceof Element)) return null;
        return columnKeyOf(table, eventTarget.closest('th, td'));
    };

    const ghostView = ghost ? (
        <Portal>
            <Box
                aria-hidden
                sx={{
                    position: 'fixed',
                    left: ghost.x + 12,
                    top: ghost.y + 12,
                    zIndex: 2000,
                    px: 1.25,
                    py: 0.6,
                    borderRadius: '8px',
                    backgroundColor: 'var(--crm-fill-blue-700)',
                    color: '#fff',
                    boxShadow: '0 6px 18px rgba(15,23,42,0.25)',
                    pointerEvents: 'none',
                }}
            >
                <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, whiteSpace: 'nowrap' }}>{ghost.label}</Typography>
            </Box>
        </Portal>
    ) : null;

    /** A finger on a heading or a cell's field drags that (above), so its long press must not drag the block as well. */
    const onTouchStartCapture = (e: React.TouchEvent) => {
        if (isTable && selected && !disabled && (e.target as Element).closest(HANDLES)) e.stopPropagation();
    };

    return { onPointerDownCapture, onTouchStartCapture, clickedColumn, ghostView };
}

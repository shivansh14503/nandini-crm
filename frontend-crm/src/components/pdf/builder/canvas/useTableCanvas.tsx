'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';
import DragIndicatorRoundedIcon from '@mui/icons-material/DragIndicatorRounded';
import { tableCellIsText, tableCellNeighbour, tableCellPlaces, TABLE_ZONES, type Block, type TableZone } from '@/lib/pdf-document';
import { useBuilder, useBuilderEnv } from '../state/builderState';
import { isTyping } from '../state/keyboard';
import { useTableEdit } from '../state/useTableEdit';
import { OWN_DRAG_ATTR } from './canvasDom';
import { TableCellToolbar, type PopperHandle } from './tableActions';
import { cellElements, cellIdAt, columnEdgeAt, markCell, measureTable, rowSlotAt, TABLE_MARK, tableElement, type TableLayout, type TableProps } from './tableDom';

/**
 * Working on a selected Table block on the page (CRM-372). A click selects a cell (outlined, its toolbar under it, its
 * parts in the panel); the arrow keys move between cells, Alt + arrows move its row or column, Enter (or a double
 * click, or Type text) types its text, Delete clears it, Esc leaves it. The lines between columns drag to resize them;
 * the grips on the selected cell's column and row drag to move them. Touch: tap a cell, use its toolbar; the grips and
 * lines take touch drags (`touch-action: none`) while the rest of the page still scrolls.
 */

const ACCENT = '#2563eb';
const DRAG_DISTANCE = 6;

/** The selected cell's outline (all its printed copies). */
export const tableMarkSx = { [`& .${TABLE_MARK.focus}`]: { boxShadow: `inset 0 0 0 2px ${ACCENT}`, backgroundColor: 'rgba(37, 99, 235, 0.06)' } };

const pct = (fraction: number) => `${fraction * 100}%`;

type MoveDrag = { kind: 'column'; edge: number } | { kind: 'row'; y: number } | null;

const findCell = (props: TableProps, id: string) => [...props.head, ...props.body, ...props.foot].flatMap((r) => r.cells).find((c) => c.id === id) ?? null;

/** The row a row moves to with Alt + ↑ / ↓: one place up or down, into the previous / next part at its edge. */
function rowStep(props: TableProps, zone: TableZone, row: number, down: boolean): { toZone: TableZone; to: number } | null {
    if (!down && row > 0) return { toZone: zone, to: row - 1 };
    if (down && row < props[zone].length - 1) return { toZone: zone, to: row + 1 };
    const z = TABLE_ZONES.indexOf(zone) + (down ? 1 : -1);
    const toZone = TABLE_ZONES[z];
    if (!toZone) return null;
    return { toZone, to: down ? 0 : props[toZone].length };
}

export function useTableCanvas({ block, selected, disabled, contentRef, html }: { block: Block; selected: boolean; disabled: boolean; contentRef: React.RefObject<HTMLDivElement | null>; html: string }) {
    const { focusedItem, focusItem } = useBuilder();
    const { notify } = useBuilderEnv();
    const tableEdit = useTableEdit();
    const isTable = block.type === 'table';
    const props = isTable ? block.props : null;
    const focusId = isTable && selected && focusedItem?.blockId === block.id ? focusedItem.key : null;
    const [layout, setLayout] = useState<TableLayout | null>(null);
    const [editingCell, setEditingCell] = useState<string | null>(null);
    const [moveDrag, setMoveDrag] = useState<MoveDrag>(null);
    const suppressClick = useRef(false);
    const popperRef = useRef<PopperHandle | null>(null);
    const active = isTable && selected && !disabled;

    const propsRef = useRef(props);
    useEffect(() => {
        propsRef.current = props;
    });

    // Marks and measurements follow every redraw of the table.
    useLayoutEffect(() => {
        const table = isTable ? tableElement(contentRef.current) : null;
        if (!table) return;
        markCell(table, focusId);
        popperRef.current?.update();
    }, [isTable, contentRef, html, focusId]);

    useLayoutEffect(() => {
        const content = contentRef.current;
        const table = active ? tableElement(content) : null;
        const box = content?.parentElement;
        if (!table || !box || !propsRef.current) {
            setLayout(null);
            return;
        }
        const measure = () => {
            if (propsRef.current) setLayout(measureTable(box, table, propsRef.current));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(table);
        return () => observer.disconnect();
    }, [active, contentRef, html]);

    const run = useCallback((change: Parameters<typeof tableEdit>[1], options?: { coalesceKey?: string }) => tableEdit(block.id, change, options), [tableEdit, block.id]);

    /** Types a cell's text on the page: Enter or a click away saves, Shift + Enter starts a new line, Esc cancels. */
    const startTyping = useCallback(
        (cellId: string) => {
            const current = propsRef.current;
            const table = tableElement(contentRef.current);
            const cell = current ? findCell(current, cellId) : null;
            const el = table ? cellElements(table, cellId)[0] : null;
            if (!cell || !el || disabled) return;
            if (!tableCellIsText(cell)) {
                notify('This cell prints fields: change what it prints in the panel.', 'info');
                return;
            }
            const before = el.innerHTML;
            setEditingCell(cellId);
            el.contentEditable = 'plaintext-only';
            if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
            el.innerText = cell.parts.map((p) => (p.kind === 'text' ? p.text : '')).join('\n');
            el.style.outline = `2px solid ${ACCENT}`;
            el.style.outlineOffset = '-2px';
            el.style.cursor = 'text';
            el.focus();
            const range = document.createRange();
            range.selectNodeContents(el);
            const sel = window.getSelection();
            sel?.removeAllRanges();
            sel?.addRange(range);
            const finish = (save: boolean) => {
                el.removeEventListener('keydown', onKey);
                el.removeEventListener('blur', onBlur);
                const text = el.innerText;
                el.contentEditable = 'false';
                el.style.outline = '';
                el.style.outlineOffset = '';
                el.style.cursor = '';
                // Back to what the renderer drew; a saved change redraws the table.
                el.innerHTML = before;
                setEditingCell(null);
                if (save) run({ kind: 'text', cellId, text });
            };
            const onKey = (ev: KeyboardEvent) => {
                ev.stopPropagation();
                if (ev.key === 'Enter' && !ev.shiftKey) {
                    ev.preventDefault();
                    finish(true);
                } else if (ev.key === 'Escape') {
                    ev.preventDefault();
                    finish(false);
                }
            };
            const onBlur = () => finish(true);
            el.addEventListener('keydown', onKey);
            el.addEventListener('blur', onBlur);
        },
        [contentRef, disabled, notify, run],
    );

    // Keys on the selected cell (not while typing in a box or a menu has focus).
    useEffect(() => {
        if (!active || !focusId || editingCell) return;
        const onKey = (e: KeyboardEvent) => {
            const current = propsRef.current;
            const blockEl = contentRef.current?.parentElement;
            const target = e.target as Node | null;
            if (!current || isTyping(e.target) || (target !== document.body && !(target && blockEl?.contains(target)))) return;
            const place = tableCellPlaces(current).get(focusId);
            if (!place) return;
            const arrows: Record<string, 'left' | 'right' | 'up' | 'down'> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
            const direction = arrows[e.key];
            const handled = () => {
                e.preventDefault();
                e.stopPropagation();
            };
            if (direction && e.altKey) {
                handled();
                if (direction === 'left' || direction === 'right') {
                    const to = direction === 'left' ? place.col - 1 : place.col + 1;
                    if (to >= 0 && to < current.columns.length) run({ kind: 'moveColumn', col: place.col, to });
                } else {
                    const step = rowStep(current, place.zone, place.row, direction === 'down');
                    if (step) run({ kind: 'moveRow', zone: place.zone, row: place.row, ...step });
                }
            } else if (direction && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                handled();
                const next = tableCellNeighbour(current, focusId, direction);
                if (next) focusItem(block.id, next);
            } else if (e.key === 'Enter' || e.key === 'F2') {
                handled();
                startTyping(focusId);
            } else if (e.key === 'Delete' || e.key === 'Backspace') {
                handled();
                run({ kind: 'clear', cellId: focusId });
            } else if (e.key === 'Escape') {
                handled();
                focusItem(block.id, null);
            }
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [active, focusId, editingCell, contentRef, run, focusItem, block.id, startTyping]);

    /** The cell a click on the table is in, to select it; false when the click ended a drag. */
    const clickedCell = (target: EventTarget): string | null | false => {
        if (suppressClick.current) {
            suppressClick.current = false;
            return false;
        }
        const table = isTable ? tableElement(contentRef.current) : null;
        return table ? cellIdAt(table, target) : null;
    };

    const typeAt = (target: EventTarget) => {
        const table = isTable ? tableElement(contentRef.current) : null;
        const id = table ? cellIdAt(table, target) : null;
        if (id) startTyping(id);
    };

    // ── Resizing columns: the line between two columns, dragged, shares their width between them.
    const startResize = (e: React.PointerEvent<HTMLElement>, edge: number) => {
        const table = tableElement(contentRef.current);
        if (!layout || !table || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const width = table.getBoundingClientRect().width;
        const start = layout.edges.slice(1).map((x, i) => (x - layout.edges[i]) * 100);
        const pair = start[edge - 1] + start[edge];
        const handle = e.currentTarget;
        handle.setPointerCapture(e.pointerId);
        const onMove = (ev: PointerEvent) => {
            const delta = ((ev.clientX - startX) / width) * 100;
            const left = Math.min(Math.max(start[edge - 1] + delta, 2), pair - 2);
            const widths = [...start];
            widths[edge - 1] = left;
            widths[edge] = pair - left;
            run({ kind: 'columnWidths', widths }, { coalesceKey: `table-resize:${block.id}:${edge}` });
        };
        const onUp = () => {
            handle.removeEventListener('pointermove', onMove);
            handle.removeEventListener('pointerup', onUp);
            handle.removeEventListener('pointercancel', onUp);
        };
        handle.addEventListener('pointermove', onMove);
        handle.addEventListener('pointerup', onUp);
        handle.addEventListener('pointercancel', onUp);
    };

    // ── Moving the selected cell's column or row by its grip.
    const startMove = (e: React.PointerEvent<HTMLElement>, kind: 'column' | 'row') => {
        const table = tableElement(contentRef.current);
        const current = propsRef.current;
        const place = current && focusId ? tableCellPlaces(current).get(focusId) : null;
        if (!layout || !table || !place || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const handle = e.currentTarget;
        handle.setPointerCapture(e.pointerId);
        const { clientX: startX, clientY: startY } = e;
        let dragging = false;
        let drop: { col: number } | { zone: TableZone; index: number } | null = null;
        const onMove = (ev: PointerEvent) => {
            if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_DISTANCE) return;
            dragging = true;
            if (kind === 'column') {
                const edge = columnEdgeAt(table, layout, ev.clientX);
                drop = { col: edge };
                setMoveDrag({ kind: 'column', edge: layout.edges[edge] });
            } else {
                const slot = rowSlotAt(table, layout, ev.clientY);
                drop = slot ? { zone: slot.zone, index: slot.index } : null;
                setMoveDrag(slot ? { kind: 'row', y: slot.y } : null);
            }
        };
        const onUp = (ev: PointerEvent) => {
            handle.removeEventListener('pointermove', onMove);
            handle.removeEventListener('pointerup', onUp);
            handle.removeEventListener('pointercancel', onUp);
            setMoveDrag(null);
            if (!dragging || ev.type === 'pointercancel' || !drop) return;
            suppressClick.current = true;
            window.setTimeout(() => (suppressClick.current = false), 0);
            if ('col' in drop) {
                const to = drop.col > place.col ? drop.col - 1 : drop.col;
                if (to !== place.col) run({ kind: 'moveColumn', col: place.col, to });
            } else {
                const same = drop.zone === place.zone;
                const to = same && drop.index > place.row ? drop.index - 1 : drop.index;
                if (!same || to !== place.row) run({ kind: 'moveRow', zone: place.zone, row: place.row, toZone: drop.zone, to });
            }
        };
        handle.addEventListener('pointermove', onMove);
        handle.addEventListener('pointerup', onUp);
        handle.addEventListener('pointercancel', onUp);
    };

    const place = props && focusId ? tableCellPlaces(props).get(focusId) : undefined;
    const rowBand = place && layout ? layout.rows.find((r) => r.zone === place.zone && r.row === place.row) : undefined;
    const gripSx = {
        position: 'absolute',
        width: 22,
        height: 22,
        borderRadius: '6px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#fff',
        border: `1px solid ${ACCENT}`,
        color: ACCENT,
        cursor: 'grab',
        touchAction: 'none',
        pointerEvents: 'auto',
        boxShadow: '0 2px 6px rgba(15,23,42,0.18)',
        transform: 'translate(-50%, -50%)',
        zIndex: 2,
    } as const;

    const overlay =
        active && layout && props ? (
            <Box aria-hidden={false} {...{ [OWN_DRAG_ATTR]: '' }} sx={{ position: 'absolute', left: pct(layout.box.left), top: pct(layout.box.top), width: pct(layout.box.width), height: pct(layout.box.height), pointerEvents: 'none', zIndex: 12 }}>
                {layout.edges.slice(1, -1).map((x, i) => (
                    <Box
                        key={props.columns[i + 1]?.id ?? i}
                        role="separator"
                        aria-orientation="vertical"
                        aria-label={`Resize columns ${i + 1} and ${i + 2}`}
                        onPointerDown={(e) => startResize(e, i + 1)}
                        onClick={(e) => e.stopPropagation()}
                        sx={{
                            position: 'absolute',
                            top: 0,
                            bottom: 0,
                            left: `calc(${pct(x)} - 5px)`,
                            width: 10,
                            cursor: 'col-resize',
                            pointerEvents: 'auto',
                            touchAction: 'none',
                            display: 'flex',
                            justifyContent: 'center',
                            '&::after': { content: '""', width: 2, height: '100%', backgroundColor: ACCENT, opacity: 0, borderRadius: 1, transition: 'opacity 120ms' },
                            '&:hover::after, &:active::after': { opacity: 0.8 },
                        }}
                    />
                ))}
                {place && !editingCell && (
                    <>
                        <Box
                            role="button"
                            aria-label="Drag to move this column"
                            title="Drag to move this column (Alt + ← / →)"
                            onPointerDown={(e) => startMove(e, 'column')}
                            onClick={(e) => e.stopPropagation()}
                            sx={{ ...gripSx, left: pct((layout.edges[place.col] + layout.edges[place.col + place.colSpan]) / 2), top: 0 }}
                        >
                            <DragIndicatorRoundedIcon sx={{ fontSize: 16, transform: 'rotate(90deg)' }} />
                        </Box>
                        {rowBand && (
                            <Box
                                role="button"
                                aria-label="Drag to move this row"
                                title="Drag to move this row (Alt + ↑ / ↓)"
                                onPointerDown={(e) => startMove(e, 'row')}
                                onClick={(e) => e.stopPropagation()}
                                sx={{ ...gripSx, left: 0, top: pct((rowBand.top + rowBand.bottom) / 2) }}
                            >
                                <DragIndicatorRoundedIcon sx={{ fontSize: 16 }} />
                            </Box>
                        )}
                    </>
                )}
                {moveDrag?.kind === 'column' && <Box sx={{ position: 'absolute', top: -4, bottom: -4, left: `calc(${pct(moveDrag.edge)} - 2px)`, width: 4, borderRadius: 2, backgroundColor: ACCENT }} />}
                {moveDrag?.kind === 'row' && <Box sx={{ position: 'absolute', left: -4, right: -4, top: `calc(${pct(moveDrag.y)} - 2px)`, height: 4, borderRadius: 2, backgroundColor: ACCENT }} />}
            </Box>
        ) : null;

    const toolbar =
        active && props && focusId ? (
            <TableCellToolbar
                open={!editingCell && !moveDrag}
                anchor={() => {
                    const table = tableElement(contentRef.current);
                    return table ? (cellElements(table, focusId)[0] ?? null) : null;
                }}
                contextRef={contentRef}
                popperRef={popperRef}
                props={props}
                cellId={focusId}
                onRun={(action) => run(action.edit)}
                onType={() => startTyping(focusId)}
                onClear={() => run({ kind: 'clear', cellId: focusId })}
            />
        ) : null;

    return { clickedCell, typeAt, editing: Boolean(editingCell), overlay, toolbar };
}

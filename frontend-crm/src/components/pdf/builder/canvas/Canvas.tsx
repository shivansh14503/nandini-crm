'use client';

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { Box, Tooltip, Typography } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import SyncRoundedIcon from '@mui/icons-material/SyncRounded';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import {
    bandBaseCss,
    bandMarginMm,
    BLOCK_LABELS,
    blockCss,
    blockName,
    columnCss,
    DEFAULT_PDF_FONT,
    firstPageTopMm,
    fontStack,
    isLocked,
    PAGE_DIMENSIONS_MM,
    renderBlockContent,
    sectionCss,
    sectionName,
    type Band,
    type Block,
    type Column,
    type PdfDocument,
    type Section,
    type SectionPages,
    type Theme,
    printsOnPage,
    SECTION_PAGES_LABELS,
    watermarkCss,
    withPaletteColors,
} from '@/lib/pdf-document';
import './canvasFonts';
import { useActiveDrag, useDropTarget, type DragSource, type DropZone } from '../dnd/BuilderDnd';
import { useBuilder, useBuilderEnv } from '../state/builderState';
import { BAND_LABELS, findBlock, holdsSelection, removeColumn, resizeColumnPair, setSpacing } from '../state/docOps';
import { InlineTextEditor } from '../richtext/InlineTextEditor';
import { CANVAS_SCROLL_ATTR, LAYER_HOVER_ATTR, OWN_DRAG_ATTR } from './canvasDom';
import { cssToStyle, useMergedRef } from './cssToStyle';
import { ElementTag, ElementToolbar, SelectionToolbar } from './ElementToolbar';
import { ImageResizer } from './ImageResizer';
import { DragValue, SpacingHandles } from './SpacingHandles';
import { lineItemsMarkSx, useLineItemsCanvas } from './useLineItemsCanvas';
import { tableMarkSx, useTableCanvas } from './useTableCanvas';

/**
 * The live page: header / body / footer bands of sections → columns → blocks, each block drawn with the same
 * renderer the PDF uses (editor mode: empty values show as placeholders). Click selects, drag moves, the bars
 * between columns resize them. A Columns block (CRM-404) is drawn as live columns of blocks, like a section's.
 */

const ACCENT = '#2563eb';
const UI_FONT = 'Inter, "Segoe UI", Arial, sans-serif';

const InsertBar = ({ position = 'top' }: { position?: 'top' | 'static' | 'left' | 'right' }) => (
    <Box
        aria-hidden
        sx={
            position === 'top'
                ? { position: 'absolute', left: 0, right: 0, top: -2.5, height: 4, borderRadius: 2, backgroundColor: ACCENT, zIndex: 25, pointerEvents: 'none' }
                : position === 'static'
                  ? { height: 4, borderRadius: 2, backgroundColor: ACCENT, my: 0.25, pointerEvents: 'none' }
                  : { position: 'absolute', top: 0, bottom: 0, [position]: -2.5, width: 4, borderRadius: 2, backgroundColor: ACCENT, zIndex: 25, pointerEvents: 'none' }
        }
    />
);

// ─── Block ──────────────────────────────────────────────────────────────────────

/** Marks a block whose text is being typed in on the page. */
const TYPING_ATTR = 'data-typing';

type DragListeners = ReturnType<typeof useDraggable>['listeners'];

/**
 * Blocks sit inside Columns blocks, so a press or a key in a block also reaches the blocks around it. A block is
 * dragged from its own area only: not from a block inside it that is being typed in (selecting text there would move
 * the block around it) or from a handle with a drag of its own (`OWN_DRAG_ATTR`), and by keyboard only while the
 * block itself has focus.
 */
function ownAreaOnly(listeners: DragListeners): DragListeners {
    if (!listeners) return listeners;
    const own = (e: React.SyntheticEvent<HTMLElement>): boolean => {
        const target = e.target as Element;
        return e.currentTarget.contains(target) && !target.closest(`[${TYPING_ATTR}], [${OWN_DRAG_ATTR}]`);
    };
    return {
        ...listeners,
        onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
            if (own(e)) listeners.onPointerDown?.(e);
        },
        onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
            if (own(e)) listeners.onTouchStart?.(e);
        },
        onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
            if (e.target === e.currentTarget) listeners.onKeyDown?.(e);
        },
    };
}

/** Marks a locked (CRM-430) or synced (CRM-431) section or block on the page. */
function PartBadges({ part, name }: { part: Section | Block; name: string }) {
    if (!part.locked && !part.synced) return null;
    return (
        <Box sx={{ position: 'absolute', top: 0, left: 0, zIndex: 5, display: 'flex', gap: '2px', color: '#64748b', '& svg': { fontSize: 12 } }}>
            {part.locked && (
                <Tooltip title={`${name} is locked: unlock it to change it`} arrow>
                    <LockOutlinedIcon aria-label="Locked" />
                </Tooltip>
            )}
            {part.synced && (
                <Tooltip title="Synced with the library: Update everywhere sends changes to every template that uses it" arrow>
                    <SyncRoundedIcon aria-label="Synced" />
                </Tooltip>
            )}
        </Box>
    );
}

/** What double-clicking a locked part says. */
const lockedNote = (name: string, own: boolean) => (own ? `"${name}" is locked. Unlock it to change it.` : `"${name}" sits in a locked part. Unlock that to change it.`);

const BlockView = memo(function BlockView({ block, column, index, band, theme }: { block: Block; column: Column; index: number; band: Band; theme: Theme }) {
    const { doc, selection, also, select, toggleSelect, edit, editingBlockId, setEditingBlock, focusItem } = useBuilder();
    const { context, renderOptions, readOnly, saveToLibrary, notify } = useBuilderEnv();
    // Locked, or inside a locked section / Columns block (CRM-430): shown and selectable, but not changed here.
    const locked = isLocked(doc, block.id);
    const frozen = readOnly || locked;
    const target = useDropTarget();
    const selected = selection?.kind === 'block' && selection.id === block.id;
    /** Selected along with other blocks: outlined, but only the block clicked last carries the tools. */
    const several = selection?.kind === 'block' && also.length > 0;
    const alsoSelected = several && also.some((item) => item.id === block.id);
    const alone = selected && !several;
    const editing = editingBlockId === block.id && (block.type === 'title' || block.type === 'text') && !frozen;
    const [editingLabel, setEditingLabel] = useState(false);

    const contentRef = useRef<HTMLDivElement>(null);
    // A Columns block is drawn as live columns (below), not from the renderer's HTML: only "empty" is asked of it.
    const { html, empty } =
        block.type === 'columns' ? { html: '', empty: Boolean(block.hideIfEmpty) && renderBlockContent(block, context, theme, renderOptions).empty } : renderBlockContent(block, context, theme, renderOptions);
    const childSelected = block.type === 'columns' && holdsSelection(block.props.columns, selection);
    const gridTools = useTableCanvas({ block, selected: alone, disabled: frozen || editing, contentRef, html });
    const typing = editing || editingLabel || gridTools.editing;

    const { attributes, listeners, setNodeRef: setDragRef, isDragging } = useDraggable({
        id: `block:${block.id}`,
        data: { source: 'canvas-block', blockId: block.id, blockType: block.type } satisfies DragSource,
        disabled: frozen || typing,
    });
    const dragListeners = useMemo(() => ownAreaOnly(listeners), [listeners]);

    /**
     * Line-items column headings and totals row labels are edited in place: the cell becomes editable, Enter / click
     * away saves, Esc cancels. Item values come from each quotation, so they can't be edited here.
     */
    const editTableLabel = (eventTarget: HTMLElement) => {
        if (block.type !== 'lineItems' && block.type !== 'totals') return false;
        const cell = eventTarget.closest<HTMLElement>('th[data-col], th[data-total]');
        if (!cell) {
            if (eventTarget.closest('td')) {
                notify(
                    block.type === 'lineItems'
                        ? 'Item values come from each quotation, so they are edited on the quotation. Here you can drag a heading to move its column, drag a heading or a field onto another column to print it in that column’s cells, and double-click a heading to rename it.'
                        : 'Amounts come from each quotation. Double-click a label (e.g. “Grand Total”) to rename it.',
                    'info',
                );
            }
            return true;
        }
        const colKey = cell.dataset.col;
        const totalKey = cell.dataset.total;
        const original = cell.textContent ?? '';
        setEditingLabel(true);
        cell.contentEditable = 'true';
        cell.style.outline = `2px solid ${ACCENT}`;
        cell.style.cursor = 'text';
        cell.focus();
        const range = document.createRange();
        range.selectNodeContents(cell);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);

        const finish = (save: boolean) => {
            cell.removeEventListener('keydown', onKey);
            cell.removeEventListener('blur', onBlur);
            cell.contentEditable = 'false';
            cell.style.outline = '';
            cell.style.cursor = '';
            setEditingLabel(false);
            const text = (cell.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
            if (!save || text === original.trim()) {
                cell.textContent = original;
                return;
            }
            edit((d) => {
                const at = findBlock(d, block.id);
                if (at?.block.type === 'lineItems' && colKey) {
                    const col = at.block.props.columns.find((c) => c.key === colKey);
                    if (col) col.label = text;
                } else if (at?.block.type === 'totals' && totalKey) {
                    const row = at.block.props.rows.find((r) => r.key === totalKey);
                    if (row) row.label = text;
                }
            });
        };
        const onKey = (ev: KeyboardEvent) => {
            ev.stopPropagation();
            if (ev.key === 'Enter') {
                ev.preventDefault();
                finish(true);
                cell.blur();
            } else if (ev.key === 'Escape') {
                ev.preventDefault();
                finish(false);
                cell.blur();
            }
        };
        const onBlur = () => finish(true);
        cell.addEventListener('keydown', onKey);
        cell.addEventListener('blur', onBlur);
        return true;
    };
    const { setNodeRef: setDropRef } = useDroppable({ id: `drop-block:${block.id}`, data: { target: 'block', blockId: block.id, columnId: column.id, blockType: block.type } satisfies DropZone });
    const nodeRef = useMergedRef(setDragRef, setDropRef);

    const tableTools = useLineItemsCanvas({ block, selected: alone, disabled: frozen || editingLabel, contentRef, html });
    const hiddenInPdf = empty && Boolean(block.hideIfEmpty);
    const showBar = target?.kind === 'block' && target.columnId === column.id && target.index === index;

    return (
        <Box
            ref={nodeRef}
            {...(typing ? { [TYPING_ATTR]: true } : attributes)}
            {...(typing ? {} : dragListeners)}
            // A locked block still selects on click, so it isn't "disabled" (dnd-kit marks it so when it can't drag).
            aria-disabled={readOnly || undefined}
            role="button"
            tabIndex={-1}
            aria-label={blockName(block)}
            aria-pressed={selected}
            data-block-id={block.id}
            onPointerDownCapture={tableTools.onPointerDownCapture}
            onTouchStartCapture={tableTools.onTouchStartCapture}
            onClick={(e) => {
                e.stopPropagation();
                if (e.shiftKey || e.ctrlKey || e.metaKey) {
                    toggleSelect({ kind: 'block', id: block.id });
                    return;
                }
                const cellId = gridTools.clickedCell(e.target);
                if (cellId === false) return;
                if (cellId) {
                    focusItem(block.id, cellId);
                    return;
                }
                const columnKey = tableTools.clickedColumn(e.target);
                if (columnKey === false) return;
                if (columnKey) focusItem(block.id, columnKey);
                else select({ kind: 'block', id: block.id });
            }}
            onDoubleClick={(e) => {
                e.stopPropagation();
                if (readOnly) return;
                if (locked) notify(lockedNote(blockName(block), Boolean(block.locked)), 'info');
                else if (block.type === 'title' || block.type === 'text') setEditingBlock(block.id);
                else if (block.type === 'table') gridTools.typeAt(e.target);
                else editTableLabel(e.target as HTMLElement);
            }}
            sx={{
                position: 'relative',
                cursor: frozen ? 'pointer' : typing ? 'text' : 'grab',
                // A long press drags the block on a touch screen: it must not select text or open the copy menu.
                ...(frozen || typing ? {} : { userSelect: 'none', WebkitTouchCallout: 'none' }),
                opacity: isDragging ? 0.35 : hiddenInPdf ? 0.55 : 1,
                outline: selected || alsoSelected ? `2px solid ${ACCENT}` : 'none',
                outlineOffset: 1,
                '&:hover': selected || alsoSelected ? {} : { outline: '1px dashed #60a5fa', outlineOffset: 1 },
                ...(block.type === 'lineItems' ? lineItemsMarkSx(alone && !frozen && !editingLabel) : {}),
                ...(block.type === 'table' ? tableMarkSx : {}),
            }}
        >
            {showBar && <InsertBar />}
            {tableTools.ghostView}
            {gridTools.overlay}
            {gridTools.toolbar}
            {selected && <ElementTag label={several ? `${also.length + 1} blocks` : (block.name ?? BLOCK_LABELS[block.type])} selected />}
            {selected && !readOnly && !editing && (
                <SelectionToolbar
                    label={BLOCK_LABELS[block.type]}
                    handleListeners={listeners}
                    handleAttributes={attributes}
                    onSelectParent={() => select({ kind: 'column', id: column.id })}
                    parentLabel="Select column"
                    onSave={() => saveToLibrary(withPaletteColors({ kind: 'block', block }, theme.palette), blockName(block))}
                    placement={band === 'header' ? 'bottom' : 'top'}
                />
            )}
            {alone && !frozen && !typing && (
                <SpacingHandles
                    boxRef={contentRef}
                    style={block.style}
                    margin
                    onChange={(spacing, sides, key) => edit((d) => setSpacing(d, { kind: 'block', id: block.id }, spacing, sides), { coalesceKey: `spacing:${block.id}:${key}` })}
                />
            )}
            {alone && !frozen && block.type === 'image' && (
                <ImageResizer
                    block={block}
                    contentRef={contentRef}
                    html={html}
                    onResize={(size) =>
                        edit(
                            (d) => {
                                const at = findBlock(d, block.id);
                                if (at?.block.type === 'image') Object.assign(at.block.props, size);
                            },
                            { coalesceKey: `image-size:${block.id}` },
                        )
                    }
                />
            )}
            <PartBadges part={block} name={blockName(block)} />
            {hiddenInPdf && (
                <Tooltip title="Empty for this record, so it's hidden in the PDF" arrow>
                    <VisibilityOffOutlinedIcon sx={{ position: 'absolute', top: 0, right: 0, fontSize: 12, color: '#94a3b8', zIndex: 5 }} />
                </Tooltip>
            )}
            {editing ? (
                <Box style={cssToStyle(blockCss(block, theme))}>
                    <InlineTextEditor block={block as Extract<Block, { type: 'title' | 'text' }>} theme={theme} />
                </Box>
            ) : block.type === 'columns' ? (
                <div ref={contentRef} style={cssToStyle(blockCss(block, theme))}>
                    <ColumnsRow ownerKind="block" ownerId={block.id} columns={block.props.columns} band={band} theme={theme} resizable={selected || childSelected} />
                </div>
            ) : (
                // The renderer escapes every value and builds styles only from validated numbers / enums / colours.
                <div ref={contentRef} style={cssToStyle(blockCss(block, theme))} dangerouslySetInnerHTML={{ __html: html }} />
            )}
        </Box>
    );
});

// ─── Column ─────────────────────────────────────────────────────────────────────

/** What a column belongs to: a section, or a Columns block. */
interface ColumnOwner {
    ownerKind: 'section' | 'block';
    ownerId: string;
}

const ColumnView = memo(function ColumnView({ column, index, count, band, theme, ownerKind, ownerId }: { column: Column; index: number; count: number; band: Band; theme: Theme } & ColumnOwner) {
    const onlyColumn = count === 1;
    const ownerLabel = ownerKind === 'section' ? 'section' : 'Columns block';
    const { doc, selection, select, edit } = useBuilder();
    const { readOnly } = useBuilderEnv();
    // In a locked section or Columns block (CRM-430): not resized, moved or deleted here.
    const frozen = readOnly || isLocked(doc, ownerId);
    const target = useDropTarget();
    const active = useActiveDrag();
    const { setNodeRef: setDropRef, isOver } = useDroppable({ id: `drop-column:${column.id}`, data: { target: 'column', columnId: column.id, ownerId } satisfies DropZone });
    // Dragged by the handle of its toolbar, along its own row.
    const { attributes, listeners, setNodeRef: setDragRef, setActivatorNodeRef, isDragging } = useDraggable({
        id: `column:${column.id}`,
        data: { source: 'canvas-column', columnId: column.id, ownerId, label: `Column ${index + 1}` } satisfies DragSource,
        disabled: frozen || onlyColumn,
    });
    const cellRef = useRef<HTMLTableCellElement | null>(null);
    const setCellRef = useCallback((node: HTMLTableCellElement | null) => void (cellRef.current = node), []);
    const setNodeRef = useMergedRef(useMergedRef(setDropRef, setDragRef), setCellRef);
    const selected = selection?.kind === 'column' && selection.id === column.id;
    const columnBar = target?.kind === 'column' && target.ownerId === ownerId ? (target.index === index ? 'left' : target.index === count && index === count - 1 ? 'right' : null) : null;
    const endBar = target?.kind === 'block' && target.columnId === column.id && target.index === column.blocks.length;
    const style = cssToStyle(columnCss(column, theme));

    return (
        <td
            ref={setNodeRef}
            data-column-id={column.id}
            style={{ ...style, position: 'relative', opacity: isDragging ? 0.35 : undefined, outline: selected ? `2px solid ${ACCENT}` : isOver && active && active.source !== 'canvas-column' ? '1px dashed #60a5fa' : undefined, outlineOffset: -2 }}
            onClick={(e) => {
                e.stopPropagation();
                select({ kind: 'column', id: column.id });
            }}
        >
            {columnBar && <InsertBar position={columnBar} />}
            {selected && !frozen && (
                <SpacingHandles
                    boxRef={cellRef}
                    style={column.style}
                    margin={false}
                    onChange={(spacing, sides, key) => edit((d) => setSpacing(d, { kind: 'column', id: column.id }, spacing, sides), { coalesceKey: `spacing:${column.id}:${key}` })}
                />
            )}
            {selected && <ElementTag label="Column" selected />}
            {selected && !frozen && (
                <ElementToolbar
                    label={onlyColumn ? `Column (deletes the ${ownerLabel})` : 'Column'}
                    {...(onlyColumn ? {} : { handleRef: setActivatorNodeRef, handleListeners: listeners, handleAttributes: attributes })}
                    onSelectParent={() => select({ kind: ownerKind, id: ownerId })}
                    parentLabel={`Select ${ownerLabel}`}
                    onDelete={() => edit((d) => removeColumn(d, column.id), { select: null })}
                    placement={band === 'header' ? 'bottom' : 'top'}
                />
            )}
            {column.blocks.map((block, i) => (
                <BlockView key={block.id} block={block} column={column} index={i} band={band} theme={theme} />
            ))}
            {column.blocks.length === 0 && (
                <Box sx={{ minHeight: '9mm', border: '1px dashed #cbd5e1', borderRadius: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: '8pt', fontFamily: UI_FONT, backgroundColor: isOver ? '#eff6ff' : 'transparent' }}>
                    Drop blocks here
                </Box>
            )}
            {endBar && column.blocks.length > 0 && <InsertBar position="static" />}
        </td>
    );
});

// ─── Section ────────────────────────────────────────────────────────────────────

/** Column widths are dragged in steps of this many percent. */
const WIDTH_SNAP = 5;

/** The bar between column `index` and the next of a section or Columns block (`ownerId`). */
function ColumnResizer({ ownerId, columns, index, leftPct }: { ownerId: string; columns: readonly Column[]; index: number; leftPct: number }) {
    const { doc, edit } = useBuilder();
    const { readOnly } = useBuilderEnv();
    const frozen = readOnly || isLocked(doc, ownerId);
    const start = useRef<{ x: number; width: number; left: number } | null>(null);
    const [dragging, setDragging] = useState(false);

    const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (frozen) return;
        e.preventDefault();
        e.stopPropagation();
        const table = (e.currentTarget.parentElement as HTMLElement).querySelector('table');
        if (!table) return;
        start.current = { x: e.clientX, width: table.getBoundingClientRect().width, left: columns[index].widthPct };
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
    };
    const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const s = start.current;
        if (!s || !s.width) return;
        const raw = s.left + ((e.clientX - s.x) / s.width) * 100;
        // Widths go in steps of 5%; Alt lets go of the steps.
        const next = e.altKey ? Math.round(raw) : Math.round(raw / WIDTH_SNAP) * WIDTH_SNAP;
        edit((d) => resizeColumnPair(d, ownerId, index, next), { coalesceKey: `resize:${ownerId}:${index}` });
    };
    const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        start.current = null;
        setDragging(false);
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    };

    const a = columns[index];
    const b = columns[index + 1];
    return (
        <Tooltip title={dragging ? '' : `${Math.round(a.widthPct)}% / ${Math.round(b.widthPct)}%. Drag to resize in steps of ${WIDTH_SNAP}% (hold Alt for any width).`} arrow placement="top">
            <Box
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize columns"
                {...{ [OWN_DRAG_ATTR]: '' }}
                aria-valuenow={Math.round(a.widthPct)}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onClick={(e) => e.stopPropagation()}
                sx={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `calc(${leftPct}% - 5px)`,
                    width: 10,
                    cursor: frozen ? 'default' : 'col-resize',
                    zIndex: 15,
                    display: 'flex',
                    justifyContent: 'center',
                    '&::after': { content: '""', width: 2, height: '100%', backgroundColor: ACCENT, opacity: 0.35, borderRadius: 1 },
                    '&:hover::after': { opacity: 1 },
                    touchAction: 'none',
                }}
            >
                {dragging && <DragValue text={`${Math.round(a.widthPct)}% / ${Math.round(b.widthPct)}%`} sx={{ top: -20, left: '50%', transform: 'translateX(-50%)' }} />}
            </Box>
        </Tooltip>
    );
}

/** Columns side by side with their blocks, and the bars that resize them: a section's, or a Columns block's. */
function ColumnsRow({ ownerKind, ownerId, columns, band, theme, resizable }: { columns: readonly Column[]; band: Band; theme: Theme; resizable: boolean } & ColumnOwner) {
    let cumulative = 0;
    const boundaries = columns.slice(0, -1).map((c) => (cumulative += c.widthPct));
    return (
        <Box sx={{ position: 'relative' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                <tbody>
                    <tr>
                        {columns.map((column, i) => (
                            <ColumnView key={column.id} column={column} index={i} count={columns.length} band={band} theme={theme} ownerKind={ownerKind} ownerId={ownerId} />
                        ))}
                    </tr>
                </tbody>
            </table>
            {resizable && boundaries.map((left, i) => <ColumnResizer key={columns[i].id} ownerId={ownerId} columns={columns} index={i} leftPct={left} />)}
        </Box>
    );
}

const SectionView = memo(function SectionView({ section, band, index, theme }: { section: Section; band: Band; index: number; theme: Theme }) {
    const { selection, also, select, toggleSelect, edit } = useBuilder();
    const { readOnly, saveToLibrary } = useBuilderEnv();
    const frozen = readOnly || Boolean(section.locked);
    const boxRef = useRef<HTMLDivElement>(null);
    const target = useDropTarget();
    const selected = selection?.kind === 'section' && selection.id === section.id;
    const several = selection?.kind === 'section' && also.length > 0;
    const alsoSelected = several && also.some((item) => item.id === section.id);
    const childSelected = holdsSelection(section.columns, selection);
    const { attributes, listeners, setNodeRef: setDragRef, setActivatorNodeRef, isDragging } = useDraggable({
        id: `section:${section.id}`,
        data: { source: 'canvas-section', sectionId: section.id, label: sectionName(section, index) } satisfies DragSource,
        disabled: frozen,
    });
    const { setNodeRef: setDropRef } = useDroppable({ id: `drop-section:${section.id}`, data: { target: 'section', sectionId: section.id, band } satisfies DropZone });
    const nodeRef = useMergedRef(setDragRef, setDropRef);
    const showBar = (target?.kind === 'section' || target?.kind === 'newSection') && target.band === band && target.index === index;

    return (
        <Box
            ref={nodeRef}
            data-section-id={section.id}
            onClick={(e) => {
                e.stopPropagation();
                if (e.shiftKey || e.ctrlKey || e.metaKey) toggleSelect({ kind: 'section', id: section.id });
                else select({ kind: 'section', id: section.id });
            }}
            sx={{
                position: 'relative',
                opacity: isDragging ? 0.35 : 1,
                outline: selected || alsoSelected ? `2px solid ${ACCENT}` : childSelected ? '1px dashed #93c5fd' : 'none',
                outlineOffset: 2,
                '&:hover': selected || alsoSelected ? {} : { outline: '1px dashed #93c5fd', outlineOffset: 2 },
                '&:hover > .section-tag': { display: 'block' },
            }}
        >
            {showBar && <InsertBar />}
            <Box className="section-tag" sx={{ display: selected ? 'block' : 'none' }}>
                <ElementTag label={selected && several ? `${also.length + 1} sections` : sectionName(section, index)} selected={selected} />
            </Box>
            {selected && !readOnly && (
                <SelectionToolbar
                    label={sectionName(section, index)}
                    handleRef={setActivatorNodeRef}
                    handleListeners={listeners}
                    handleAttributes={attributes}
                    onSave={() => saveToLibrary(withPaletteColors({ kind: 'section', section }, theme.palette), section.name ?? `Section (${section.columns.length} column${section.columns.length > 1 ? 's' : ''})`)}
                    placement={band === 'header' ? 'bottom' : 'top'}
                />
            )}
            {selected && !several && !frozen && (
                <SpacingHandles
                    boxRef={boxRef}
                    style={section.style}
                    margin
                    onChange={(spacing, sides, key) => edit((d) => setSpacing(d, { kind: 'section', id: section.id }, spacing, sides), { coalesceKey: `spacing:${section.id}:${key}` })}
                />
            )}
            <PartBadges part={section} name={sectionName(section, index)} />
            {section.pages && (
                <Box sx={{ position: 'absolute', top: 0, right: 0, zIndex: 5, px: 0.5, borderRadius: '0 0 0 4px', backgroundColor: '#e0f2fe', color: '#0369a1', fontFamily: UI_FONT, fontSize: '8px', fontWeight: 700, lineHeight: 1.6, pointerEvents: 'none' }}>
                    {SECTION_PAGES_LABELS[section.pages]}
                </Box>
            )}
            <div ref={boxRef} style={cssToStyle(sectionCss(section, theme))}>
                <ColumnsRow ownerKind="section" ownerId={section.id} columns={section.columns} band={band} theme={theme} resizable={selected || childSelected} />
            </div>
        </Box>
    );
});

// ─── Bands & page ───────────────────────────────────────────────────────────────

const PAGE_SPOTS = ['first', 'middle', 'last', 'only'] as const;

/**
 * The PDF prints the header / footer inside the top / bottom margin and grows that margin when the band is taller
 * (document/bandFit.ts). Returns the margin the PDF will use (mm) when it is larger than the template's, else null.
 */
function useGrownMargin(band: Band, doc: PdfDocument, pageWidthMm: number, bandRef: React.RefObject<HTMLDivElement | null>, contentRef: React.RefObject<HTMLDivElement | null>): number | null {
    const [contentMm, setContentMm] = useState(0);
    const hasSections = doc[band].length > 0;
    // Footer sections that print on some pages only (CRM-426): the PDF's margin holds the tallest page's footer.
    const pagesKey = doc[band].some((section) => section.pages) ? doc[band].map((section) => `${section.id}:${section.pages ?? ''}`).join() : '';
    useEffect(() => {
        const bandEl = bandRef.current;
        const contentEl = contentRef.current;
        if (band === 'body' || !hasSections || !bandEl || !contentEl) {
            setContentMm(0);
            return;
        }
        const measure = () => {
            // Both rects carry the canvas zoom, so the ratio gives true millimetres.
            const pxPerMm = bandEl.getBoundingClientRect().width / pageWidthMm;
            if (pxPerMm <= 0) return;
            if (!pagesKey) return setContentMm(contentEl.getBoundingClientRect().height / pxPerMm);
            const pagesOf = new Map(pagesKey.split(',').map((entry) => entry.split(':') as [string, string]));
            const sectionEls = [...contentEl.querySelectorAll<HTMLElement>(':scope > [data-section-id]')];
            const tallest = Math.max(
                ...PAGE_SPOTS.map((spot) =>
                    sectionEls.filter((el) => printsOnPage((pagesOf.get(el.dataset.sectionId ?? '') || undefined) as SectionPages | undefined, spot)).reduce((sum, el) => sum + el.getBoundingClientRect().height, 0),
                ),
            );
            setContentMm(tallest / pxPerMm);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(contentEl);
        observer.observe(bandEl);
        return () => observer.disconnect();
    }, [band, hasSections, pagesKey, pageWidthMm, bandRef, contentRef]);
    // A first-page-only header flows in the body, so it never needs the top margin.
    if (band === 'body' || contentMm === 0 || (band === 'header' && doc.page.headerOn === 'firstPage')) return null;
    const m = doc.page.margins;
    const offset = band === 'header' ? m.header : m.footer;
    const margin = band === 'header' ? m.top : m.bottom;
    const needed = bandMarginMm(contentMm + offset);
    return needed > margin ? needed : null;
}

function BandView({ doc, band, pageWidthMm }: { doc: PdfDocument; band: Band; pageWidthMm: number }) {
    const target = useDropTarget();
    const active = useActiveDrag();
    const { setNodeRef, isOver } = useDroppable({ id: `drop-band:${band}`, data: { target: 'band', band } satisfies DropZone });
    const sections = doc[band];
    const endBar = (target?.kind === 'section' || target?.kind === 'newSection') && target.band === band && target.index === sections.length;
    const m = doc.page.margins;
    const isBody = band === 'body';
    const bandRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const setBandEl = useCallback((node: HTMLElement | null) => {
        bandRef.current = node as HTMLDivElement | null;
    }, []);
    const ref = useMergedRef(setNodeRef, setBandEl);
    const grownMargin = useGrownMargin(band, doc, pageWidthMm, bandRef, contentRef);
    const marginName = band === 'header' ? 'top' : 'bottom';
    const firstPageHeader = band === 'header' && doc.page.headerOn === 'firstPage';
    // Under a first-page-only header the body follows it directly, as in the PDF.
    const bodyAfterFlowingHeader = isBody && doc.page.headerOn === 'firstPage' && doc.header.length > 0;
    // The header and footer bands are tinted, unless the letterhead behind them should show through.
    const bandTint = doc.theme.letterhead ? 'transparent' : '#fbfdff';

    return (
        <Box
            ref={ref}
            sx={{
                position: 'relative',
                pr: `${m.right}mm`,
                pl: `${m.left}mm`,
                py: isBody ? '4mm' : '3mm',
                ...(bodyAfterFlowingHeader ? { pt: 0 } : {}),
                ...(band === 'header' && !firstPageHeader ? { minHeight: `${Math.max(m.top, 12)}mm`, borderBottom: '1px dashed #cbd5e1', backgroundColor: bandTint } : {}),
                // Starts where page 1 starts in the PDF; ends with its content, the body right after.
                ...(firstPageHeader ? { pt: `${firstPageTopMm(m)}mm`, pb: 0, minHeight: '12mm', borderBottom: '1px dashed #cbd5e1', backgroundColor: bandTint } : {}),
                ...(band === 'footer' ? { minHeight: `${Math.max(m.bottom, 12)}mm`, borderTop: '1px dashed #cbd5e1', backgroundColor: bandTint } : {}),
                ...(isOver && active ? { backgroundColor: '#eff6ff' } : {}),
            }}
        >
            <Typography
                component="span"
                sx={{ position: 'absolute', left: 6, [band === 'footer' ? 'bottom' : 'top']: 4, fontFamily: UI_FONT, fontSize: '9px', fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: '#94a3b8', pointerEvents: 'none', zIndex: 1 }}
            >
                {BAND_LABELS[band]}
                {firstPageHeader ? ' · first page only' : !isBody ? ' · every page' : ''}
            </Typography>
            {grownMargin !== null && (
                <Tooltip
                    arrow
                    title={`The ${BAND_LABELS[band].toLowerCase()} is taller than the ${marginName} margin (${m[marginName]} mm), so the PDF makes the ${marginName} margin about ${Math.ceil(grownMargin)} mm to keep the body clear of it. To set this spacing yourself, raise the ${marginName} margin in Document settings.`}
                >
                    <Box
                        data-testid={`pdf-band-overflow-${band}`}
                        sx={{
                            position: 'absolute',
                            right: 6,
                            [band === 'footer' ? 'bottom' : 'top']: 3,
                            zIndex: 2,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 0.5,
                            px: 0.75,
                            py: 0.25,
                            borderRadius: '4px',
                            border: '1px solid var(--mui-palette-warning-softBorder)',
                            backgroundColor: 'var(--mui-palette-warning-soft)',
                            color: 'var(--mui-palette-warning-dark)',
                            fontFamily: UI_FONT,
                            fontSize: '9px',
                            fontWeight: 600,
                            cursor: 'help',
                        }}
                    >
                        <WarningAmberRoundedIcon sx={{ fontSize: 12 }} />
                        Taller than the {marginName} margin: PDF uses {Math.ceil(grownMargin)} mm
                    </Box>
                </Tooltip>
            )}
            <Box ref={contentRef} sx={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 0 }}>
                {sections.map((section, i) => (
                    <SectionView key={section.id} section={section} band={band} index={i} theme={doc.theme} />
                ))}
                {sections.length === 0 && (
                    <Box sx={{ border: '1.5px dashed #cbd5e1', borderRadius: '6px', p: '4mm', textAlign: 'center', color: '#94a3b8', fontFamily: UI_FONT, fontSize: '8.5pt' }}>
                        {isBody ? 'Drag sections or blocks here' : `Drag a section or block here to repeat it in the ${BAND_LABELS[band].toLowerCase()}`}
                    </Box>
                )}
                {endBar && sections.length > 0 && <InsertBar position="static" />}
            </Box>
        </Box>
    );
}

/** The watermark over the first page (the PDF prints it on every page); clicks go through it to the blocks. */
function WatermarkView({ theme, heightMm }: { theme: Theme; heightMm: number }) {
    if (!theme.watermark?.text) return null;
    return (
        <Box data-testid="pdf-canvas-watermark" aria-hidden sx={{ position: 'absolute', top: 0, left: 0, right: 0, height: `${heightMm}mm`, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', pointerEvents: 'none', zIndex: 20 }}>
            <div style={cssToStyle(watermarkCss(theme.watermark, theme))}>{theme.watermark.text}</div>
        </Box>
    );
}

export function Canvas({ zoom }: { zoom: number }) {
    const { doc, select } = useBuilder();
    const { renderOptions } = useBuilderEnv();
    const letterhead = doc.theme.letterhead;
    const letterheadSrc = letterhead ? renderOptions.assetSrc(letterhead.assetKey) : null;
    const dims = PAGE_DIMENSIONS_MM[doc.page.size];
    const landscape = doc.page.orientation === 'landscape';
    const width = landscape ? dims.height : dims.width;
    const height = landscape ? dims.width : dims.height;
    const m = doc.page.margins;
    const pageContent = Math.max(height - m.top - m.bottom, 20);
    // A first-page-only header opens the body: it sits inside the page-break guides, page 1 ending where any page does.
    const headerInFlow = doc.page.headerOn === 'firstPage' && doc.header.length > 0;
    const onBackgroundClick = useCallback(() => select(null), [select]);

    return (
        // `light` class: the canvas previews a printed page, so it keeps light-scheme colors in dark mode.
        <Box onClick={onBackgroundClick} className="light" {...{ [CANVAS_SCROLL_ATTR]: '' }} sx={{ colorScheme: 'light', color: 'text.primary', flex: 1, minWidth: 0, minHeight: { xs: '75vh', md: 0 }, overflow: 'auto', backgroundColor: '#e8edf3', backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)', backgroundSize: '16px 16px', p: { xs: 2, md: 4 } }}>
            <Box
                data-testid="pdf-canvas-page"
                style={{ ...cssToStyle(bandBaseCss(doc.theme)), zoom }}
                sx={{
                    width: `${width}mm`,
                    minHeight: `${height}mm`,
                    mx: 'auto',
                    my: 2,
                    position: 'relative',
                    backgroundColor: '#fff',
                    // The letterhead fills each page height of the canvas (or the first), as the PDF draws it behind each page.
                    ...(letterheadSrc && {
                        backgroundImage: `url("${letterheadSrc}")`,
                        backgroundSize: `${width}mm ${height}mm`,
                        backgroundRepeat: letterhead?.pages === 'first' ? 'no-repeat' : 'repeat-y',
                    }),
                    boxShadow: '0 4px 24px rgba(15,23,42,0.12)',
                    fontFamily: fontStack(DEFAULT_PDF_FONT),
                    // As the printed PDF: long text wraps in full, even unbroken strings (URLs, codes).
                    overflowWrap: 'break-word',
                    display: 'flex',
                    flexDirection: 'column',
                    '& *': { boxSizing: 'border-box' },
                    '& table': { borderCollapse: 'collapse', width: '100%' },
                    '& p': { m: 0 },
                    '& img': { maxWidth: '100%' },
                    // The item a Layers row points at.
                    [`& [${LAYER_HOVER_ATTR}]`]: { outline: '2px solid #f59e0b !important', outlineOffset: '1px' },
                }}
            >
                <WatermarkView theme={doc.theme} heightMm={height} />
                {!headerInFlow && <BandView doc={doc} band="header" pageWidthMm={width} />}
                <Box
                    sx={{
                        flex: 1,
                        position: 'relative',
                        // Approximate page-break guides every printable page height.
                        backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent calc(${pageContent}mm - 1px), #fca5a5 calc(${pageContent}mm - 1px), #fca5a5 ${pageContent}mm)`,
                        // With the header in the flow the first break falls at the page height minus the bottom margin.
                        ...(headerInFlow ? { backgroundPosition: `0 ${m.top}mm`, backgroundRepeat: 'no-repeat' } : { backgroundPosition: '0 4mm' }),
                    }}
                >
                    {headerInFlow && <BandView doc={doc} band="header" pageWidthMm={width} />}
                    <BandView doc={doc} band="body" pageWidthMm={width} />
                </Box>
                <BandView doc={doc} band="footer" pageWidthMm={width} />
            </Box>
        </Box>
    );
}

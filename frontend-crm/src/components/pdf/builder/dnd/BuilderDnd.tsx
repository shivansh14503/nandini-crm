'use client';

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import {
    DndContext,
    DragOverlay,
    PointerSensor,
    KeyboardSensor,
    TouchSensor,
    useSensor,
    useSensors,
    type ClientRect,
    type CollisionDetection,
    type DragEndEvent,
    type DragMoveEvent,
    type DragStartEvent,
    type Modifier,
    type Over,
    type PointerSensorOptions,
} from '@dnd-kit/core';
import { Box, Typography } from '@mui/material';
import { BLOCK_LABELS, createBlock, createSection, type Band, type Block, type BlockFactoryInput, type BlockType, type LineItemsDrop, type Section } from '@/lib/pdf-document';
import type { PdfSavedItem } from '@/types/pdfTemplate.types';
import { BLOCK_ICONS } from '../blockMeta';
import { dropAt, lineItemsTable } from '../canvas/lineItemsDom';
import { buildLayout, PREBUILT_LAYOUTS } from '../layouts';
import { savedItemCopy } from '../savedItems';
import { BAND_LABELS, bandProblem, blockedIn, findBlock, findColumn, findSection, insertBlock, insertSection, moveBlocks, moveColumn, moveSections, placeProblemOf, selectedItems, type ColumnLocation } from '../state/docOps';
import { useBuilder, useBuilderEnv } from '../state/builderState';
import { useLineItemsDrop } from '../state/useLineItemsDrop';

/**
 * Drag and drop for the builder. Draggables carry a `DragSource`; droppables a `DropZone`. Block-like drags
 * (palette blocks, saved blocks, canvas blocks) target blocks / columns / bands; section-like drags target
 * sections / bands. The insertion point comes from the pointer: above or below the middle of the hovered item.
 * A line-item field from the panel targets a Line items table: next to a heading or on a column's cells (CRM-370).
 * A Columns block (CRM-404) is covered by its own columns and blocks, so its top and bottom edges are kept for
 * dropping before / after it. A column (CRM-405) is dragged along its own row only. Dragging one of several selected
 * sections or blocks (CRM-411) carries them all, and they land side by side in document order.
 *
 * A mouse drags after a few pixels. A finger drags from a grip (`DRAG_GRIP_ATTR`) at once, and from anywhere else
 * after a short press, so that a swipe over the page or a panel still scrolls it.
 */

export type DragSource =
    | { source: 'palette-block'; blockType: BlockType }
    | { source: 'palette-section'; widths: number[]; label: string }
    | { source: 'layout'; layoutKey: string; label: string }
    | { source: 'saved'; item: PdfSavedItem }
    | { source: 'canvas-section'; sectionId: string; label: string }
    | { source: 'canvas-block'; blockId: string; blockType: BlockType }
    | { source: 'canvas-column'; columnId: string; ownerId: string; label: string }
    | { source: 'line-item-field'; key: string; label: string };

export type DropZone =
    | { target: 'block'; blockId: string; columnId: string; blockType: BlockType }
    /** `ownerId`: the section or Columns block the column is in. `stacked`: its rows sit under each other (Layers), not side by side (the page). */
    | { target: 'column'; columnId: string; ownerId: string; stacked?: boolean }
    | { target: 'section'; sectionId: string; band: Band }
    | { target: 'band'; band: Band };

/** Where the current drag would land (drawn as an insertion line). */
export type DropTarget =
    | { kind: 'block'; columnId: string; index: number }
    | { kind: 'column'; ownerId: string; index: number }
    | { kind: 'section'; band: Band; index: number }
    | { kind: 'newSection'; band: Band; index: number }
    | { kind: 'lineItems'; blockId: string; drop: LineItemsDrop };

const isBlockDrag = (s: DragSource): boolean =>
    s.source === 'palette-block' || s.source === 'canvas-block' || (s.source === 'saved' && s.item.content.kind === 'block');

function dragLabel(s: DragSource, carried: number): { label: string; icon: React.ReactNode } {
    if (carried > 1) return { label: `${carried} ${s.source === 'canvas-section' ? 'sections' : 'blocks'}`, icon: null };
    switch (s.source) {
        case 'palette-block':
        case 'canvas-block': {
            const Icon = BLOCK_ICONS[s.blockType];
            return { label: BLOCK_LABELS[s.blockType], icon: <Icon sx={{ fontSize: 16 }} /> };
        }
        case 'saved':
            return { label: s.item.name, icon: null };
        case 'line-item-field':
            return { label: s.label, icon: null };
        default:
            return { label: s.label, icon: null };
    }
}

const DropTargetContext = createContext<DropTarget | null>(null);
const DraggingContext = createContext<DragSource | null>(null);

export const useDropTarget = () => useContext(DropTargetContext);
export const useActiveDrag = () => useContext(DraggingContext);

/** How close (px) to the top or bottom edge of a Columns block the pointer drops before / after it instead of into it. */
const COLUMNS_EDGE = 6;

/**
 * Innermost compatible droppable under the pointer. Near the top or bottom edge of a Columns block that block wins
 * over what is inside it; where the edges of Columns blocks inside each other meet, the outer one takes the first
 * `COLUMNS_EDGE` px and each inner one the next.
 */
const collide: CollisionDetection = ({ active, droppableContainers, droppableRects, pointerCoordinates }) => {
    const source = active.data.current as DragSource | undefined;
    if (!source || !pointerCoordinates) return [];
    const blockDrag = isBlockDrag(source);
    const { x, y } = pointerCoordinates;
    const accepts = (zone: DropZone): boolean => {
        if (source.source === 'line-item-field') return zone.target === 'block' && zone.blockType === 'lineItems';
        if (source.source === 'canvas-column') return zone.target === 'column' && zone.ownerId === source.ownerId;
        if (blockDrag) return zone.target !== 'section';
        return zone.target === 'section' || zone.target === 'band';
    };
    /** `edge`, for a Columns block: how far the pointer is from its nearer edge, below zero for the bottom one. */
    const hits: { id: string | number; area: number; edge: number | null }[] = [];
    for (const container of droppableContainers) {
        const zone = container.data.current as DropZone | undefined;
        const rect = droppableRects.get(container.id);
        if (!zone || !rect) continue;
        if (!accepts(zone)) continue;
        if (source.source === 'canvas-section' && zone.target === 'section' && zone.sectionId === source.sectionId) continue;
        if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
        const columnsBlock = blockDrag && zone.target === 'block' && zone.blockType === 'columns';
        hits.push({ id: container.id, area: rect.width * rect.height, edge: columnsBlock ? (y - rect.top <= rect.bottom - y ? y - rect.top : y - rect.bottom) : null });
    }
    if (hits.length === 0) return [];
    // Outermost first: the first Columns block whose edge is within reach, else the smallest droppable.
    hits.sort((a, b) => b.area - a.area);
    let reach = 0;
    let outerEdge: number | null = null;
    const atEdge = hits.find((hit) => {
        if (hit.edge === null) return false;
        reach = outerEdge !== null && Math.abs(outerEdge - hit.edge) < 1 ? reach + COLUMNS_EDGE : COLUMNS_EDGE;
        outerEdge = hit.edge;
        return Math.abs(hit.edge) < reach;
    });
    const best = atEdge ?? hits[hits.length - 1];
    return [{ id: best.id, data: { droppableContainer: droppableContainers.find((c) => c.id === best.id), value: best.area } }];
};

interface Point {
    x: number;
    y: number;
}

const below = (rect: ClientRect, y: number) => y > rect.top + rect.height / 2;

/** Keeps the drag label beside the pointer; it would otherwise sit at the top-left corner of the dragged item, far from the pointer on a wide block or row. */
const labelAtPointer: Modifier = ({ activatorEvent, draggingNodeRect, transform }) => {
    const start = activatorEvent && 'touches' in activatorEvent ? (activatorEvent as TouchEvent).touches[0] : (activatorEvent as PointerEvent | null);
    if (!draggingNodeRect || !start || !('clientX' in start)) return transform;
    return { ...transform, x: transform.x + start.clientX - draggingNodeRect.left + 12, y: transform.y + start.clientY - draggingNodeRect.top + 12 };
};

/** Marks a grip: a finger on it drags at once (the grip itself has `touch-action: none`, so it never scrolls). */
export const DRAG_GRIP_ATTR = 'data-drag-grip';

const MOUSE_DRAG: PointerSensorOptions = { activationConstraint: { distance: 6 } };
/** A finger must rest this long before it drags, and may wander this far meanwhile; moving sooner is a swipe. */
const TOUCH_DRAG = { activationConstraint: { delay: 250, tolerance: 8 } };
const GRIP_DRAG = { activationConstraint: { distance: 4 } };

/** Mouse and pen only: fingers go through `TouchDragSensor`, which can tell a drag from a swipe. */
class MouseDragSensor extends PointerSensor {
    static activators: (typeof PointerSensor)['activators'] = [
        {
            eventName: 'onPointerDown',
            handler: ({ nativeEvent: event }, { onActivation }) => {
                if (!event.isPrimary || event.button !== 0 || event.pointerType === 'touch') return false;
                onActivation?.({ event });
                return true;
            },
        },
    ];
}

class TouchDragSensor extends TouchSensor {
    constructor(props: ConstructorParameters<typeof TouchSensor>[0]) {
        const onGrip = props.event.target instanceof Element && props.event.target.closest(`[${DRAG_GRIP_ATTR}]`);
        super(onGrip ? { ...props, options: { ...props.options, ...GRIP_DRAG } } : props);
    }
}

export function BuilderDnd({ children }: { children: React.ReactNode }) {
    const { doc, selection, also, edit } = useBuilder();
    const dropOnTable = useLineItemsDrop();
    const { registry, notify, readOnly } = useBuilderEnv();
    const factory: BlockFactoryInput = useMemo(() => ({ lineItemColumns: registry.lineItemColumns }), [registry]);
    const [active, setActive] = useState<DragSource | null>(null);
    const [target, setTarget] = useState<DropTarget | null>(null);

    const sensors = useSensors(useSensor(MouseDragSensor, MOUSE_DRAG), useSensor(TouchDragSensor, TOUCH_DRAG), useSensor(KeyboardSensor));
    /**
     * Where the pointer is during a drag (null without one, as in a keyboard drag), noted as collisions are worked out:
     * a drag event's `delta` also counts the scrolling of the panel or page the dragged item sits in, so the pointer
     * can't be told from it once that has scrolled.
     */
    const pointer = useRef<Point | null>(null);
    const collision = useCallback<CollisionDetection>((args) => {
        pointer.current = args.pointerCoordinates;
        return collide(args);
    }, []);

    /** The blocks a block-like drag carries: the ones on the page, the saved one, or a new one from the palette. */
    const dragged = useRef<Block[]>([]);
    /** Ids of the sections or blocks on the page a drag carries: the dragged one, or everything selected with it. */
    const carried = useRef<string[]>([]);
    const [carriedCount, setCarriedCount] = useState(0);

    const computeTarget = useCallback(
        (over: Over | null, at: Point | null, source: DragSource): DropTarget | null => {
            if (!over || at === null) return null;
            const zone = over.data.current as DropZone | undefined;
            if (!zone) return null;
            const { x, y } = at;
            if (source.source === 'canvas-column') {
                if (zone.target !== 'column') return null;
                const from = findColumn(doc, source.columnId);
                const hovered = findColumn(doc, zone.columnId);
                if (!from || !hovered) return null;
                const after = zone.stacked ? below(over.rect, y) : x > over.rect.left + over.rect.width / 2;
                const index = hovered.columnIndex + (after ? 1 : 0);
                // Either side of the dragged column itself is where it already is.
                return index === from.columnIndex || index === from.columnIndex + 1 ? null : { kind: 'column', ownerId: zone.ownerId, index };
            }
            if (source.source === 'line-item-field') {
                if (zone.target !== 'block') return null;
                const table = lineItemsTable(document.querySelector(`[data-block-id="${CSS.escape(zone.blockId)}"]`));
                const drop = table ? dropAt(table, at.x, at.y) : null;
                return drop ? { kind: 'lineItems', blockId: zone.blockId, drop } : null;
            }
            const blockDrag = isBlockDrag(source);
            // A Columns block being dragged has nowhere to go inside itself.
            const inDragged = (to: ColumnLocation) => source.source === 'canvas-block' && to.ancestors.some((a) => carried.current.includes(a.id));
            if (zone.target === 'block') {
                const at = findBlock(doc, zone.blockId);
                return at && !inDragged(at) ? { kind: 'block', columnId: at.column.id, index: at.blockIndex + (below(over.rect, y) ? 1 : 0) } : null;
            }
            if (zone.target === 'column') {
                const at = findColumn(doc, zone.columnId);
                return at && !inDragged(at) ? { kind: 'block', columnId: at.column.id, index: at.column.blocks.length } : null;
            }
            if (zone.target === 'section') {
                const at = findSection(doc, zone.sectionId);
                return at ? { kind: 'section', band: at.band, index: at.index + (below(over.rect, y) ? 1 : 0) } : null;
            }
            return { kind: blockDrag ? 'newSection' : 'section', band: zone.band, index: doc[zone.band].length };
        },
        [doc],
    );

    /** Why the dragged blocks can't land there (a band, or columns nested too deep); null when they can. */
    const dropProblem = (drop: DropTarget): string | null => {
        const blocks = dragged.current;
        if (blocks.length === 0) return null;
        if (drop.kind === 'block') {
            const to = findColumn(doc, drop.columnId);
            return to ? placeProblemOf(blocks, to) : null;
        }
        if (drop.kind !== 'newSection') return null;
        const blocked = blockedIn(blocks, drop.band);
        return blocked ? bandProblem(blocked, drop.band) : null;
    };

    const onDragStart = (e: DragStartEvent) => {
        const source = (e.active.data.current as DragSource) ?? null;
        const id = source?.source === 'canvas-block' ? source.blockId : source?.source === 'canvas-section' ? source.sectionId : null;
        // One of several selected items carries them all; any other item goes alone.
        const chosen = selectedItems(doc, selection, also).map((item) => item.id);
        carried.current = id === null ? [] : chosen.length > 1 && chosen.includes(id) ? chosen : [id];
        dragged.current =
            source?.source === 'canvas-block'
                ? carried.current.flatMap((blockId) => findBlock(doc, blockId)?.block ?? [])
                : source?.source === 'palette-block'
                  ? [createBlock(source.blockType, factory)]
                  : source?.source === 'saved' && source.item.content.kind === 'block'
                    ? [source.item.content.block]
                    : [];
        setCarriedCount(carried.current.length);
        setActive(source);
        setTarget(null);
    };

    const onDragMove = (e: DragMoveEvent) => {
        const source = e.active.data.current as DragSource | undefined;
        if (!source) return;
        const found = computeTarget(e.over, pointer.current, source);
        const next = found && !dropProblem(found) ? found : null;
        setTarget((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };

    const finish = () => {
        setActive(null);
        setTarget(null);
    };

    const onDragEnd = (e: DragEndEvent) => {
        const source = e.active.data.current as DragSource | undefined;
        const drop = source ? computeTarget(e.over, pointer.current, source) : null;
        finish();
        if (!source || !drop || readOnly) return;

        // A line-item field onto a Line items table
        if (source.source === 'line-item-field') {
            if (drop.kind === 'lineItems') dropOnTable(drop.blockId, { kind: 'field', key: source.key }, drop.drop);
            return;
        }
        if (drop.kind === 'lineItems') return;

        // A column along its row
        if (source.source === 'canvas-column') {
            const from = findColumn(doc, source.columnId);
            if (drop.kind !== 'column' || !from) return;
            const index = from.columnIndex < drop.index ? drop.index - 1 : drop.index;
            edit((d) => void moveColumn(d, source.columnId, index), { select: { kind: 'column', id: source.columnId } });
            return;
        }
        if (drop.kind === 'column') return;

        // Block-like drags
        if (isBlockDrag(source)) {
            if (drop.kind === 'section') return;
            const problem = dropProblem(drop);
            if (problem) {
                notify(problem, 'warning');
                return;
            }
            if (source.source === 'canvas-block') {
                const ids = carried.current;
                // Several keep their selection; one alone becomes the selection.
                const after = ids.length > 1 ? {} : { select: { kind: 'block', id: source.blockId } as const };
                if (drop.kind === 'block') edit((d) => void moveBlocks(d, ids, drop.columnId, drop.index), after);
                else {
                    edit((d) => {
                        const section = createSection([100]);
                        insertSection(d, drop.band, drop.index, section);
                        moveBlocks(d, ids, section.columns[0].id, 0);
                    }, after);
                }
                return;
            }
            const saved = source.source === 'saved' ? savedItemCopy(source.item) : null;
            const block = saved?.kind === 'block' ? saved.block : dragged.current[0];
            if (!block) return;
            if (drop.kind === 'block') edit((d) => void insertBlock(d, drop.columnId, drop.index, block), { select: { kind: 'block', id: block.id } });
            else edit((d) => insertSection(d, drop.band, drop.index, createSection([100], [[block]])), { select: { kind: 'block', id: block.id } });
            return;
        }

        // Section-like drags
        if (drop.kind === 'block') return;
        const band = drop.band;
        if (source.source === 'canvas-section') {
            const ids = carried.current;
            const blocked = blockedIn(ids.flatMap((id) => findSection(doc, id)?.section.columns.flatMap((c) => c.blocks) ?? []), band);
            if (blocked) {
                notify(`${ids.length > 1 ? 'One of these sections' : 'This section'} has a ${BLOCK_LABELS[blocked.type]} block, which can't be placed in the ${BAND_LABELS[band].toLowerCase()}.`, 'warning');
                return;
            }
            edit((d) => void moveSections(d, ids, band, drop.index), ids.length > 1 ? {} : { select: { kind: 'section', id: source.sectionId } });
            return;
        }
        let section: Section | null = null;
        if (source.source === 'palette-section') section = createSection(source.widths);
        else if (source.source === 'layout') {
            const layout = PREBUILT_LAYOUTS.find((l) => l.key === source.layoutKey);
            section = layout ? buildLayout(layout, factory) : null;
        } else if (source.source === 'saved') {
            const saved = savedItemCopy(source.item);
            section = saved.kind === 'section' ? saved.section : null;
        }
        if (!section) return;
        const blocked = blockedIn(section.columns.flatMap((c) => c.blocks), band);
        if (blocked) {
            notify(`This section has a ${BLOCK_LABELS[blocked.type]} block, which can't be placed in the ${BAND_LABELS[band].toLowerCase()}.`, 'warning');
            return;
        }
        const inserted = section;
        edit((d) => insertSection(d, band, drop.index, inserted), { select: { kind: 'section', id: inserted.id } });
    };

    const overlay = active ? dragLabel(active, carriedCount) : null;

    return (
        <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragMove={onDragMove} onDragEnd={onDragEnd} onDragCancel={finish}>
            <DraggingContext.Provider value={active}>
                <DropTargetContext.Provider value={target}>{children}</DropTargetContext.Provider>
            </DraggingContext.Provider>
            <DragOverlay dropAnimation={null} modifiers={[labelAtPointer]}>
                {overlay && (
                    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1.25, py: 0.6, borderRadius: '8px', backgroundColor: 'var(--crm-fill-blue-700)', color: '#fff', boxShadow: '0 6px 18px rgba(15,23,42,0.25)', pointerEvents: 'none' }}>
                        {overlay.icon}
                        <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, whiteSpace: 'nowrap' }}>{overlay.label}</Typography>
                    </Box>
                )}
            </DragOverlay>
        </DndContext>
    );
}

'use client';

import { useEffect, useRef, useState } from 'react';
import { DndContext, DragOverlay, PointerSensor, useSensor, useSensors, type Announcements, type DragMoveEvent, type DragStartEvent } from '@dnd-kit/core';
import { arrayMove } from '@dnd-kit/sortable';
import { Box } from '@mui/material';
import { useReducedMotion } from '@/components/common/motion/motionPreference';
import type { DashboardFilters, WidgetDto, WidgetSize } from '@/types/dashboard.types';
import { dash, srOnly } from '../../kit/dash';
import { widgetName } from '../widgetFace';
import { BoardCell } from './BoardCell';
import type { Locks } from './CardTools';
import { Glide } from './Glide';
import { gridSx, landingPlace, measureTrack, reveal, type Track } from './grid';

/** What arranging a dashboard does. */
export interface Arranging {
    locks: Locks;
    onOrder: (widgets: WidgetDto[]) => void;
    onResize: (id: string, size: WidgetSize) => void;
    onLock: (id: string, locked: boolean) => void;
    onEdit: (id: string) => void;
    /** `byKey`: from the keyboard, whose focus goes with the card. */
    onRemove: (id: string, byKey: boolean) => void;
}

export interface BoardProps {
    widgets: readonly WidgetDto[];
    filters: DashboardFilters | null;
    /** Null while the dashboard is only looked at. */
    arranging: Arranging | null;
    /** The cards that came a moment ago: they are tinted, and the last one is in view. */
    landed: readonly string[];
}

/** A card in the hand: the place in the list it will take, and its picture under the pointer. */
interface Carried {
    id: string;
    to: number;
    picture: Node;
}

const GRIP = '[data-grip]';
/** Over the page and both bars, under drawers and dialogs. */
const IN_HAND = 1250;
const DROP = { duration: 200, easing: 'cubic-bezier(0.2, 0, 0, 1)' } as const;
/** The board says itself where a card went, by name. */
const NO_WORDS: Announcements = { onDragStart: () => undefined, onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: () => undefined };

/**
 * The widgets of a saved dashboard in their places, to look at or to arrange. It is the same board for both, so that no
 * card is drawn again, changes its size or jumps when arranging starts.
 *
 * While a card is carried, the others already stand where they will stay (CSS `order`; the list itself changes on the
 * drop). With cards of four widths, an order says little about the picture it makes, so the picture is what is shown.
 */
export function Board({ widgets, filters, arranging, landed }: BoardProps) {
    const still = useReducedMotion();
    const grid = useRef<HTMLDivElement>(null);
    const track = useRef<Track | null>(null);
    const [carried, setCarried] = useState<Carried | null>(null);
    /** The card moved last: its grip has the focus. One moved by key is followed by the page, too. */
    const [held, setHeld] = useState<{ id: string; follow: boolean } | null>(null);
    const [said, setSaid] = useState('');
    // The grip is also a button: a press that doesn't move is not a drag.
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

    const from = carried ? widgets.findIndex(({ id }) => id === carried.id) : -1;
    const order = carried && from >= 0 ? arrayMove([...widgets.keys()], from, carried.to) : null;
    const shown = order ? order.map((i) => widgets[i]) : widgets;

    /** Puts a card at another place of the list. */
    const put = (card: number, to: number) => {
        if (card !== to) arranging?.onOrder(arrayMove([...widgets], card, to));
        setSaid(`${widgetName(widgets[card])}, place ${to + 1} of ${widgets.length}`);
    };

    const lift = ({ active }: DragStartEvent) => {
        const at = widgets.findIndex(({ id }) => id === active.id);
        const cell = grid.current?.children[at];
        if (!grid.current || !cell) return;
        track.current = measureTrack(grid.current);
        setCarried({ id: widgets[at].id, to: at, picture: pictureOf(cell) });
    };
    const carry = ({ active }: DragMoveEvent) => {
        const card = active.rect.current.translated;
        const board = grid.current?.getBoundingClientRect();
        // The list can change under the hand when the dashboard is read again.
        if (!carried || from < 0 || !card || !board || track.current?.cards.length !== widgets.length) return;
        const to = landingPlace(track.current, from, carried.to, { x: card.left - board.left, y: card.top - board.top });
        if (to !== carried.to) setCarried({ ...carried, to });
    };
    const letGo = () => {
        if (carried) setHeld({ id: carried.id, follow: false });
        setCarried(null);
    };
    const drop = () => {
        if (carried && from >= 0) put(from, carried.to);
        letGo();
    };

    useEffect(() => {
        const cell = grid.current && held ? cellOf(grid.current, held.id) : null;
        if (!grid.current || !cell) return;
        // The browser drops the focus of an element that takes another place on the page, or was hidden for a moment.
        cell.querySelector<HTMLElement>(GRIP)?.focus({ preventScroll: true });
        if (held?.follow) reveal(grid.current, cell, still);
    }, [held, still]);

    useEffect(() => {
        const last = landed.at(-1);
        const cell = grid.current && last ? cellOf(grid.current, last) : null;
        if (!grid.current || !cell) return;
        reveal(grid.current, cell, still);
        // Undo went with its note: the card that is back takes the focus over.
        if (document.activeElement === document.body) cell.querySelector<HTMLElement>(GRIP)?.focus({ preventScroll: true });
    }, [landed, still]);

    return (
        <DndContext sensors={sensors} accessibility={{ announcements: NO_WORDS }} onDragStart={lift} onDragMove={carry} onDragEnd={drop} onDragCancel={letGo}>
            <Glide grid={grid} on={shown.map(({ id, size }) => `${id} ${size}`).join()} still={still} sx={gridSx}>
                {widgets.map((widget, i) => (
                    <BoardCell
                        key={widget.id}
                        widget={widget}
                        filters={filters}
                        place={order?.indexOf(i)}
                        landed={landed.includes(widget.id)}
                        actions={
                            arranging && {
                                locks: arranging.locks,
                                movable: widgets.length > 1,
                                held: held?.id === widget.id,
                                onLeave: () => setHeld(null),
                                onMove: (by) => {
                                    if (!widgets[i + by]) return;
                                    put(i, i + by);
                                    setHeld({ id: widget.id, follow: true });
                                },
                                onResize: (size) => arranging.onResize(widget.id, size),
                                onEdit: () => arranging.onEdit(widget.id),
                                onLock: (locked) => arranging.onLock(widget.id, locked),
                                onRemove: (byKey) => arranging.onRemove(widget.id, byKey),
                            }
                        }
                    />
                ))}
            </Glide>
            <Box role="status" sx={srOnly}>
                {said}
            </Box>
            {/* While a card is carried, nothing under the pointer reacts to it. */}
            {carried && <Box aria-hidden sx={{ position: 'fixed', inset: 0, zIndex: IN_HAND, cursor: 'grabbing' }} />}
            <DragOverlay zIndex={IN_HAND} style={{ pointerEvents: 'none' }} dropAnimation={still ? null : DROP}>
                {carried && (
                    <Box
                        aria-hidden
                        ref={(box: HTMLElement | null) => box?.replaceChildren(carried.picture)}
                        // On a phone a card can be taller than the screen; its top is enough to know it by.
                        sx={{ display: 'grid', height: '100%', maxHeight: { xs: '50vh', md: 'none' }, overflow: 'hidden', borderRadius: '16px', boxShadow: dash.shadowPop, opacity: 0.96 }}
                    />
                )}
            </DragOverlay>
        </DndContext>
    );
}

const cellOf = (grid: HTMLElement, id: string) => grid.querySelector<HTMLElement>(`:scope > [data-cell="${CSS.escape(id)}"]`);

/** A card as it looks right now, to carry around: nothing in it is drawn or read a second time. */
function pictureOf(cell: Element): Node {
    const picture = cell.cloneNode(true) as HTMLElement;
    picture.inert = true;
    picture.removeAttribute('data-cell');
    picture.removeAttribute('data-widget-cell');
    return picture;
}

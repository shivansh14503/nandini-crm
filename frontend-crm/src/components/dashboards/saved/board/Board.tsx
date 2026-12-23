'use client';

import { useEffect, useRef, useState } from 'react';
import { DndContext, DragOverlay, PointerSensor, useSensor, useSensors, type Announcements, type DragMoveEvent, type DragStartEvent } from '@dnd-kit/core';
import { Box, useTheme } from '@mui/material';
import { useReducedMotion } from '@/components/common/motion/motionPreference';
import type { DashboardFilters, WidgetDto, WidgetSize } from '@/types/dashboard.types';
import { dash, srOnly, tint } from '../../kit/dash';
import type { DashletActions } from '../dashlet/DashletTools';
import { widgetName } from '../widgetFace';
import { cellsOf, put, sameSlot, slotOf, slotsOf, without, type Slot } from './arrange';
import { BoardCell } from './BoardCell';
import type { Locks } from './CardTools';
import { Glide } from './Glide';
import { cardSx, cellSx, gridSx, landingSlot, measureTrack, placesOf, reveal, type GridOptions, type Track } from './grid';

/** What arranging a board does. */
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
    /** The people and period of the page. */
    page: DashboardFilters | null;
    /** A built-in tab, which gives its lists more room on a tablet. */
    tab: boolean;
    /** The cards that have nothing to say right now: the others of their row take their place. */
    hidden: ReadonlySet<string>;
    /** Null while the board is only looked at. */
    arranging: Arranging | null;
    /** What can be done with a card while the board is looked at; null = nothing about it can be changed. */
    actionsOf: (widget: WidgetDto) => DashletActions | null;
    /** The card whose settings are open: the others stand back. */
    editing: string | null;
    /** The cards that came a moment ago: they are tinted, and the last one is in view. */
    landed: readonly string[];
}

/** A card in the hand: the place it will take among the others, its picture under the pointer, and its own size. */
interface Carried {
    id: string;
    slot: Slot;
    picture: Node;
    box: { left: number; top: number; width: number; height: number };
}

const GRIP = '[data-grip]';
/** Over the page and both bars, under drawers and dialogs. */
const IN_HAND = 1250;
const DROP = { duration: 200, easing: 'cubic-bezier(0.2, 0, 0, 1)' } as const;
/** The board says itself where a card went, by name. */
const NO_WORDS: Announcements = { onDragStart: () => undefined, onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: () => undefined };

/**
 * The widgets of a board in their places, to look at or to arrange. It is the same board for both, so that no card is drawn
 * again, changes its size or jumps when arranging starts.
 *
 * While a card is carried, the others already stand where they will stay (CSS `order`; the list itself changes on the
 * drop) around the outline of the place it will take: beside other cards, or under one.
 */
export function Board({ widgets, page, tab, hidden, arranging, actionsOf, editing, landed }: BoardProps) {
    const still = useReducedMotion();
    const theme = useTheme();
    const grid = useRef<HTMLDivElement>(null);
    const track = useRef<Track | null>(null);
    const [carried, setCarried] = useState<Carried | null>(null);
    /** The card moved last: its grip has the focus. One moved by key is followed by the page, too. */
    const [held, setHeld] = useState<{ id: string; follow: boolean } | null>(null);
    const [said, setSaid] = useState('');
    // The grip is also a button: a press that doesn't move is not a drag.
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

    const options: GridOptions = { tab, shows: (id) => !hidden.has(id) };
    const cells = cellsOf(widgets);
    const lifted = carried ? widgets.find(({ id }) => id === carried.id) : undefined;
    const others = lifted ? without(widgets, lifted.id) : [];
    /** The board as it will be if the card is dropped now. */
    const next = lifted && carried ? cellsOf(put(others, lifted, carried.slot)) : null;
    const places = placesOf(next ?? cells, options);
    /** Where a card will stand: the cell that will hold it, that cell's place in the grid, and its own place in the cell. */
    const seatOf = (id: string) => {
        const index = next?.findIndex((cell) => cell.widgets.some((widget) => widget.id === id)) ?? -1;
        const cell = next?.[index];
        return cell && { cell, index, at: cell.widgets.findIndex((widget) => widget.id === id) };
    };
    const landing = lifted && seatOf(lifted.id);

    /** Puts a card at another place among the others. */
    const move = (id: string, slot: Slot) => {
        const widget = widgets.find((other) => other.id === id);
        if (!widget) return;
        const rest = without(widgets, id);
        const now = put(rest, widget, slot);
        if (!sameSlot(slot, slotOf(widgets, id))) arranging?.onOrder(now);
        setSaid(`${widgetName(widget)}, place ${now.findIndex((other) => other.id === id) + 1} of ${now.length}${slot.under ? `, under ${widgetName(rest[slot.at - 1])}` : ''}`);
    };
    /** One place on or back, in reading order. */
    const step = (id: string, by: -1 | 1) => {
        const slots = slotsOf(without(widgets, id));
        const now = slotOf(widgets, id);
        const to = slots[slots.findIndex((slot) => sameSlot(slot, now)) + by];
        if (!to) return;
        move(id, to);
        setHeld({ id, follow: true });
    };

    const lift = ({ active }: DragStartEvent) => {
        const id = String(active.id);
        const card = grid.current && cardOf(grid.current, id);
        if (!grid.current || !card) return;
        track.current = measureTrack(grid.current, theme);
        setCarried({ id, slot: slotOf(widgets, id), picture: pictureOf(card), box: { left: card.offsetLeft, top: card.offsetTop, width: card.offsetWidth, height: card.offsetHeight } });
    };
    const carry = ({ active }: DragMoveEvent) => {
        const card = active.rect.current.translated;
        const board = grid.current?.getBoundingClientRect();
        // The list can change under the hand when the board is read again.
        if (!carried || !lifted || !card || !board || !track.current || widgets.some(({ id }) => !track.current?.heights.has(id))) return;
        const slot = landingSlot(track.current, others, lifted, carried.slot, { x: card.left - board.left, y: card.top - board.top }, options);
        if (!sameSlot(slot, carried.slot)) setCarried({ ...carried, slot });
    };
    const letGo = () => {
        if (carried) setHeld({ id: carried.id, follow: false });
        setCarried(null);
    };
    const drop = () => {
        if (carried && lifted) move(carried.id, carried.slot);
        letGo();
    };

    useEffect(() => {
        const card = grid.current && held ? cardOf(grid.current, held.id) : null;
        if (!grid.current || !card) return;
        // The browser drops the focus of an element that takes another place on the page, or was hidden for a moment.
        card.querySelector<HTMLElement>(GRIP)?.focus({ preventScroll: true });
        if (held?.follow) reveal(grid.current, card, still);
    }, [held, still]);

    useEffect(() => {
        const last = landed.at(-1);
        const card = grid.current && last ? cardOf(grid.current, last) : null;
        if (!grid.current || !card) return;
        reveal(grid.current, card, still);
        // Undo went with its note: the card that is back takes the focus over.
        if (document.activeElement === document.body) card.querySelector<HTMLElement>(GRIP)?.focus({ preventScroll: true });
    }, [landed, still]);

    // While it is arranged, the cards stand in the order they are listed in.
    const compact = tab && !arranging ? compactOrder(cells) : null;
    const outline = <Box aria-hidden data-landing style={{ height: carried?.box.height }} sx={{ borderRadius: '16px', outline: `2px dashed ${tint(dash.accent, 55)}`, outlineOffset: '-2px', backgroundColor: tint(dash.accent, 6) }} />;
    return (
        <DndContext sensors={sensors} accessibility={{ announcements: NO_WORDS }} onDragStart={lift} onDragMove={carry} onDragEnd={drop} onDragCancel={letGo}>
            <Glide grid={grid} on={(next ?? cells).map((cell) => `${cell.widgets.map(({ id }) => id).join('+')} ${cell.size}`).join()} still={still} sx={gridSx}>
                {cells.map((cell) => {
                    const stays = cell.widgets.find(({ id }) => id !== carried?.id);
                    const seat = stays && seatOf(stays.id);
                    const place = places.get(seat?.cell.id ?? cell.id) ?? places.get(cell.id);
                    if (!place && !next) return null;
                    return (
                        <Box
                            key={cell.id}
                            data-place
                            // Nothing is left in a cell whose only card is in the hand.
                            style={next ? { order: seat?.index, ...(stays ? {} : { display: 'contents' }) } : undefined}
                            sx={{ ...(place ? cellSx(place) : {}), ...(compact ? { order: { xs: compact.get(cell.id), lg: 0 } } : {}) }}
                        >
                            {cell.widgets.map((widget, i) => {
                                if (hidden.has(widget.id) && !next) return null;
                                const away = widget.id === carried?.id;
                                return (
                                    <BoardCell
                                        key={widget.id}
                                        widget={widget}
                                        page={page}
                                        style={away && carried ? { position: 'absolute', ...carried.box, visibility: 'hidden', pointerEvents: 'none' } : next ? { order: seatOf(widget.id)?.at } : undefined}
                                        sx={{ ...(place ? cardSx(place, widget.id) : {}), ...(compact && place?.flat ? { order: { xs: compact.get(widget.id), lg: 0 } } : {}) }}
                                        landed={landed.includes(widget.id)}
                                        dimmed={editing !== null && editing !== widget.id}
                                        lifted={away}
                                        actions={arranging ? null : actionsOf(widget)}
                                        arranging={
                                            arranging && {
                                                locks: arranging.locks,
                                                movable: widgets.length > 1,
                                                under: i > 0,
                                                held: held?.id === widget.id,
                                                onLeave: () => setHeld(null),
                                                onMove: (by) => step(widget.id, by),
                                                onResize: (size) => arranging.onResize(widget.id, size),
                                                onEdit: () => arranging.onEdit(widget.id),
                                                onLock: (locked) => arranging.onLock(widget.id, locked),
                                                onRemove: (byKey) => arranging.onRemove(widget.id, byKey),
                                            }
                                        }
                                    />
                                );
                            })}
                            {landing && carried?.slot.under && landing.cell.id === seat?.cell.id && <Box style={{ order: landing.at }}>{outline}</Box>}
                        </Box>
                    );
                })}
                {landing && !carried?.slot.under && (
                    <Box key="landing" data-place data-lifted style={{ order: landing.index }} sx={cellSx(places.get(landing.cell.id)!)}>
                        {outline}
                    </Box>
                )}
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

const cardOf = (grid: HTMLElement, id: string) => grid.querySelector<HTMLElement>(`[data-cell="${CSS.escape(id)}"]`);

/**
 * The order of a tab's cards where they stand under each other: as they are listed, but what comes next is said before the
 * long list it stands beside on a wide screen.
 */
function compactOrder(cells: ReturnType<typeof cellsOf<WidgetDto>>): Map<string, number> {
    const all = cells.flatMap(({ widgets }) => widgets);
    const isNext = ({ source }: WidgetDto) => source.kind === 'builtin' && source.widgetKey === 'next-up';
    const list = all.findIndex(({ source }) => source.kind === 'builtin' && source.widgetKey === 'today-queue');
    const at = all.findIndex(isNext);
    const order = list >= 0 && at > list ? [...all.slice(0, list), all[at], ...all.slice(list).filter((widget) => !isNext(widget))] : all;
    return new Map(order.map(({ id }, i) => [id, i]));
}

/** A card as it looks right now, to carry around: nothing in it is drawn or read a second time. */
function pictureOf(card: Element): Node {
    const picture = card.cloneNode(true) as HTMLElement;
    picture.inert = true;
    picture.removeAttribute('data-cell');
    picture.removeAttribute('data-widget-cell');
    return picture;
}

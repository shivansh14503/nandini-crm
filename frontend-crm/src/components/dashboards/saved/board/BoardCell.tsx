'use client';

import { useRef, type PointerEvent } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { Box } from '@mui/material';
import type { DashboardFilters, WidgetDto, WidgetSize } from '@/types/dashboard.types';
import { dash, HOVER, stillSx, tint, type Sx } from '../../kit/dash';
import { WidgetCard } from '../WidgetCard';
import { widgetName } from '../widgetFace';
import { CardTools, Grip, type Locks } from './CardTools';
import { cellSx, nearestSize, pulledTo, UNDER_BARS } from './grid';

/** Drawn over the whole card, and lets every press through. */
const over: Sx = { content: '""', position: 'absolute', inset: 0, borderRadius: '16px', pointerEvents: 'none' };

const placeSx: Sx = {
    position: 'relative',
    borderRadius: '16px',
    scrollMarginTop: UNDER_BARS,
    // A card that just came is tinted for a moment, so that the eye finds it.
    '&::after': { ...over, zIndex: 2, opacity: 0, backgroundColor: tint(dash.accent, 14), boxShadow: `inset 0 0 0 2px ${tint(dash.accent, 45)}`, transition: 'opacity 400ms ease-out', ...stillSx },
    '&[data-landed]::after': { opacity: 1, transition: 'none' },
    // The card in the hand leaves the outline of the place it will take.
    '&[data-lifted] > *': { visibility: 'hidden' },
    '&[data-lifted]': { outline: `2px dashed ${tint(dash.accent, 55)}`, outlineOffset: '-2px', backgroundColor: tint(dash.accent, 6) },
};
/** A card's own heading ends here, also a taller one: what the tools leave of it would only be a cut line. */
const HEADING = 56;
/** While a dashboard is arranged, what a card shows is only there to know it by: still, and a shade lighter, whatever layers it has of its own. */
const veiledSx: Sx = { '& > *': { isolation: 'isolate' }, '&::after': { ...over, inset: '1px', borderRadius: '15px', background: `linear-gradient(${dash.card} ${HEADING}px, ${tint(dash.card, 42)} ${HEADING + 5}px)` } };

/** What can be done with a card while its dashboard is arranged. */
export interface CellActions {
    locks: Locks;
    /** There is another card to change places with. */
    movable: boolean;
    /** It was moved a moment ago, and holds the focus until that leaves it (`onLeave`). */
    held: boolean;
    onLeave: () => void;
    onMove: (by: -1 | 1) => void;
    onResize: (size: WidgetSize) => void;
    onEdit: () => void;
    onLock: (locked: boolean) => void;
    onRemove: (byKey: boolean) => void;
}

export interface BoardCellProps {
    widget: WidgetDto;
    filters: DashboardFilters | null;
    /** Its place on the board while a card is carried over it; otherwise the one it has in the list. */
    place?: number;
    landed: boolean;
    /** Null: the dashboard is only looked at. */
    actions: CellActions | null;
}

/** A widget in its place on the board, with its tools over it while the dashboard is arranged. */
export function BoardCell({ widget, filters, place, landed, actions }: BoardCellProps) {
    const movable = Boolean(actions?.movable);
    const { setNodeRef, setActivatorNodeRef, listeners, isDragging } = useDraggable({ id: widget.id, disabled: !movable });
    return (
        <Box ref={setNodeRef} data-cell={widget.id} data-widget-cell data-lifted={isDragging || undefined} data-landed={landed || undefined} style={{ order: place }} sx={{ ...cellSx(widget.size), ...placeSx }}>
            <Box inert={Boolean(actions)} sx={{ position: 'relative', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0, ...(actions ? veiledSx : {}) }}>
                <WidgetCard widget={widget} filters={filters} />
            </Box>
            {actions && (
                <>
                    <CardTools
                        widget={widget}
                        locks={actions.locks}
                        grip={movable && <Grip name={widgetName(widget)} attach={setActivatorNodeRef} listeners={listeners} quiet={actions.held} onMove={actions.onMove} onBlur={actions.onLeave} />}
                        onResize={actions.onResize}
                        onEdit={actions.onEdit}
                        onLock={actions.onLock}
                        onRemove={actions.onRemove}
                    />
                    <Edge size={widget.size} onResize={actions.onResize} />
                </>
            )}
        </Box>
    );
}

/**
 * The right edge of a card: pulled sideways, the card takes the nearest width. From the width of a laptop on, where the
 * widths differ; the width menu does the same everywhere, by key too.
 */
function Edge({ size, onResize }: { size: WidgetSize; onResize: (size: WidgetSize) => void }) {
    const pulling = useRef(false);
    const pull = ({ currentTarget, clientX }: PointerEvent<HTMLElement>) => {
        const cell = currentTarget.parentElement;
        const grid = cell?.parentElement;
        if (!pulling.current || !cell || !grid) return;
        const { columns, room } = pulledTo(grid, cell, clientX);
        const next = nearestSize(columns, room);
        if (next !== size) onResize(next);
    };
    const letGo = () => {
        pulling.current = false;
    };
    return (
        <Box
            aria-hidden
            data-edge
            onPointerDown={({ button, currentTarget, pointerId }) => {
                if (button !== 0) return;
                currentTarget.setPointerCapture(pointerId);
                pulling.current = true;
            }}
            onPointerMove={pull}
            onPointerUp={letGo}
            onPointerCancel={letGo}
            sx={{
                display: { xs: 'none', md: 'grid' },
                placeItems: 'center',
                position: 'absolute',
                top: 0,
                bottom: 0,
                // In the gap between two cards.
                right: '-16px',
                width: 16,
                cursor: 'ew-resize',
                touchAction: 'none',
                '&::before': { content: '""', width: 4, height: 36, borderRadius: '2px', backgroundColor: dash.lineStrong, transition: `background-color ${HOVER}, height ${HOVER}`, ...stillSx },
                '&:hover::before, &:active::before': { height: 56, backgroundColor: dash.accent },
            }}
        />
    );
}

'use client';

import { useRef, type CSSProperties, type PointerEvent } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { Box } from '@mui/material';
import type { DashboardFilters, WidgetDto, WidgetSize } from '@/types/dashboard.types';
import { DashletHeadProvider } from '../../kit/CardHeading';
import { dash, HOVER, stillSx, tint, type Sx } from '../../kit/dash';
import { DashletNotes } from '../dashlet/DashletNotes';
import { DashletTools, type DashletActions } from '../dashlet/DashletTools';
import { WidgetCard } from '../WidgetCard';
import { widgetAbout, widgetName } from '../widgetFace';
import { CardTools, Grip, type Locks } from './CardTools';
import { nearestSize, pulledTo, UNDER_BARS } from './grid';

/** Drawn over the whole card, and lets every press through. */
const over: Sx = { content: '""', position: 'absolute', inset: 0, borderRadius: '16px', pointerEvents: 'none' };

const placeSx: Sx = {
    position: 'relative',
    // Its tools and its rows go by the width of the card, not of the window.
    containerType: 'inline-size',
    containerName: 'dashlet',
    borderRadius: '16px',
    scrollMarginTop: UNDER_BARS,
    transition: `opacity ${HOVER}`,
    // A card that just came is tinted for a moment, so that the eye finds it.
    '&::after': { ...over, zIndex: 2, opacity: 0, backgroundColor: tint(dash.accent, 14), boxShadow: `inset 0 0 0 2px ${tint(dash.accent, 45)}`, transition: 'opacity 400ms ease-out', ...stillSx },
    '&[data-landed]::after': { opacity: 1, transition: 'none' },
    ...stillSx,
};
/** A card's own heading ends here, also a taller one: what the tools leave of it would only be a cut line. */
const HEADING = 56;
/** While a board is arranged, what a card shows is only there to know it by: still, and a shade lighter, whatever layers it has of its own. */
const veiledSx: Sx = { '& > *': { isolation: 'isolate' }, '&::after': { ...over, inset: '1px', borderRadius: '15px', background: `linear-gradient(${dash.card} ${HEADING}px, ${tint(dash.card, 42)} ${HEADING + 5}px)` } };

/** What can be done with a card while its board is arranged. */
export interface CellArranging {
    locks: Locks;
    /** There is another card to change places with. */
    movable: boolean;
    /** It stands under another one, whose width it has. */
    under: boolean;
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
    page: DashboardFilters | null;
    /** The page has a picker for its period. */
    timed: boolean;
    /** The board is a built-in tab. */
    tab: boolean;
    /** The board has less room than the window: widths don't show. */
    squeezed: boolean;
    /** An admin set it for everyone in the role, and the viewer is not one who may change that. */
    kept: boolean;
    /** Where the board puts it. */
    sx: Sx;
    style?: CSSProperties;
    landed: boolean;
    /** Another card is being set up: this one stands back. */
    dimmed: boolean;
    /** It is in the hand; what is left here is only what the hand holds on to. */
    lifted: boolean;
    /** What can be done with it while the board is looked at; null = it can only be refreshed. */
    actions: DashletActions | null;
    /** Null: the board is only looked at. */
    arranging: CellArranging | null;
}

/** A widget in its place on the board: with its tools in its own heading, or over it while the board is arranged. */
export function BoardCell({ widget, page, timed, tab, squeezed, kept, sx, style, landed, dimmed, lifted, actions, arranging }: BoardCellProps) {
    const movable = Boolean(arranging?.movable);
    const { setNodeRef, setActivatorNodeRef, listeners } = useDraggable({ id: widget.id, disabled: !movable });
    const name = widgetName(widget);
    const head = {
        name,
        about: widgetAbout(widget),
        notes: <DashletNotes widget={widget} page={page} timed={timed} onSet={actions?.onSet ?? null} onEdit={actions?.onEdit ?? null} />,
        tools: arranging ? null : <DashletTools widget={widget} page={page} timed={timed} tab={tab} actions={actions} kept={kept} />,
    };
    return (
        <Box ref={setNodeRef} data-cell={widget.id} data-widget-cell data-lifted={lifted || undefined} data-landed={landed || undefined} style={style} sx={{ ...sx, ...placeSx, ...(dimmed ? { opacity: 0.45 } : {}) }}>
            <Box inert={Boolean(arranging)} sx={{ position: 'relative', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0, ...(arranging ? veiledSx : {}) }}>
                <DashletHeadProvider head={head}>
                    <WidgetCard widget={widget} page={page} tab={tab} />
                </DashletHeadProvider>
            </Box>
            {arranging && (
                <>
                    <CardTools
                        widget={widget}
                        locks={arranging.locks}
                        grip={movable && <Grip name={name} attach={setActivatorNodeRef} listeners={listeners} quiet={arranging.held} onMove={arranging.onMove} onBlur={arranging.onLeave} />}
                        onResize={arranging.onResize}
                        onEdit={arranging.onEdit}
                        onLock={arranging.onLock}
                        onRemove={arranging.onRemove}
                    />
                    {!arranging.under && !squeezed && <Edge size={widget.size} onResize={arranging.onResize} />}
                </>
            )}
        </Box>
    );
}

/**
 * The right edge of a card: pulled sideways, the card (and the ones under it) takes the nearest width. From the width of a
 * laptop on, where the widths differ; the width menu does the same everywhere, by key too.
 */
function Edge({ size, onResize }: { size: WidgetSize; onResize: (size: WidgetSize) => void }) {
    const pulling = useRef(false);
    const pull = ({ currentTarget, clientX }: PointerEvent<HTMLElement>) => {
        const place = currentTarget.closest<HTMLElement>('[data-place]');
        const grid = place?.parentElement;
        if (!pulling.current || !place || !grid) return;
        const { columns, room } = pulledTo(grid, place, clientX);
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
                display: { xs: 'none', lg: 'grid' },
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

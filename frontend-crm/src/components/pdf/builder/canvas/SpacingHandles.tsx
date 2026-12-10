'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';
import type { Box as Sides, Style } from '@/lib/pdf-document';
import { OWN_DRAG_ATTR } from './canvasDom';

/**
 * Handles on the selected section, column or block (CRM-412): a strip along each edge is dragged to set the padding
 * on that side, and one outside each edge to set the margin (columns have none). The value shows while dragging;
 * Shift sets all four sides at once. The numbers in the Styling tab's Spacing group say the same.
 * The strips lie above the column resize bars, which stay reachable from the neighbouring column's side.
 */

type Side = keyof Sides;
type Spacing = 'padding' | 'margin';

const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];
const NO_SPACE: Sides = { top: 0, right: 0, bottom: 0, left: 0 };
/** Millimetres: the schema's limit for a side, and the step values are rounded to. */
const MAX_MM = 100;
const STEP_MM = 0.5;
/** Thickness (px) of a strip whose side has no spacing yet, so it can still be caught. */
const MIN_STRIP = 5;

const TINT: Record<Spacing, string> = { padding: '22, 163, 74', margin: '234, 88, 12' };

/** Where `el` sits inside `host`, in percent of the host's box: the same at every zoom of the page. */
export function frameIn(host: HTMLElement, el: HTMLElement): { left: number; top: number; width: number; height: number } | null {
    const outer = host.getBoundingClientRect();
    const inner = el.getBoundingClientRect();
    if (!outer.width || !outer.height) return null;
    return { left: ((inner.left - outer.left) / outer.width) * 100, top: ((inner.top - outer.top) / outer.height) * 100, width: (inner.width / outer.width) * 100, height: (inner.height / outer.height) * 100 };
}

/** Screen pixels per millimetre where `ruler` (an element 10 mm wide) is drawn, zoom included. */
export const pxPerMm = (ruler: HTMLElement | null): number => (ruler ? ruler.getBoundingClientRect().width / 10 : 0) || 96 / 25.4;

export const RULER_STYLE: React.CSSProperties = { position: 'absolute', width: '10mm', height: 0, visibility: 'hidden', pointerEvents: 'none' };

/** The small label beside a handle being dragged. */
export function DragValue({ text, sx }: { text: string; sx?: object }) {
    return (
        <Box sx={{ position: 'absolute', zIndex: 30, px: 0.75, py: '1px', borderRadius: '4px', backgroundColor: '#0f172a', color: '#fff', fontSize: '10px', fontWeight: 700, lineHeight: 1.6, whiteSpace: 'nowrap', pointerEvents: 'none', fontFamily: 'Inter, "Segoe UI", Arial, sans-serif', ...sx }}>
            {text}
        </Box>
    );
}

interface Props {
    /** The element whose box the style shapes (its padding box is inside it, its margin around it). */
    boxRef: React.RefObject<HTMLElement | null>;
    style: Style;
    /** Columns are table cells: they have padding only. */
    margin: boolean;
    onChange: (spacing: Spacing, sides: Sides, key: string) => void;
}

export function SpacingHandles({ boxRef, style, margin, onChange }: Props) {
    const frameRef = useRef<HTMLDivElement>(null);
    const rulerRef = useRef<HTMLDivElement>(null);
    const [frame, setFrame] = useState<ReturnType<typeof frameIn>>(null);
    const [drag, setDrag] = useState<{ spacing: Spacing; side: Side; value: number; all: boolean } | null>(null);
    const start = useRef<{ x: number; y: number; value: number; scale: number } | null>(null);

    // The box is measured after every render: its place changes with the style, the content and the page's zoom.
    useLayoutEffect(() => {
        const box = boxRef.current;
        const host = frameRef.current?.parentElement;
        if (!box || !host) return;
        const measure = () => {
            const next = frameIn(host, box);
            setFrame((prev) => (prev && next && Math.abs(prev.left - next.left) + Math.abs(prev.top - next.top) + Math.abs(prev.width - next.width) + Math.abs(prev.height - next.height) < 0.01 ? prev : next));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(box);
        observer.observe(host);
        return () => observer.disconnect();
    });

    const border = style.border && style.border.width > 0 ? style.border : null;
    const edge = (side: Side): number => (border?.sides[side] ? border.width : 0);
    const sidesOf = (spacing: Spacing): Sides => style[spacing] ?? NO_SPACE;

    const strip = (spacing: Spacing, side: Side) => {
        const value = sidesOf(spacing)[side];
        const vertical = side === 'top' || side === 'bottom';
        const thickness = `max(${value}mm, ${MIN_STRIP}px)`;
        const active = drag?.spacing === spacing && (drag.side === side || drag.all);
        // Padding strips lie inside the border, margin strips outside the box.
        const place: Record<string, string | number> =
            spacing === 'padding'
                ? { [side]: edge(side), ...(vertical ? { left: edge('left'), right: edge('right'), height: thickness } : { top: edge('top'), bottom: edge('bottom'), width: thickness }) }
                : { [side]: `calc(-1 * ${thickness})`, ...(vertical ? { left: 0, right: 0, height: thickness } : { top: 0, bottom: 0, width: thickness }) };
        const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            start.current = { x: e.clientX, y: e.clientY, value, scale: pxPerMm(rulerRef.current) };
            setDrag({ spacing, side, value, all: e.shiftKey });
        };
        const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
            const s = start.current;
            if (!s) return;
            const travel = vertical ? e.clientY - s.y : e.clientX - s.x;
            // Pulling towards the inside of the box adds padding; a margin grows the way its space opens.
            const grows = side === 'top' || side === 'left' || (side === 'bottom' && spacing === 'margin') ? travel : -travel;
            const next = Math.min(MAX_MM, Math.max(0, Math.round((s.value + grows / s.scale) / STEP_MM) * STEP_MM));
            const all = e.shiftKey;
            setDrag({ spacing, side, value: next, all });
            const sides = sidesOf(spacing);
            if (all ? SIDES.every((each) => sides[each] === next) : sides[side] === next) return;
            onChange(spacing, all ? { top: next, right: next, bottom: next, left: next } : { ...sides, [side]: next }, `${spacing}:${all ? 'all' : side}`);
        };
        const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
            start.current = null;
            setDrag(null);
            if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        };
        const name = `${spacing === 'padding' ? 'Padding' : 'Margin'} ${side}`;
        return (
            <Box
                key={`${spacing}:${side}`}
                role="slider"
                aria-label={name}
                aria-orientation={vertical ? 'vertical' : 'horizontal'}
                aria-valuemin={0}
                aria-valuemax={MAX_MM}
                aria-valuenow={value}
                aria-valuetext={`${value} mm`}
                title={`${name}: ${value} mm. Drag to change; hold Shift for all four sides.`}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                sx={{
                    position: 'absolute',
                    ...place,
                    pointerEvents: 'auto',
                    touchAction: 'none',
                    cursor: vertical ? 'ns-resize' : 'ew-resize',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: active ? `rgba(${TINT[spacing]}, 0.28)` : 'transparent',
                    '&:hover': { backgroundColor: `rgba(${TINT[spacing]}, 0.28)` },
                    // The mark in the middle that says "there is a handle here".
                    '&::after': { content: '""', borderRadius: 2, backgroundColor: `rgb(${TINT[spacing]})`, opacity: 0.75, ...(vertical ? { width: 14, height: 3 } : { width: 3, height: 14 }) },
                }}
            />
        );
    };

    return (
        <div
            ref={frameRef}
            {...{ [OWN_DRAG_ATTR]: '' }}
            style={{ position: 'absolute', zIndex: 16, pointerEvents: 'none', ...(frame ? { left: `${frame.left}%`, top: `${frame.top}%`, width: `${frame.width}%`, height: `${frame.height}%` } : { display: 'none' }) }}
        >
            <div ref={rulerRef} style={RULER_STYLE} />
            {margin && SIDES.map((side) => strip('margin', side))}
            {SIDES.map((side) => strip('padding', side))}
            {drag && <DragValue text={`${drag.spacing === 'padding' ? 'Padding' : 'Margin'}${drag.all ? '' : ` ${drag.side}`}: ${drag.value} mm`} sx={{ left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }} />}
        </div>
    );
}

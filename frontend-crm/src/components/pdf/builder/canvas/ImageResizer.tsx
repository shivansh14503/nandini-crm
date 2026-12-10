'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';
import type { BlockOf } from '@/lib/pdf-document';
import { OWN_DRAG_ATTR } from './canvasDom';
import { DragValue, frameIn, pxPerMm, RULER_STYLE } from './SpacingHandles';

/**
 * Corner handles on the selected Image block (CRM-412): dragging one sets the image's width, and its height with it
 * when a height is set, keeping the shape. The size shows while dragging, in the Width / Height boxes' millimetres.
 */

const ACCENT = '#2563eb';
const MIN_MM = 5;
const MAX_MM = 300;
const round = (mm: number): number => Math.round(mm * 2) / 2;

type Corner = 'nw' | 'ne' | 'sw' | 'se';
const CORNERS: readonly Corner[] = ['nw', 'ne', 'sw', 'se'];

interface Size {
    widthMm: number;
    heightMm: number;
}

export function ImageResizer({ block, contentRef, html, onResize }: { block: BlockOf<'image'>; contentRef: React.RefObject<HTMLElement | null>; html: string; onResize: (size: Size) => void }) {
    const frameRef = useRef<HTMLDivElement>(null);
    const rulerRef = useRef<HTMLDivElement>(null);
    const [frame, setFrame] = useState<ReturnType<typeof frameIn>>(null);
    const [size, setSize] = useState<Size | null>(null);
    const start = useRef<{ x: number; scale: number; width: number; ratio: number; limit: number } | null>(null);
    const { widthMm, heightMm, align } = block.props;

    useLayoutEffect(() => {
        const host = frameRef.current?.parentElement;
        const img = contentRef.current?.querySelector('img');
        if (!host || !img) {
            setFrame(null);
            return;
        }
        const measure = () => {
            const next = frameIn(host, img);
            setFrame((prev) => (prev && next && Math.abs(prev.left - next.left) + Math.abs(prev.top - next.top) + Math.abs(prev.width - next.width) + Math.abs(prev.height - next.height) < 0.01 ? prev : next));
        };
        measure();
        // The picture's own size is known only once it has loaded.
        img.addEventListener('load', measure);
        const observer = new ResizeObserver(measure);
        observer.observe(img);
        observer.observe(host);
        return () => {
            img.removeEventListener('load', measure);
            observer.disconnect();
        };
    }, [contentRef, html, widthMm, heightMm, align]);

    const handle = (corner: Corner) => {
        const left = corner === 'nw' || corner === 'sw';
        const top = corner === 'nw' || corner === 'ne';
        const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
            const img = contentRef.current?.querySelector('img');
            if (e.button !== 0 || !img) return;
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            const scale = pxPerMm(rulerRef.current);
            const box = img.getBoundingClientRect();
            // No wider than the room the block has for it.
            const room = (contentRef.current?.getBoundingClientRect().width ?? 0) / scale;
            start.current = { x: e.clientX, scale, width: box.width / scale, ratio: box.width ? box.height / box.width : 0, limit: Math.min(MAX_MM, room || MAX_MM) };
        };
        const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
            const s = start.current;
            if (!s) return;
            // A centred picture grows on both sides, so the corner stays under the pointer.
            const travel = ((left ? s.x - e.clientX : e.clientX - s.x) / s.scale) * (align === 'center' ? 2 : 1);
            const width = round(Math.min(s.limit, Math.max(MIN_MM, s.width + travel)));
            const next = { widthMm: width, heightMm: heightMm ? round(Math.max(1, width * s.ratio)) : 0 };
            setSize(next);
            if (next.widthMm !== widthMm || next.heightMm !== heightMm) onResize(next);
        };
        const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
            start.current = null;
            setSize(null);
            if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        };
        return (
            <Box
                key={corner}
                role="slider"
                aria-label="Resize image"
                aria-valuemin={MIN_MM}
                aria-valuemax={MAX_MM}
                aria-valuenow={widthMm}
                aria-valuetext={widthMm ? `${widthMm} mm wide` : 'Natural size'}
                title="Drag to resize the image"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                sx={{
                    position: 'absolute',
                    [left ? 'left' : 'right']: -6,
                    [top ? 'top' : 'bottom']: -6,
                    width: 12,
                    height: 12,
                    borderRadius: '3px',
                    backgroundColor: '#fff',
                    border: `2px solid ${ACCENT}`,
                    boxShadow: '0 1px 3px rgba(15,23,42,0.25)',
                    cursor: left === top ? 'nwse-resize' : 'nesw-resize',
                    pointerEvents: 'auto',
                    touchAction: 'none',
                    // A larger area to catch with a finger.
                    '&::after': { content: '""', position: 'absolute', inset: -10 },
                }}
            />
        );
    };

    return (
        <div
            ref={frameRef}
            {...{ [OWN_DRAG_ATTR]: '' }}
            style={{ position: 'absolute', zIndex: 17, pointerEvents: 'none', ...(frame ? { left: `${frame.left}%`, top: `${frame.top}%`, width: `${frame.width}%`, height: `${frame.height}%`, outline: `1px solid ${ACCENT}` } : { display: 'none' }) }}
        >
            <div ref={rulerRef} style={RULER_STYLE} />
            {CORNERS.map(handle)}
            {size && <DragValue text={size.heightMm ? `${size.widthMm} × ${size.heightMm} mm` : `${size.widthMm} mm wide`} sx={{ left: '50%', bottom: -22, transform: 'translateX(-50%)' }} />}
        </div>
    );
}

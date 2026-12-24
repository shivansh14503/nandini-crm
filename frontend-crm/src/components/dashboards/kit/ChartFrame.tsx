'use client';

import { useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash, HOVER, stillSx, tint, tnum, type } from './dash';
import { Figure } from './Figure';
import { shortFigure } from './numbers';

/** One column of a chart: a day, a week, a month or a year. */
export interface ChartColumn {
    key: string;
    /** The label under it. Only every few columns get theirs drawn; the one with today always does. */
    axis: string;
    now: boolean;
    /** The tooltip: the exact figure, then what it is. */
    tip: string;
    /** The same for screen readers, as one line. */
    say: string;
    /** It counts nothing: there is nothing to open. */
    blank?: boolean;
}

export interface ChartBaseProps<C extends ChartColumn> {
    /** What is drawn, for screen readers. */
    label: string;
    columns: readonly C[];
    money?: boolean;
    /** The column being looked at: the headline of the card shows its figure. */
    point: number | null;
    onPoint: (index: number | null) => void;
    /** Opens the records a column counts. */
    onPick?: (index: number) => void;
    height?: ChartHeight;
}

export type ChartHeight = number | { xs: number; md: number };
const HEIGHT: ChartHeight = { xs: 190, md: 250 };
const LABELS = 6;
/** What a letter of a label takes, and what keeps two labels apart (px). */
const LETTER = 7;
const APART = 10;

interface ChartFrameProps<C extends ChartColumn> extends ChartBaseProps<C> {
    /** Round values from 0 up; the last one is the top of the chart. */
    ticks: readonly number[];
    /** Drawn behind the columns, over the whole plot. */
    marks?: ReactNode;
    /** What a column holds. */
    draw?: (column: C, index: number) => ReactNode;
}

/**
 * The frame of every chart over time: round ticks, a few labels, and one column per bar that takes the pointer over the
 * whole height of the plot. The pointer, a finger drawn across, or the arrow keys move from column to column; a press opens
 * the records of one. The chart is one stop for the Tab key.
 */
export function ChartFrame<C extends ChartColumn>({ label, columns, ticks, money = false, point, onPoint, onPick, height = HEIGHT, marks, draw }: ChartFrameProps<C>) {
    const [stop, setStop] = useState<string | null>(null);
    const top = ticks[ticks.length - 1];
    const now = columns.findIndex((column) => column.now);
    const anchor = Math.max(now, 0);
    const every = Math.max(1, Math.ceil(columns.length / LABELS));
    /** Under this width of the plot there is room for every other label only. */
    const tight = Math.ceil((columns.length / every) * (Math.max(0, ...columns.map(({ axis }) => axis.length)) * LETTER + APART));
    const tabStop = columns.some((column) => column.key === stop) ? stop : columns[now < 0 ? columns.length - 1 : now]?.key;
    const gutter = `${Math.max(...ticks.map((tick) => shortFigure(tick, money).length)) + 1}ch`;

    const follow = (event: PointerEvent<HTMLElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        const index = Math.max(0, Math.min(columns.length - 1, Math.floor(((event.clientX - box.left) / box.width) * columns.length)));
        if (index !== point) onPoint(index);
    };
    const step = (event: KeyboardEvent<HTMLElement>) => {
        const cells = Array.from(event.currentTarget.children) as HTMLElement[];
        const at = cells.findIndex((cell) => cell === document.activeElement);
        const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: cells.length - 1 }[event.key];
        if (at < 0 || to === undefined) return;
        event.preventDefault();
        cells[Math.max(0, Math.min(cells.length - 1, to))].focus();
    };

    return (
        <Box role="group" aria-label={label} sx={{ ...type.small, ...tnum }}>
            <Box sx={{ position: 'relative', height, ml: gutter, mt: '18px' }}>
                {ticks.map((tick, i) => (
                    <Box key={tick} aria-hidden sx={{ position: 'absolute', left: 0, right: 0, height: '1px', backgroundColor: i === 0 ? dash.lineStrong : dash.line }} style={{ bottom: `${(100 * tick) / top}%` }}>
                        <Box component="span" sx={{ position: 'absolute', right: '100%', mr: '8px', transform: 'translateY(-50%)', whiteSpace: 'nowrap' }}>
                            <Figure value={tick} money={money} />
                        </Box>
                    </Box>
                ))}
                {marks}
                <Box
                    onPointerMove={follow}
                    onPointerDown={(event) => {
                        // A finger keeps its events on the column it started on; let the next ones have them.
                        const from = event.target as Element;
                        if (from.hasPointerCapture?.(event.pointerId)) from.releasePointerCapture(event.pointerId);
                        follow(event);
                    }}
                    onPointerLeave={() => onPoint(null)}
                    onKeyDown={step}
                    sx={{ position: 'absolute', inset: 0, display: 'flex', touchAction: 'pan-y', userSelect: 'none' }}
                >
                    {columns.map((column, i) => (
                        <Box
                            key={column.key}
                            component={onPick ? 'button' : 'div'}
                            {...(onPick ? { type: 'button' as const, 'aria-disabled': column.blank || undefined, onClick: () => !column.blank && onPick(i) } : { role: 'img' })}
                            tabIndex={column.key === tabStop ? 0 : -1}
                            aria-label={column.say}
                            data-tip={column.tip}
                            data-lit={point === i}
                            onFocus={(event: FocusEvent<HTMLElement>) => {
                                setStop(column.key);
                                if (event.currentTarget.matches(':focus-visible')) onPoint(i);
                            }}
                            onBlur={() => onPoint(null)}
                            sx={{
                                appearance: 'none',
                                position: 'relative',
                                flex: '1 1 0',
                                minWidth: 0,
                                height: '100%',
                                p: 0,
                                border: 0,
                                borderRadius: '6px 6px 0 0',
                                font: 'inherit',
                                outline: 'none',
                                cursor: onPick && !column.blank ? 'pointer' : 'default',
                                backgroundColor: 'transparent',
                                transition: `background-color ${HOVER}`,
                                '&[data-lit="true"]': { backgroundColor: tint(dash.accent, 6) },
                                '&:focus-visible': { outline: '2px solid transparent', boxShadow: `inset 0 0 0 2px ${tint(dash.accent, 70)}` },
                                ...stillSx,
                            }}
                        >
                            {draw?.(column, i)}
                        </Box>
                    ))}
                </Box>
            </Box>
            <Box aria-hidden sx={{ display: 'flex', ml: gutter, height: 18, mt: '6px', containerType: 'inline-size' }}>
                {columns.map((column, i) => (
                    <Box key={column.key} sx={{ position: 'relative', flex: '1 1 0', minWidth: 0 }}>
                        {(i - anchor) % every === 0 && (
                            <Box
                                component="span"
                                sx={{
                                    position: 'absolute',
                                    left: '50%',
                                    transform: 'translateX(-50%)',
                                    whiteSpace: 'nowrap',
                                    ...(column.now ? { color: dash.accentText, fontWeight: 600 } : {}),
                                    ...(((i - anchor) / every) % 2 ? { [`@container (max-width: ${tight}px)`]: { display: 'none' } } : {}),
                                }}
                            >
                                {column.axis}
                            </Box>
                        )}
                    </Box>
                ))}
            </Box>
        </Box>
    );
}

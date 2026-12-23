'use client';

import { Box } from '@mui/material';
import { ChartFrame, type ChartBaseProps, type ChartColumn } from './ChartFrame';
import { dash, hueMark, MORPH, stillSx, tint, type Hue } from './dash';
import { axisTicks } from './numbers';

export interface TotalColumn extends ChartColumn {
    /** The total by the end of the column; null = it hasn't begun. */
    value: number | null;
    /** The same of the period before. */
    behind: number | null;
    /** How far into the column today is, 0 to 1; 1 for one that is over. */
    until: number;
}

export interface TotalChartProps extends ChartBaseProps<TotalColumn> {
    hue?: Hue;
    /** The goal of the whole period, and where an even pace would be by now. */
    goal?: { target: number; expected: number } | null;
}

type Point = readonly [x: number, y: number];
const path = (points: readonly Point[]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(3)} ${y.toFixed(3)}`).join('');

/** The running total through the period, against the period before (dashed grey) and an even pace to the goal (dotted). */
export function TotalChart({ hue = 'accent', columns, money = false, goal = null, ...frame }: TotalChartProps) {
    const max = Math.max(0, goal?.target ?? 0, ...columns.flatMap((column) => [column.value ?? 0, column.behind ?? 0]));
    const ticks = axisTicks(max, !money);
    const top = ticks[ticks.length - 1];
    const color = hueMark(hue);
    const wide = columns.length;
    const y = (value: number) => 100 - (100 * value) / top;

    const done = columns.flatMap((column, i): Point[] => (column.value === null ? [] : [[i + column.until, y(column.value)]]));
    const before = columns.flatMap((column, i): Point[] => (column.behind === null ? [] : [[i + 1, y(column.behind)]]));
    const last = done[done.length - 1];
    const line = done.length ? path([[0, 100], ...done]) : '';
    const pace: Point[] = goal ? [[0, 100], ...(last && last[0] < wide ? [[last[0], y(goal.expected)] as const] : []), [wide, y(goal.target)]] : [];
    const at = frame.point === null ? null : columns[frame.point];
    const lit = at && at.value !== null ? { left: `${(100 * (frame.point! + at.until)) / wide}%`, top: `${y(at.value)}%` } : null;

    return (
        <ChartFrame<TotalColumn>
            {...frame}
            columns={columns}
            money={money}
            ticks={ticks}
            marks={
                <Box aria-hidden sx={{ position: 'absolute', inset: 0, '& path': { fill: 'none', strokeLinejoin: 'round', strokeLinecap: 'round', vectorEffect: 'non-scaling-stroke', transition: `d ${MORPH}`, ...stillSx } }}>
                    <svg width="100%" height="100%" viewBox={`0 0 ${wide} 100`} preserveAspectRatio="none" focusable="false" style={{ display: 'block', overflow: 'visible' }}>
                        {before.length > 0 && <path d={path([[0, 100], ...before])} style={{ stroke: dash.prev, strokeWidth: 1.5, strokeDasharray: '5 4' }} />}
                        {pace.length > 0 && <path d={path(pace)} style={{ stroke: dash.ink2, strokeWidth: 1.5, strokeDasharray: '1 5' }} />}
                        {last && <path d={`${line}L${last[0].toFixed(3)} 100Z`} style={{ fill: tint(color, 9), stroke: 'none' }} />}
                        {last && <path d={line} style={{ stroke: color, strokeWidth: 2 }} />}
                    </svg>
                    {goal && (
                        <Box component="span" sx={{ position: 'absolute', right: 0, transform: 'translateY(-100%)', pb: '2px', color: dash.ink2, fontWeight: 600 }} style={{ top: `${y(goal.target)}%` }}>
                            Goal
                        </Box>
                    )}
                    {lit && (
                        <>
                            <Box data-ink sx={{ position: 'absolute', top: 0, bottom: 0, width: '1px', ml: '-0.5px', backgroundColor: dash.lineStrong }} style={{ left: lit.left }} />
                            <Box data-ink sx={{ position: 'absolute', width: 11, height: 11, m: '-5.5px', borderRadius: '50%', backgroundColor: color, border: `2px solid ${dash.card}` }} style={lit} />
                        </>
                    )}
                </Box>
            }
        />
    );
}

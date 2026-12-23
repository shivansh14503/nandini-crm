'use client';

import { Box } from '@mui/material';
import type { BarColumn } from '../../kit/BarChart';
import { ChartFrame, type ChartBaseProps } from '../../kit/ChartFrame';
import { dash, hueMark, MORPH, stillSx, tint, type Hue } from '../../kit/dash';
import { axisTicks } from '../../kit/numbers';

type Point = readonly [x: number, y: number];
const path = (points: readonly Point[]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(3)} ${y.toFixed(3)}`).join('');

/** The same columns as a `BarChart`'s, as a line through their middles: broken where there is no value, dashed to the column that isn't over yet. */
export function LineChart({ hue = 'accent', columns, money = false, ...frame }: ChartBaseProps<BarColumn> & { hue?: Hue }) {
    const ticks = axisTicks(Math.max(0, ...columns.map(({ value }) => value ?? 0)), !money);
    const top = ticks[ticks.length - 1];
    const wide = columns.length;
    const color = hueMark(hue);
    const y = (value: number) => 100 - (100 * value) / top;

    const lines: Point[][] = [];
    columns.forEach(({ value }, i) => {
        if (value === null) return;
        if (!i || columns[i - 1].value === null) lines.push([]);
        lines[lines.length - 1].push([i + 0.5, y(value)]);
    });
    const running = columns.findIndex((column) => column.running && column.value !== null) + 0.5;
    const over = lines.map((line) => line.filter(([x]) => x !== running));
    const toNow = lines.map((line) => line.slice(-2)).find((line) => line.length > 1 && line[1][0] === running);
    // A value between two gaps has no line to be on.
    const alone = lines.filter((line) => line.length === 1).map(([only]) => only);

    const at = frame.point === null ? null : columns[frame.point];
    const lit = at && at.value !== null ? ([frame.point! + 0.5, y(at.value)] as const) : null;
    const place = ([x, height]: Point) => ({ left: `${(100 * x) / wide}%`, top: `${height}%` });
    return (
        <ChartFrame<BarColumn>
            {...frame}
            columns={columns}
            money={money}
            ticks={ticks}
            marks={
                <Box aria-hidden sx={{ position: 'absolute', inset: 0, '& path': { fill: 'none', strokeLinejoin: 'round', strokeLinecap: 'round', vectorEffect: 'non-scaling-stroke', transition: `d ${MORPH}`, ...stillSx } }}>
                    <svg width="100%" height="100%" viewBox={`0 0 ${wide} 100`} preserveAspectRatio="none" focusable="false" style={{ display: 'block', overflow: 'visible' }}>
                        {lines.map((line, i) => (
                            <path key={`area:${i}`} d={`${path(line)}L${line[line.length - 1][0].toFixed(3)} 100L${line[0][0].toFixed(3)} 100Z`} style={{ fill: tint(color, 9), stroke: 'none' }} />
                        ))}
                        {over.map((line, i) => line.length > 1 && <path key={`line:${i}`} d={path(line)} style={{ stroke: color, strokeWidth: 2 }} />)}
                        {toNow && <path d={path(toNow)} style={{ stroke: color, strokeWidth: 2, strokeDasharray: '3 5' }} />}
                    </svg>
                    {alone.map((only) => (
                        <Box key={only[0]} sx={{ position: 'absolute', width: 7, height: 7, m: '-3.5px', borderRadius: '50%', backgroundColor: color }} style={place(only)} />
                    ))}
                    {lit && (
                        <>
                            <Box sx={{ position: 'absolute', top: 0, bottom: 0, width: '1px', ml: '-0.5px', backgroundColor: dash.lineStrong }} style={{ left: place(lit).left }} />
                            <Box sx={{ position: 'absolute', width: 11, height: 11, m: '-5.5px', borderRadius: '50%', backgroundColor: color, border: `2px solid ${dash.card}` }} style={place(lit)} />
                        </>
                    )}
                </Box>
            }
            // The tooltip stands at the line, not over the whole column.
            draw={({ value }) => value !== null && <Box aria-hidden data-tip-at sx={{ position: 'absolute', left: 0, right: 0, height: 0 }} style={{ top: `calc(${y(value)}% - 6px)` }} />}
        />
    );
}

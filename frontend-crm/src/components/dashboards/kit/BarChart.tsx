'use client';

import { Box } from '@mui/material';
import { ChartFrame, type ChartBaseProps, type ChartColumn } from './ChartFrame';
import { dash, HOVER, hueMark, MORPH, stillSx, type Hue } from './dash';
import { axisTicks } from './numbers';

export interface BarColumn extends ChartColumn {
    /** Null = it hasn't begun. */
    value: number | null;
    /** The pale bar behind it: the period before, or what it is a part of. */
    behind?: number | null;
    /** Not finished yet: drawn dashed, so a low bar doesn't read as a bad one. */
    running?: boolean;
}

export interface BarChartProps extends ChartBaseProps<BarColumn> {
    hue?: Hue;
}

/** Over the card, not see-through: the pale bar behind must not colour it. */
const wash = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, ${dash.card})`;

/**
 * A figure day by day (or week, month, year by the length of the period): pale bars with a solid cap, each in front of a
 * grey one for what it is compared with. The column pointed at is drawn solid. A new figure moves the bars to their new
 * heights.
 */
export function BarChart({ hue = 'accent', columns, money = false, ...frame }: BarChartProps) {
    const max = Math.max(0, ...columns.flatMap((column) => [column.value ?? 0, column.behind ?? 0]));
    const ticks = axisTicks(max, !money);
    const top = ticks[ticks.length - 1];
    const color = hueMark(hue);
    const high = (value: number) => ({ height: `max(${(100 * value) / top}%, 3px)` });
    // Few bars are wide: a cap that suits them; many are thin.
    const cap = columns.length > 20 ? 3 : 5;
    return (
        <ChartFrame<BarColumn>
            {...frame}
            columns={columns}
            money={money}
            ticks={ticks}
            draw={(column) => (
                <>
                    {!!column.behind && (
                        <Box
                            aria-hidden
                            sx={{ position: 'absolute', bottom: 0, left: '50%', transform: 'translateX(-50%)', width: 'min(84%, 44px)', borderRadius: '5px 5px 0 0', backgroundColor: dash.track, transition: `height ${MORPH}`, ...stillSx }}
                            style={high(column.behind)}
                        />
                    )}
                    <Box
                        aria-hidden
                        data-tip-at
                        sx={{
                            position: 'absolute',
                            bottom: 0,
                            left: '50%',
                            transform: 'translateX(-50%)',
                            width: 'min(58%, 28px)',
                            borderRadius: '4px 4px 0 0',
                            transition: `height ${MORPH}, background-color ${HOVER}`,
                            ...(column.running
                                ? { backgroundColor: wash(color, 9), border: `1.5px dashed ${color}`, borderBottom: 0 }
                                : { backgroundColor: wash(color, 24), backgroundImage: `linear-gradient(${color}, ${color})`, backgroundSize: `100% ${cap}px`, backgroundRepeat: 'no-repeat' }),
                            '[data-lit="true"] > &': { backgroundColor: column.running ? wash(color, 45) : color },
                            ...stillSx,
                        }}
                        style={column.value ? high(column.value) : { height: 0, border: 0 }}
                    />
                </>
            )}
        />
    );
}

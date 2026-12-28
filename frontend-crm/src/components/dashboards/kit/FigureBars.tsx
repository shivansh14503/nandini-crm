import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash, hatch, MORPH, stillSx, tint, tnum, type, wash } from './dash';

/** Where a bar begins, under its figure. */
const FIGURE = 22;

export interface FigureBar {
    key: string;
    value: number;
    /** On top of the bar. */
    figure: ReactNode;
    /** All of it, for the tooltip and for screen readers. */
    exact: string;
    /** What the bar is of: `November 2026`. */
    name: string;
    /** Not over yet: dashed and striped, so a low bar doesn't read as a bad one. */
    running?: boolean;
    /** How much of it went wrong, at its foot. */
    wrong?: number;
}

export interface FigureBarsProps {
    /** What they show, for screen readers. */
    label: string;
    bars: readonly FigureBar[];
    height: number;
    color?: string;
    /** A line across all of them. */
    goal?: number | null;
}

/** A few pale bars with a solid cap, each with its figure on top. */
export function FigureBars({ label, bars, height, color = dash.accent, goal = null }: FigureBarsProps) {
    const most = Math.max(...bars.map(({ value }) => value), goal ?? 0, 1);
    const high = (value: number) => `calc((100% - ${FIGURE}px) * ${value / most})`;
    return (
        <Box role="group" aria-label={label} sx={{ position: 'relative', display: 'flex', height, borderBottom: `1px solid ${dash.lineStrong}` }}>
            {goal !== null && <Box aria-hidden data-ink sx={{ position: 'absolute', left: 0, right: 0, borderTop: `1.5px dashed ${dash.ink2}` }} style={{ bottom: high(goal) }} />}
            {bars.map(({ key, value, figure, exact, name, running = false, wrong = 0 }) => (
                <Box key={key} role="img" aria-label={`${name}: ${exact}`} data-tip={`${exact}\n${name}`} sx={{ position: 'relative', flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end' }}>
                    <Box sx={{ height: FIGURE, px: '4px', fontSize: '0.75rem', lineHeight: `${FIGURE}px`, fontWeight: running ? 700 : 500, color: value ? dash.ink : dash.muted, whiteSpace: 'nowrap', ...(goal === null ? {} : { backgroundColor: dash.card }) }}>{figure}</Box>
                    <Box
                        data-ink
                        sx={{
                            width: 'min(64%, 46px)',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'flex-end',
                            borderRadius: '4px 4px 0 0',
                            transition: `height ${MORPH}`,
                            ...(running
                                ? { border: `1.5px dashed ${color}`, borderBottom: 0, backgroundColor: wash(color, 5), backgroundImage: `repeating-linear-gradient(135deg, ${tint(color, 20)} 0 3px, transparent 3px 7px)` }
                                : { backgroundColor: wash(color, 16), backgroundImage: `linear-gradient(${color}, ${color})`, backgroundSize: '100% 3px', backgroundRepeat: 'no-repeat' }),
                            ...stillSx,
                        }}
                        style={value ? { height: `max(${high(value)}, 3px)` } : { height: 0, border: 0 }}
                    >
                        {wrong > 0 && value > 0 && <Box sx={{ minHeight: 2, background: hatch(dash.warn) }} style={{ height: `${Math.min(100, (100 * wrong) / value)}%` }} />}
                    </Box>
                </Box>
            ))}
        </Box>
    );
}

/** The names under bars, each under its own. */
export const BarNames = ({ names }: { names: readonly { key: string; text: string }[] }) => (
    <Box aria-hidden sx={{ display: 'flex', ...type.small, color: dash.ink2, ...tnum }}>
        {names.map(({ key, text }) => (
            <Box key={key} sx={{ flex: '1 1 0', minWidth: 0, textAlign: 'center' }}>
                {text}
            </Box>
        ))}
    </Box>
);

/** The heading of a chart inside a card, with its legend at the right end. */
export const ChartTitle = ({ children, aside }: { children: ReactNode; aside?: ReactNode }) => (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '2px 12px' }}>
        <Box component="h3" sx={{ m: 0, fontSize: '0.8125rem', fontWeight: 600, lineHeight: 1.5, color: dash.ink }}>
            {children}
        </Box>
        {aside}
    </Box>
);

'use client';

import { useState, type KeyboardEvent } from 'react';
import { Box } from '@mui/material';
import { LegendItem, Swatch } from '../../kit/Card';
import { dash, HOVER, plainButton, stillSx, tint, tnum, type, type Sx } from '../../kit/dash';
import { useDesk } from '../../records/desk';
import type { TeamDay } from './teamFigures';

/** How strong a day is drawn, in percent of the accent: the fewer, the stronger, so that the healthiest days are the palest. */
const TIERS = [
    { from: 5, label: '5+', percent: 7 },
    { from: 3, label: '3–4', percent: 15 },
    { from: 1, label: '1–2', percent: 25 },
] as const;
const EMPTY: Sx = { backgroundColor: dash.soft };
const SILENT: Sx = { backgroundColor: tint(dash.warn, 30) };
const cellSx = (count: number): Sx => {
    const tier = TIERS.find(({ from }) => count >= from);
    return tier ? { backgroundColor: tint(dash.accent, tier.percent) } : EMPTY;
};

const WEEKDAYS = 'SMTWTFS';
const initialOf = (day: string) => WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];

/** The cells of a table's column are `--day` wide (the table sets it), those of a block share its width. */
const gridSx = (days: number, wide: boolean): Sx => ({ display: wide ? 'grid' : 'inline-grid', gridTemplateColumns: `repeat(${days}, ${wide ? 'minmax(0, 1fr)' : 'var(--day)'})`, gap: wide ? '4px' : '3px', verticalAlign: 'middle' });

/** The working days as the heading over their cells, today marked. Each cell says its own day to screen readers. */
export const DayHeads = ({ workdays, today }: { workdays: readonly string[]; today: string }) => (
    <Box component="span" aria-hidden sx={{ ...gridSx(workdays.length, false), lineHeight: 1.15, ...tnum }}>
        {workdays.map((day) => (
            <Box key={day} component="span" sx={{ display: 'grid', justifyItems: 'center', ...(day === today ? { color: dash.accentText, fontWeight: 700 } : {}) }}>
                <span>{initialOf(day)}</span>
                <span>{Number(day.slice(8))}</span>
            </Box>
        ))}
    </Box>
);

export interface DayCellsProps {
    /** Whose days they are. */
    name: string;
    days: readonly TeamDay[];
    /** Over the whole width, each cell with its weekday: where no heading stands above them. */
    wide?: boolean;
}

/**
 * What a person did on each of the last working days, one cell a day. The fewer, the stronger the cell; the empty days that
 * make someone silent are warm with an underlined 0; today isn't over, so it is dashed and never a problem. A press lists the
 * day's activities. One stop for the Tab key; the arrow keys move from day to day.
 */
export function DayCells({ name, days, wide = false }: DayCellsProps) {
    const desk = useDesk();
    /** The cell the Tab key goes to: the one that was last in use, today to begin with. */
    const [stop, setStop] = useState(Infinity);
    const step = (event: KeyboardEvent<HTMLElement>) => {
        const cells = Array.from(event.currentTarget.children) as HTMLElement[];
        const at = cells.findIndex((cell) => cell === document.activeElement);
        const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: cells.length - 1 }[event.key];
        if (at < 0 || to === undefined) return;
        event.preventDefault();
        cells[Math.max(0, Math.min(cells.length - 1, to))].focus();
    };
    return (
        <Box role="group" aria-label={`${name}: activities done on the last working days`} onKeyDown={step} sx={gridSx(days.length, wide)}>
            {days.map(({ day, count, today, silent, tip, say, ask }, i) => (
                <Box
                    key={day}
                    component={count ? 'button' : 'span'}
                    {...(count ? { type: 'button' as const, onClick: () => desk.show(ask) } : { role: 'img' })}
                    tabIndex={i === Math.min(stop, days.length - 1) ? 0 : -1}
                    onFocus={() => setStop(i)}
                    aria-label={say}
                    data-tip={tip}
                    sx={{
                        ...plainButton,
                        boxSizing: 'border-box',
                        height: wide ? 32 : 28,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px',
                        borderRadius: '7px',
                        fontSize: '0.8125rem',
                        fontWeight: 500,
                        ...tnum,
                        color: count || silent ? dash.ink : dash.muted,
                        ...(silent ? SILENT : cellSx(count)),
                        ...(today ? { border: `1px dashed ${tint(dash.muted, 65)}` } : {}),
                        ...(count ? { transition: `box-shadow ${HOVER}`, '&:hover': { boxShadow: `inset 0 0 0 1.5px ${tint(dash.accent, 60)}` } } : { cursor: 'default' }),
                        '@media (pointer: coarse)': { height: wide ? 36 : 32 },
                        ...stillSx,
                    }}
                >
                    {wide && (
                        <Box component="span" aria-hidden sx={{ ...type.small, fontSize: '0.6875rem', ...(today ? { color: dash.accentText, fontWeight: 700 } : {}) }}>
                            {initialOf(day)}
                        </Box>
                    )}
                    <Box component="span" sx={silent ? { textDecoration: 'underline', textUnderlineOffset: '3px', fontWeight: 700 } : {}}>
                        {count}
                    </Box>
                </Box>
            ))}
        </Box>
    );
}

/** What the strength of a day's cell stands for. An empty day says so itself, with its 0. */
export const DayLegend = ({ silent }: { silent: boolean }) => (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '10px', ...type.small, whiteSpace: 'nowrap' }}>
        Done a day
        {TIERS.map(({ from, label }) => (
            <LegendItem key={from} mark={<Swatch sx={{ ...cellSx(from), boxShadow: `inset 0 0 0 1px ${tint(dash.accent, 14)}` }} />}>
                {label}
            </LegendItem>
        ))}
        {silent && <LegendItem mark={<Swatch sx={SILENT} />}>Silent</LegendItem>}
    </Box>
);

'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import type { FigureDto, GoalDto } from '@/types/dashboardScreens.types';
import { dash, ellipsis, focusRing, HOVER, hueMark, pressedSx, stillSx, tint, type, type Hue } from './dash';
import { Delta, type DeltaProps } from './Delta';
import { Figure } from './Figure';
import { exactFigure } from './numbers';
import { Sparkline } from './Sparkline';
import { GoalBar } from './Tiles';

export interface MetricTileProps extends FigureDto {
    label: string;
    money?: boolean;
    hue?: Hue;
    /** Whether more of it is good. */
    more?: DeltaProps['more'];
    /** The days it is compared with, as text. */
    against?: string;
    /** One value per bar of the chart under the strip: the same days. */
    history: readonly (number | null)[];
    /** Its goal, drawn in place of the history. */
    goal?: GoalDto | null;
    /** What it counts, exactly: the tooltip. */
    tip: string;
    selected: boolean;
    onSelect: () => void;
    /** One bar of the chart being looked at: its figure stands in for the total until the pointer leaves. */
    point?: (FigureDto & { label: string }) | null;
}

/** One figure of a `MetricStrip`: a press makes the chart and the breakdowns below show it. */
export function MetricTile({ label, value, previous, money = false, hue = 'accent', more, against, history, goal, tip, selected, onSelect, point }: MetricTileProps) {
    const shown = point ?? { value, previous, label: null };
    return (
        <Box sx={{ minWidth: 0, p: '6px' }}>
            <Box
                component="button"
                type="button"
                aria-pressed={selected}
                aria-label={`${label}: ${exactFigure(value, money)}`}
                data-tip={money || shown.label ? `${exactFigure(shown.value, money)}\n${shown.label ?? tip}` : tip}
                onClick={onSelect}
                sx={{
                    appearance: 'none',
                    border: 0,
                    background: 'none',
                    font: 'inherit',
                    color: 'inherit',
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    width: '100%',
                    height: '100%',
                    minWidth: 0,
                    px: { xs: '10px', lg: '14px' },
                    py: '10px',
                    borderRadius: '12px',
                    transition: `background-color ${HOVER}, box-shadow ${HOVER}`,
                    ...(selected ? pressedSx(hue) : { '&:hover': { backgroundColor: tint(dash.accent, 4) } }),
                    ...focusRing,
                    ...stillSx,
                }}
            >
                <Box component="span" sx={{ ...type.label, ...ellipsis, maxWidth: '100%', fontWeight: selected ? 600 : 500, color: selected ? dash.ink : dash.ink2 }}>
                    {label}
                    {shown.label && (
                        <Box component="span" sx={{ fontWeight: 500, color: dash.muted }}>
                            {' · '}
                            {shown.label}
                        </Box>
                    )}
                </Box>
                <Box component="span" sx={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', columnGap: '8px' }}>
                    <Figure value={shown.value} money={money} sx={{ ...type.value, color: selected ? dash.ink : dash.ink2 }} />
                    <Delta value={shown.value} previous={shown.previous} money={money} more={more} against={shown.label ? undefined : against} brief />
                </Box>
                <Box component="span" sx={{ display: 'block', mt: 'auto', pt: '8px' }}>
                    {goal ? <GoalBar goal={goal} money={money} hue={hue} height={22} /> : <Sparkline values={history} color={selected ? hueMark(hue) : dash.prev} height={30} />}
                </Box>
            </Box>
        </Box>
    );
}

/**
 * The headline figures of a screen in one card, with hairlines between them. `columns` is how many stand side by side from
 * `md` up; on phones they go two by two, and the first takes the whole row when their number is odd.
 */
export function MetricStrip({ label, columns, children }: { label: string; columns: number; children: ReactNode }) {
    return (
        <Box
            role="group"
            aria-label={label}
            sx={{
                display: 'grid',
                gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: Array.from({ length: columns }, (_, i) => `minmax(0, ${i === 0 && columns > 3 ? 1.35 : 1}fr)`).join(' ') },
                // Hairlines between the cells, not around them.
                '& > *': { boxShadow: `-1px 0 0 0 ${dash.line}, 0 -1px 0 0 ${dash.line}` },
                overflow: 'hidden',
                ...(columns % 2 ? { '& > :first-of-type': { gridColumn: { xs: '1 / -1', md: 'auto' } } } : {}),
            }}
        >
            {children}
        </Box>
    );
}

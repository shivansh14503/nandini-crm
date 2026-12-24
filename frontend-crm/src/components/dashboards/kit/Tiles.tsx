'use client';

import type { ReactNode } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import { Box } from '@mui/material';
import type { GoalDto } from '@/types/dashboardScreens.types';
import { dash, ellipsis, focusRing, HOVER, hueText, pressedSx, srOnly, stillSx, surface, tint, type, wash, type Hue, type Sx } from './dash';
import { Figure, type FigureProps } from './Figure';
import { exactFigure, shareText } from './numbers';
import { TickBar } from './TickBar';

/** How far under an even pace is a problem, as a part of the goal: the server's rule (screen.goals.ts). */
const BEHIND_BY = 0.1;
export const isBehind = ({ target, actual, expected }: Pick<GoalDto, 'target' | 'actual' | 'expected'>) => actual < target && expected - actual > target * BEHIND_BY;

/** Under this width of a tile its icon would take the room of its name. */
const TINY = '@container (max-width: 123px)';

/** A tile's icon: grey while all is well, in the colour of the problem when there is one. */
export function TileIcon({ Icon, tone }: { Icon: SvgIconComponent; tone?: 'bad' | 'warn' }) {
    const color = tone ? hueText(tone) : dash.muted;
    return (
        <Box component="span" aria-hidden sx={{ width: 28, height: 28, borderRadius: '9px', display: 'grid', placeItems: 'center', flexShrink: 0, color, backgroundColor: tone ? tint(dash[tone], 13) : dash.soft, [TINY]: { display: 'none' } }}>
            <Icon sx={{ fontSize: 16 }} />
        </Box>
    );
}

/** The figure of a tile: short for the eye, all of it for a screen reader. */
export const TileFigure = ({ value, money = false, sx }: Pick<FigureProps, 'value' | 'money' | 'sx'>) =>
    money ? (
        <>
            <Box component="span" aria-hidden sx={{ display: 'inline-flex' }}>
                <Figure value={value} money sx={sx} />
            </Box>
            <Box component="span" sx={srOnly}>
                {exactFigure(value, true)}
            </Box>
        </>
    ) : (
        <Figure value={value} sx={sx} />
    );

/** Under this width of a tile its long name doesn't fit beside the icon. */
const NARROW = '@container (max-width: 189px)';

export interface StatTileProps {
    label: string;
    /** The label where the tile is too narrow for it. */
    short?: string;
    Icon: SvgIconComponent;
    /** The figure. A string is written as it is (`3h 20m`, `—`). */
    value: number | string;
    money?: boolean;
    /** Something is wrong (`bad`) or about to be (`warn`): the figure and the icon take its colour. */
    tone?: 'bad' | 'warn';
    /** Under the figure: a change, a count, two words. Never a sentence. */
    note?: ReactNode;
    /** What it counts, exactly: the tooltip. */
    tip: string;
    /** It filters the list beside it, or opens the records it counts. */
    onPress?: () => void;
    /** It is the filter in force; leave out for a tile that only opens something. */
    pressed?: boolean;
    children?: ReactNode;
}

/** A headline figure of a screen that watches something: a card of its own, which filters or opens what it counts. What it says is also its name for screen readers. */
export function StatTile({ label, short, Icon, value, money = false, tone, note, tip, onPress, pressed, children }: StatTileProps) {
    const said = typeof value === 'number' ? exactFigure(value, money) : value;
    return (
        <Box
            component={onPress ? 'button' : 'div'}
            {...(onPress ? { type: 'button' as const, onClick: onPress, 'aria-pressed': pressed } : {})}
            data-tip={typeof value === 'number' && money ? `${said}\n${tip}` : tip}
            sx={{
                ...surface,
                position: 'relative',
                containerType: 'inline-size',
                appearance: 'none',
                font: 'inherit',
                textAlign: 'left',
                color: 'inherit',
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
                p: { xs: '12px 14px', md: '14px 16px' },
                transition: `border-color ${HOVER}, background-color ${HOVER}, box-shadow ${HOVER}`,
                ...(onPress ? { cursor: 'pointer', '&:hover': { borderColor: tint(dash[pressed ? (tone ?? 'accent') : 'accent'], 45) } } : {}),
                ...(pressed ? { ...pressedSx(tone ?? 'accent'), backgroundColor: wash(dash[tone ?? 'accent'], 6), borderColor: tint(dash[tone ?? 'accent'], 45) } : {}),
                ...focusRing,
                ...stillSx,
            }}
        >
            <Box component="span" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, minHeight: 28 }}>
                <Box component="span" sx={{ ...type.label, fontWeight: pressed ? 600 : 500, ...ellipsis }}>
                    {short ? (
                        <>
                            <Box component="span" sx={{ [NARROW]: { display: 'none' } }}>
                                {label}
                            </Box>
                            <Box component="span" sx={{ display: 'none', [NARROW]: { display: 'inline' } }}>
                                {short}
                            </Box>
                        </>
                    ) : (
                        label
                    )}
                </Box>
                <TileIcon Icon={Icon} tone={tone} />
            </Box>
            <Box component="span" sx={{ ...type.value, whiteSpace: 'nowrap', ...(tone ? { color: hueText(tone) } : {}) }}>
                {typeof value === 'number' ? <TileFigure value={value} money={money} /> : value}
            </Box>
            {note !== undefined && (
                <Box component="span" sx={{ ...type.small, minHeight: 17, display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                    {note}
                </Box>
            )}
            {children}
        </Box>
    );
}

export interface GoalBarProps {
    goal: GoalDto;
    money?: boolean;
    hue?: Hue;
    /** Of the ticks. */
    height?: number;
    sx?: Sx;
}

/** A goal's tick bar with what is left on the left and the share reached on the right. Warm once it is behind pace, or was missed by as much when its time is over. */
export function GoalBar({ goal, money = false, hue = 'accent', height, sx }: GoalBarProps) {
    const behind = isBehind(goal);
    const left = goal.target - goal.actual;
    const tone: Hue = behind ? 'warn' : hue;
    return (
        <Box
            data-tip={[
                `${exactFigure(goal.actual, money)} of ${exactFigure(goal.target, money)}`,
                goal.over ? '' : `Even pace by today: ${exactFigure(Math.round(goal.expected), money)}`,
                goal.people > 1 ? `${goal.people} people with a goal` : '',
            ]
                .filter(Boolean)
                .join('\n')}
            sx={{ display: 'grid', gap: '3px', containerType: 'inline-size', ...sx }}
        >
            <TickBar share={goal.actual / goal.target} pace={goal.expected / goal.target} hue={tone} height={height} />
            <Box component="span" sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, whiteSpace: 'nowrap', ...type.small }}>
                <span>
                    {left > 0 ? (
                        <>
                            <Figure value={left} money={money} /> {goal.over ? 'short' : 'to go'}
                        </>
                    ) : (
                        'Reached'
                    )}
                </span>
                <Box component="span" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: behind ? dash.warnText : dash.ink2 }}>
                    {behind && (
                        <Box component="span" sx={{ [NARROW]: srOnly }}>
                            {goal.over ? 'Missed' : 'Behind'} ·{' '}
                        </Box>
                    )}
                    {shareText(goal.actual, goal.target)}
                </Box>
            </Box>
        </Box>
    );
}

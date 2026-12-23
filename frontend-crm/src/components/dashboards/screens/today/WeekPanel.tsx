'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Box } from '@mui/material';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import type { TodayScreenDto } from '@/types/dashboardScreens.types';
import { fmtShortDay } from '@/utils/formats';
import { Card } from '../../kit/Card';
import { dash, focusRing, HOVER, MORPH, stillSx, tint, tnum, type, type Sx } from '../../kit/dash';
import { plural } from '../../kit/numbers';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const PLOT = 64;
/** Days that stand side by side as bars; more of them are weeks, one under the other. */
const A_WEEK = 7;

type Day = TodayScreenDto['week'][number];

export interface WeekPanelProps {
    data: Pick<TodayScreenDto, 'week' | 'day'>;
    stale: boolean;
    title: string;
}

/** How much is planned on each of the days ahead: the next seven, unless somebody asked for others. A day opens in the calendar. */
export function WeekPanel({ data: { week, day: today }, stale, title }: WeekPanelProps) {
    const total = week.reduce((sum, { count }) => sum + count, 0);
    return (
        <Card title={title} figure={total > 0 && `${total} planned`} stale={stale}>
            {week.length > A_WEEK ? <Weeks days={week} today={today} /> : <Bars days={week} />}
        </Card>
    );
}

/** A day, with everything drawn of it: it opens in the calendar. */
function DayLink({ day: { day, count }, children, sx }: { day: Day; children: ReactNode; sx: Sx }) {
    const { user } = useAuth();
    const name = fmtShortDay(day, { weekday: true });
    return (
        <Box
            component={Link}
            href={`${ROUTES.CALENDAR}?view=day&date=${day}${user ? `&users=${encodeURIComponent(user.username)}` : ''}`}
            aria-label={`${name}: ${count ? plural(count, 'item') : 'nothing'} planned`}
            data-tip={`${count ? `${count} planned` : 'Nothing planned'}\n${name}`}
            sx={{ borderRadius: '10px', color: 'inherit', textDecoration: 'none', transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 6) }, ...focusRing, ...sx }}
        >
            {children}
        </Box>
    );
}

function Bars({ days }: { days: readonly Day[] }) {
    const max = Math.max(...days.map(({ count }) => count), 1);
    return (
        <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`, mx: '-6px' }}>
            {days.map((one) => {
                const { day, count } = one;
                return (
                    <DayLink key={day} day={one} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', py: '6px' }}>
                        <Box component="span" sx={{ height: PLOT, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: '3px' }}>
                            <Box component="span" sx={{ ...type.label, fontWeight: 600, color: count ? dash.ink : dash.muted, ...tnum }}>
                                {count || '–'}
                            </Box>
                            <Box component="span" aria-hidden data-ink data-tip-at sx={{ width: 22, borderRadius: '4px 4px 2px 2px', backgroundColor: count ? tint(dash.accent, 28) : dash.track, borderTop: count ? `3px solid ${dash.accent}` : 0, transition: `height ${MORPH}`, ...stillSx }} style={{ height: count ? Math.max(6, Math.round(((PLOT - 22) * count) / max)) : 3 }} />
                        </Box>
                        <Box component="span" sx={{ ...type.small, textAlign: 'center' }}>
                            {WEEKDAYS[weekdayOf(day)]}
                            <Box component="span" sx={{ display: 'block', ...tnum }}>
                                {Number(day.slice(8))}
                            </Box>
                        </Box>
                    </DayLink>
                );
            })}
        </Box>
    );
}

/** The date under which a day stands in the weeks: with its month where one begins. */
const dateOf = (day: string, first: boolean) => (first || day.endsWith('-01') ? fmtShortDay(day) : String(Number(day.slice(8))));

/** The days as weeks, Monday first: a day with something planned is tinted, and says how much. */
function Weeks({ days, today }: { days: readonly Day[]; today: string }) {
    const blanks = (weekdayOf(days[0].day) + 6) % 7;
    return (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '4px', mx: '-4px' }}>
            {Array.from({ length: 7 }, (_, i) => (
                <Box key={i} aria-hidden sx={{ ...type.small, textAlign: 'center' }}>
                    {WEEKDAYS[(i + 1) % 7].slice(0, 1)}
                </Box>
            ))}
            {days.map((one, i) => {
                const { day, count } = one;
                return (
                    <DayLink
                        key={day}
                        day={one}
                        sx={{
                            ...(i === 0 ? { gridColumnStart: blanks + 1 } : {}),
                            minWidth: 0,
                            height: 38,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: '8px',
                            ...tnum,
                            backgroundColor: count ? tint(dash.accent, 14) : dash.soft,
                            ...(day === today ? { boxShadow: `inset 0 0 0 1.5px ${tint(dash.accent, 60)}` } : {}),
                            '&:hover': { backgroundColor: tint(dash.accent, 24) },
                        }}
                    >
                        <Box component="span" sx={{ ...type.small, fontSize: '0.6875rem', lineHeight: 1.2, whiteSpace: 'nowrap' }}>
                            {dateOf(day, i === 0)}
                        </Box>
                        {count > 0 && (
                            <Box component="span" sx={{ fontSize: '0.8125rem', fontWeight: 600, lineHeight: 1.25, color: dash.ink }}>
                                {count}
                            </Box>
                        )}
                    </DayLink>
                );
            })}
        </Box>
    );
}

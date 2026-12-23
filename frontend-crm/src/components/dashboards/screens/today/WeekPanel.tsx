'use client';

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
const weekdayOf = (day: string) => WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];
const PLOT = 64;

/** What is planned on each of the seven days after today. A day opens in the calendar. */
export function WeekPanel({ data: { week }, stale, sx }: { data: Pick<TodayScreenDto, 'week'>; stale: boolean; sx?: Sx }) {
    const { user } = useAuth();
    const max = Math.max(...week.map(({ count }) => count), 1);
    const total = week.reduce((sum, { count }) => sum + count, 0);
    return (
        <Card title="Next 7 days" figure={total > 0 && `${total} planned`} stale={stale} sx={sx}>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', mx: '-6px' }}>
                {week.map(({ day, count }) => (
                    <Box
                        key={day}
                        component={Link}
                        href={`${ROUTES.CALENDAR}?view=day&date=${day}${user ? `&users=${encodeURIComponent(user.username)}` : ''}`}
                        aria-label={`${fmtShortDay(day, { weekday: true })}: ${count ? plural(count, 'item') : 'nothing'} planned`}
                        data-tip={`${count ? `${count} planned` : 'Nothing planned'}\n${fmtShortDay(day, { weekday: true })}`}
                        sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', py: '6px', borderRadius: '10px', color: 'inherit', textDecoration: 'none', transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 6) }, ...focusRing }}
                    >
                        <Box component="span" sx={{ height: PLOT, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: '3px' }}>
                            <Box component="span" sx={{ ...type.label, fontWeight: 600, color: count ? dash.ink : dash.muted, ...tnum }}>
                                {count || '–'}
                            </Box>
                            <Box component="span" aria-hidden data-tip-at sx={{ width: 22, borderRadius: '4px 4px 2px 2px', backgroundColor: count ? tint(dash.accent, 28) : dash.track, borderTop: count ? `3px solid ${dash.accent}` : 0, transition: `height ${MORPH}`, ...stillSx }} style={{ height: count ? Math.max(6, Math.round(((PLOT - 22) * count) / max)) : 3 }} />
                        </Box>
                        <Box component="span" sx={{ ...type.small, textAlign: 'center' }}>
                            {weekdayOf(day)}
                            <Box component="span" sx={{ display: 'block', ...tnum }}>
                                {Number(day.slice(8))}
                            </Box>
                        </Box>
                    </Box>
                ))}
            </Box>
        </Card>
    );
}

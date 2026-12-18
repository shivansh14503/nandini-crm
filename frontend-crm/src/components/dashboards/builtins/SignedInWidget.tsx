'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { Alert, Box, Typography } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { hintSx } from '@/components/reports/reportUi';
import { relativeTime } from '@/components/settings/audit-log/auditLogUi';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { groupByPerson } from '@/components/settings/sessions/sessionPeople';
import { ROUTES } from '@/config/constants';
import { DASHBOARD_REFRESH_MS } from '@/hooks/queries/useDashboards';
import { useAdminSessions } from '@/hooks/queries/useSessionsAdmin';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { CountUp } from '@/components/common/motion/CountUp';
import { beatSx, useMotion } from '@/components/common/motion/motion';
import { oneLineSx, WidgetLoading, widgetMoreLinkSx, WidgetOpenLink } from '../WidgetCard';

/**
 * "Signed in now" (CRM-598), for admins of the Users & roles area: how many people have a live session and who was
 * active last. It reads what Admin › Sessions lists, at the dashboard's own pace; signing someone out stays on that
 * page.
 */

/** People the widget lists before "and N more". */
const WIDGET_PEOPLE = 6;

export function SignedInBody() {
    useDisplayFormats();
    const motion = useMotion();
    const query = useAdminSessions(DASHBOARD_REFRESH_MS);
    const people = useMemo(() => groupByPerson(query.data?.sessions ?? []), [query.data]);
    if (query.isLoading) return <WidgetLoading />;
    if (!query.data) return <Alert severity="error">{errorMessage(query.error, 'Could not load who’s signed in.')}</Alert>;
    if (!query.data.available) return <Typography sx={hintSx}>Sessions can&apos;t be read right now.</Typography>;
    const sessions = query.data.sessions.length;
    const more = people.length - WIDGET_PEOPLE;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, flex: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, minWidth: 0 }}>
                <Box aria-hidden sx={{ width: 9, height: 9, borderRadius: '50%', alignSelf: 'center', flexShrink: 0, backgroundColor: 'var(--mui-palette-success-main)', ...beatSx(motion) }} />
                <Typography component="span" sx={{ fontSize: '1.7rem', fontWeight: 800, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums', color: 'var(--crm-slate-900)' }}>
                    <CountUp value={people.length} format={fmtCount} />
                    {query.data.more && '+'}
                </Typography>
                <Typography sx={{ ...hintSx, minWidth: 0, overflowWrap: 'anywhere' }}>
                    {people.length === 1 ? 'person' : 'people'} signed in, {fmtCount(sessions)}
                    {query.data.more && '+'} {sessions === 1 ? 'session' : 'sessions'}
                </Typography>
            </Box>
            <Box component="ul" aria-label="Signed in now" sx={{ m: 0, p: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
                {people.slice(0, WIDGET_PEOPLE).map((person) => (
                    <Box component="li" key={person.userId} sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
                        <UserAvatar name={person.name} photoUrl={person.photoUrl} size={28} />
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', ...oneLineSx }}>{person.name}</Typography>
                            {person.role && <Typography sx={{ ...hintSx, fontSize: '0.74rem', ...oneLineSx }}>{person.role}</Typography>}
                        </Box>
                        {person.lastActive && (
                            <Typography sx={{ flexShrink: 0, fontSize: '0.74rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)', whiteSpace: 'nowrap' }}>{relativeTime(person.lastActive)}</Typography>
                        )}
                    </Box>
                ))}
            </Box>
            {more > 0 && (
                <Box component={Link} href={ROUTES.ADMIN_SESSIONS} sx={{ ...widgetMoreLinkSx, px: 0 }}>
                    and {fmtCount(more)} more
                </Box>
            )}
        </Box>
    );
}

export function SignedInAction() {
    return <WidgetOpenLink href={ROUTES.ADMIN_SESSIONS} label="Open Sessions" />;
}

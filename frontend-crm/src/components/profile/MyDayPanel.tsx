'use client';

import { useState } from 'react';
import { Box } from '@mui/material';
import { surface } from '@/components/dashboards/kit/dash';
import { FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { TipLayer } from '@/components/dashboards/kit/TipLayer';
import { DatePill } from '@/components/pulse/kit/DatePill';
import { PersonDay } from '@/components/pulse/person/PersonDay';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { usePulseDay, usePulseMe } from '@/hooks/queries/usePulse';
import type { PulseDays } from '@/types/pulseScreens.types';

/**
 * My Profile › My day (CRM-691): what Pulse holds about the signed-in user, when the settings show everybody their own
 * day. Recording is silently on while Pulse is enabled (CRM-721): there is no notice and nothing to accept here.
 */
export function MyDayPanel({ username }: { username: string }) {
    /** null = today. */
    const [days, setDays] = useState<PulseDays | null>(null);
    const { data: me } = usePulseMe();
    const { data, isError, error, isPlaceholderData, refetch } = usePulseDay(username, days, Boolean(me?.ownDay));
    return (
        <TipLayer>
            <Box role="tabpanel" aria-label="My day" sx={{ display: 'flex', flexDirection: 'column', gap: { xs: '12px', md: '14px' }, minWidth: 0 }}>
                {data && (
                    <Box sx={{ ...surface, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: '12px 20px', p: '13px 16px' }}>
                        <DatePill days={days ?? { from: data.today, to: data.today }} today={data.today} min={data.firstDay} onChange={(next) => setDays(next.from === data.today ? null : next)} />
                    </Box>
                )}
                {isError && <FailNote onRetry={() => void refetch()}>{errorMessage(error, 'Couldn’t read these days.')}</FailNote>}
                {data ? (
                    <PersonDay own data={data} stale={isPlaceholderData} openDay={{ onOpen: (day) => setDays(day === data.today ? null : { from: day, to: day }) }} />
                ) : (
                    me?.ownDay !== false &&
                    !isError && (
                        <>
                            <GhostCard height={92} />
                            <GhostCard height={220} />
                            <GhostCard rows={6} />
                        </>
                    )
                )}
            </Box>
        </TipLayer>
    );
}

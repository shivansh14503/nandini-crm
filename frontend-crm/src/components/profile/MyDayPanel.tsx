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

/**
 * My Profile › My day (CRM-691): what Pulse holds about the signed-in user, when the settings show everybody their own
 * day. Recording is silently on while Pulse is enabled (CRM-721): there is no notice and nothing to accept here.
 */
export function MyDayPanel({ username }: { username: string }) {
    const [date, setDate] = useState<string | null>(null);
    const { data: me } = usePulseMe();
    const { data, isError, error, isPlaceholderData, refetch } = usePulseDay(username, date, Boolean(me?.ownDay));
    return (
        <TipLayer>
            <Box role="tabpanel" aria-label="My day" sx={{ display: 'flex', flexDirection: 'column', gap: { xs: '12px', md: '14px' }, minWidth: 0 }}>
                {data && (
                    <Box sx={{ ...surface, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: '12px 20px', p: '13px 16px' }}>
                        <DatePill day={date ?? data.today} today={data.today} min={data.firstDay} onChange={(day) => setDate(day === data.today ? null : day)} />
                    </Box>
                )}
                {isError && <FailNote onRetry={() => void refetch()}>{errorMessage(error, 'Couldn’t read this day.')}</FailNote>}
                {data ? (
                    <PersonDay own data={data} stale={isPlaceholderData} />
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

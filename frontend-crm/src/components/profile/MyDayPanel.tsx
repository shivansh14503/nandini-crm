'use client';

import { useState } from 'react';
import { Box, Button } from '@mui/material';
import { ClampedText } from '@/components/common/ClampedText';
import { dash, surface, type } from '@/components/dashboards/kit/dash';
import { FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { TipLayer } from '@/components/dashboards/kit/TipLayer';
import { DatePill } from '@/components/pulse/kit/DatePill';
import { PersonDay } from '@/components/pulse/person/PersonDay';
import { errorMessage, primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useAcceptPulseNotice, usePulseDay, usePulseMe } from '@/hooks/queries/usePulse';

/** My Profile › My day (CRM-691): what Pulse holds about the signed-in user, and the notice that says so. */
export function MyDayPanel({ username, readOnly }: { username: string; readOnly: boolean }) {
    const [date, setDate] = useState<string | null>(null);
    const { data: me } = usePulseMe();
    const { data, isError, error, isPlaceholderData, refetch } = usePulseDay(username, date, Boolean(me?.ownDay));
    const accept = useAcceptPulseNotice();
    return (
        <TipLayer>
            <Box role="tabpanel" aria-label="My day" sx={{ display: 'flex', flexDirection: 'column', gap: { xs: '12px', md: '14px' }, minWidth: 0 }}>
                <Box sx={{ ...surface, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px 20px', p: '13px 16px' }}>
                    <Box sx={{ flex: '1 1 320px', minWidth: 0 }}>
                        {me?.notice && <ClampedText sx={{ ...type.label, color: dash.ink2, overflowWrap: 'anywhere' }}>{me.notice.text}</ClampedText>}
                        {me?.notice?.toAccept && (
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', mt: '10px' }}>
                                <Button variant="contained" onClick={() => accept.mutate()} disabled={accept.isPending || readOnly} sx={{ ...primaryButtonSx, minHeight: 36 }}>
                                    I accept
                                </Button>
                                <Box role="status" sx={type.label}>
                                    {accept.isError ? errorMessage(accept.error) : 'Nothing is recorded before you accept.'}
                                </Box>
                            </Box>
                        )}
                    </Box>
                    {data && <DatePill day={date ?? data.today} today={data.today} min={data.firstDay} onChange={(day) => setDate(day === data.today ? null : day)} />}
                </Box>
                {isError && <FailNote onRetry={() => void refetch()}>{errorMessage(error, 'Couldn’t read this day.')}</FailNote>}
                {data ? (
                    <PersonDay own data={data} stale={isPlaceholderData} />
                ) : (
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

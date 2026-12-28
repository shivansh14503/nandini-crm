'use client';

import { Fragment, useState } from 'react';
import { Box } from '@mui/material';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, type } from '@/components/dashboards/kit/dash';
import type { PulseMoment, PulsePersonDay } from '@/types/pulseScreens.types';
import { fmtCount, fmtShortDay } from '@/utils/formats';
import { ChoicePills } from '../kit/ChoicePills';
import { PulseCard } from '../kit/PulseCard';
import { dayOf } from '../kit/time';
import { MomentRow } from './MomentRow';

const FIRST = 14;

type Group = 'all' | 'changes' | 'opened' | 'contact' | 'taken';
const GROUPS: readonly { key: Group; label: string; kinds: readonly PulseMoment['kind'][] | null }[] = [
    { key: 'all', label: 'Everything', kinds: null },
    { key: 'changes', label: 'Changes', kinds: ['change'] },
    { key: 'opened', label: 'Opened', kinds: ['open'] },
    { key: 'contact', label: 'Calls, meetings, emails', kinds: ['call', 'meeting', 'visit', 'email'] },
    { key: 'taken', label: 'Exports and prints', kinds: ['export', 'pdf', 'print'] },
];

/** Everything a person did, the newest first, under a heading a day when there are several. */
export function DayFeed({ data: { moments, momentsTotal, period, today }, own, stale }: { data: Pick<PulsePersonDay, 'moments' | 'momentsTotal' | 'period' | 'today'>; own: boolean; stale: boolean }) {
    const single = period.from === period.to;
    const [group, setGroup] = useState<Group>('all');
    const [all, setAll] = useState(false);
    const kinds = GROUPS.find((one) => one.key === group)!.kinds;
    const rows = kinds ? moments.filter((one) => kinds.includes(one.kind)) : moments;
    const shown = all || rows.length <= FIRST + 1 ? rows : rows.slice(0, FIRST);
    return (
        <PulseCard
            title={own ? 'What you did' : 'What they did'}
            hint={moments.length < momentsTotal ? `The newest ${fmtCount(moments.length)} of ${fmtCount(momentsTotal)}. Pick fewer days to see the others.` : 'Everything done in the CRM, the newest first.'}
            stale={stale}
            aside={<ChoicePills label="Show" choices={GROUPS} value={group} onChange={setGroup} />}
        >
            {rows.length === 0 ? (
                <Box sx={{ ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>{single ? 'Nothing on this day.' : 'Nothing on these days.'}</Box>
            ) : (
                <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, mt: '-1px' }}>
                    {shown.map((moment, i) => {
                        const day = single ? null : dayOf(moment.at);
                        return (
                            <Fragment key={moment.id}>
                                {day && (i === 0 || dayOf(shown[i - 1].at) !== day) && (
                                    <Box component="li" sx={{ px: '16px', py: '6px', borderTop: `1px solid ${dash.line}`, backgroundColor: dash.soft, fontSize: '0.75rem', fontWeight: 600, color: dash.ink2 }}>
                                        {day === today ? 'Today' : fmtShortDay(day, { weekday: true })}
                                    </Box>
                                )}
                                <MomentRow moment={moment} />
                            </Fragment>
                        );
                    })}
                </Box>
            )}
            {rows.length > shown.length && (
                <Box sx={{ display: 'flex', justifyContent: 'center', borderTop: `1px solid ${dash.line}`, pb: '4px' }}>
                    <MoreButton onClick={() => setAll(true)}>Show all {rows.length}</MoreButton>
                </Box>
            )}
        </PulseCard>
    );
}

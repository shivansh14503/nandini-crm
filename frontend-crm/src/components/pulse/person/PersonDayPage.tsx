'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import HistoryIcon from '@mui/icons-material/History';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { PILL_HEIGHT, pillSx } from '@/components/dashboards/filters/pill';
import { dash, ellipsis, focusRing, surface, type, type Sx } from '@/components/dashboards/kit/dash';
import { FailNote, Ghost, GhostCard } from '@/components/dashboards/kit/States';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { usePulseDay } from '@/hooks/queries/usePulse';
import type { PulseDays, PulsePersonDay } from '@/types/pulseScreens.types';
import { hasAdminArea } from '@/utils/adminRoles';
import { DatePill } from '../kit/DatePill';
import { StateMark } from '../kit/marks';
import { RecordName } from '../kit/RecordName';
import { nowWords } from '../now/nowText';
import { PulseShell } from '../PulseShell';
import { personHref, PULSE_TABS, pulseHref, TAB_LABELS } from '../tabs';
import { PersonDay } from './PersonDay';

export interface PersonDayPageProps {
    username: string;
    /** null = today. */
    days: PulseDays | null;
    /** The query of the Pulse screen it was opened from. */
    back: string | null;
}

/** /pulse?person=<username>: what one person did on a day or several, for who sees their activity. */
export function PersonDayPage({ username, days, back }: PersonDayPageProps) {
    const router = useRouter();
    const { user } = useAuth();
    const { data, isError, error, isPlaceholderData, refetch } = usePulseDay(username, days);
    const from = PULSE_TABS.find((tab) => tab === new URLSearchParams(back ?? '').get('tab')) ?? 'now';
    const backText = `Back to ${TAB_LABELS[from]}`;
    return (
        <PulseShell>
            <Box component="header" sx={{ ...surface, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 12px', p: '11px 14px' }}>
                <Box component={Link} href={back ? `${ROUTES.PULSE}?${back}` : pulseHref(from)} aria-label={backText} data-tip={backText} sx={{ ...linkPill, width: PILL_HEIGHT, justifyContent: 'center' }}>
                    <ArrowBackIcon sx={{ fontSize: 19 }} />
                </Box>
                {data ? <UserAvatar name={data.person.name} photoUrl={data.person.photoUrl} size={40} /> : <Ghost sx={{ width: 40, height: 40, borderRadius: '50%' }} />}
                <Box sx={{ flex: '1 1 200px', minWidth: 0 }}>
                    <Box component="h1" sx={{ m: 0, ...type.title, fontSize: '1.0625rem', fontWeight: 700, minHeight: 23, ...ellipsis }}>
                        {data?.person.name}
                    </Box>
                    <Box sx={{ minHeight: 19 }}>{data && <NowLine data={data} />}</Box>
                </Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {data && <DatePill days={days ?? { from: data.today, to: data.today }} today={data.today} min={data.firstDay} onChange={(next) => router.replace(personHref(username, { days: next.from === data.today ? null : next, back }), { scroll: false })} />}
                    {hasAdminArea(user, 'monitoring') && (
                        <Box component={Link} href={`${ROUTES.AUDIT_LOG}?user=${encodeURIComponent(username)}`} sx={{ ...linkPill, gap: '7px', px: '12px' }}>
                            <HistoryIcon aria-hidden sx={{ fontSize: 18, color: dash.muted }} />
                            Audit log
                        </Box>
                    )}
                </Box>
            </Box>
            {isError && <FailNote onRetry={() => void refetch()}>{errorMessage(error, 'Couldn’t read these days.')}</FailNote>}
            {data ? (
                <PersonDay data={data} back={back} stale={isPlaceholderData} openDay={{ href: (day) => personHref(username, { days: day === data.today ? null : { from: day, to: day }, back }) }} />
            ) : (
                !isError && (
                    <>
                        <GhostCard height={92} />
                        <GhostCard height={220} />
                        <GhostCard rows={6} />
                    </>
                )
            )}
        </PulseShell>
    );
}

/** What they are doing now; without today among the days only who they are. */
function NowLine({ data: { now, asOf, today, person } }: { data: PulsePersonDay }) {
    if (!now) return <Box sx={{ ...type.label, ...ellipsis }}>{person.role}</Box>;
    const { main, record, sub, time, tip } = nowWords(now, { asOf, day: today });
    return (
        <Box data-tip={tip || undefined} sx={{ display: 'flex', alignItems: 'center', gap: '7px', ...type.label, minWidth: 0 }}>
            <StateMark mark={now.state} />
            {record ? <RecordName record={record} /> : <span>{main}</span>}
            <Box component="span" sx={ellipsis}>
                {[sub, time].filter(Boolean).join(', ')}
            </Box>
        </Box>
    );
}

const linkPill: Sx = { ...pillSx, boxSizing: 'border-box', display: 'inline-flex', alignItems: 'center', flexShrink: 0, textDecoration: 'none', whiteSpace: 'nowrap', ...focusRing };

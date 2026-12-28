'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import SwitchAccountOutlinedIcon from '@mui/icons-material/SwitchAccountOutlined';
import { Box, Button } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { dash, tnum, type } from '@/components/dashboards/kit/dash';
import { FilterChip } from '@/components/dashboards/kit/FilterChip';
import { plural } from '@/components/dashboards/kit/numbers';
import { EmptyNote, FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { usePulseSignedInAs } from '@/hooks/queries/usePulse';
import type { PulseMe } from '@/types/pulse.types';
import type { PulseSignedInAsList } from '@/types/pulseScreens.types';
import { fmtCount } from '@/utils/formats';
import { PickBars } from '../kit/PickBars';
import { TeamPill, type PersonChoice } from '../kit/pills';
import { PulseCard } from '../kit/PulseCard';
import { useBackInView } from '../kit/useBackInView';
import { PulseFrame } from '../PulseFrame';
import { PulseOff } from '../PulseOff';
import { pulseHref, pulseQuery, type PulseTab, type TeamPeriodPick } from '../tabs';
import { PeriodPill } from '../team/PeriodPill';
import { TimesList } from './TimesList';

export interface SignedInAsTabProps {
    tabs: readonly PulseTab[];
    me: PulseMe;
    team: string | null;
    period: TeamPeriodPick;
}

/** Pulse › Signed in as (CRM-742): who used "Sign in as" to be in somebody else's account, and what they changed there. */
export function SignedInAsTab({ tabs, me, team, period }: SignedInAsTabProps) {
    const router = useRouter();
    const [by, setBy] = useState<PersonChoice | null>(null);
    const [as, setAs] = useState<PersonChoice | null>(null);
    const { data, isError, error, isPlaceholderData: stale, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = usePulseSignedInAs({ team, ...period, by: by?.username ?? null, as: as?.username ?? null }, me.enabled);
    const { list, bringBack } = useBackInView<HTMLDivElement>();

    if (!me.enabled) {
        return (
            <PulseFrame tabs={tabs} open="signed-in-as">
                <PulseOff me={me} />
            </PulseFrame>
        );
    }
    const first = data?.pages[0];
    const times = data?.pages.flatMap((page) => page.times) ?? [];
    const pick = (set: (person: PersonChoice | null) => void) => (next: PersonChoice | null) => {
        set(next);
        if (next) bringBack();
    };
    return (
        <PulseFrame
            tabs={tabs}
            open="signed-in-as"
            team={team}
            actions={
                first && (
                    <>
                        <TeamPill
                            teams={first.teams}
                            value={team}
                            onChange={(next) => {
                                setBy(null);
                                setAs(null);
                                router.replace(pulseHref('signed-in-as', next, period), { scroll: false });
                            }}
                        />
                        <PeriodPill value={period} today={first.today} onChange={(next) => router.replace(pulseHref('signed-in-as', team, next), { scroll: false })} />
                    </>
                )
            }
        >
            {isError && <FailNote onRetry={() => void refetch()}>{errorMessage(error, 'Couldn’t read who signed in as whom.')}</FailNote>}
            {first && !isError && (
                <Box ref={list} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: { xs: '12px', md: '14px' }, scrollMarginTop: '90px' }}>
                    <PulseCard
                        title="Who signed in as whom"
                        hint="The newest first, with what they changed in the other person’s name. It doesn’t count in the numbers of either of them."
                        stale={stale}
                        aside={
                            <>
                                {by && <FilterChip label={by.name} onClear={() => setBy(null)} />}
                                {as && <FilterChip label={`As ${as.name}`} onClear={() => setAs(null)} />}
                                {first.total > 0 && <Box sx={{ ...type.small, color: dash.ink2, ...tnum }}>{plural(first.total, 'time')}</Box>}
                            </>
                        }
                        sx={{ flex: '999 1 720px', maxWidth: '100%' }}
                    >
                        {times.length > 0 ? <TimesList times={times} today={first.today} asOf={first.asOf} back={pulseQuery('signed-in-as', team, period)} /> : <EmptyNote Icon={SwitchAccountOutlinedIcon} title={by || as ? 'None of these.' : 'Nothing to show for these days.'} />}
                        {hasNextPage && (
                            <Box sx={{ display: 'flex', justifyContent: 'center', borderTop: `1px solid ${dash.line}`, p: '10px' }}>
                                <Button variant="outlined" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()} sx={{ ...secondaryButtonSx, minHeight: 40 }}>
                                    {isFetchingNextPage ? 'Loading…' : 'Show more'}
                                </Button>
                            </Box>
                        )}
                    </PulseCard>
                    {first.by.length > 0 && first.as.length > 0 && (
                        <Box sx={{ flex: '1 1 300px', minWidth: 0, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: { xs: '12px', md: '14px' } }}>
                            <People title="Who it was" hint="How often each person signed in as somebody else. Press a name to see only theirs." people={first.by} stale={stale} value={by} onChange={pick(setBy)} />
                            <People title="Whose account" hint="How often somebody else was signed in as them. Press a name to see only theirs." people={first.as} stale={stale} value={as} onChange={pick(setAs)} />
                        </Box>
                    )}
                </Box>
            )}
            {!data && !isError && (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '14px' }}>
                    <GhostCard rows={9} sx={{ flex: '999 1 720px' }} />
                    <GhostCard rows={9} sx={{ flex: '1 1 300px' }} />
                </Box>
            )}
        </PulseFrame>
    );
}

interface PeopleProps {
    title: string;
    hint: string;
    people: PulseSignedInAsList['by'];
    stale: boolean;
    value: PersonChoice | null;
    onChange: (person: PersonChoice | null) => void;
}

const People = ({ title, hint, people, stale, value, onChange }: PeopleProps) => (
    <PulseCard title={title} hint={hint} stale={stale}>
        <PickBars
            value={value?.username ?? null}
            onChange={(key) => onChange(people.find(({ username }) => username === key) ?? null)}
            rows={people.map(({ username, name, photoUrl, active, count }) => ({
                key: username,
                mark: <UserAvatar name={name} photoUrl={photoUrl} size={20} />,
                label: active ? name : `${name} (left)`,
                figure: (
                    <Box component="span" sx={{ fontWeight: 600, color: dash.ink }}>
                        {fmtCount(count)}
                    </Box>
                ),
                share: count / people[0].count,
                tip: `${name}: ${plural(count, 'time')}`,
            }))}
        />
    </PulseCard>
);

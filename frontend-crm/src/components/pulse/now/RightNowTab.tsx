'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Box, useMediaQuery, useTheme } from '@mui/material';
import { AppToast } from '@/components/common/AppToast';
import { LegendItem, Swatch } from '@/components/dashboards/kit/Card';
import { dash, type } from '@/components/dashboards/kit/dash';
import { FilterChip } from '@/components/dashboards/kit/FilterChip';
import { FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useAuth } from '@/context/AuthContext';
import { NOW_REFRESH_MS, usePulseNow, useRemindPerson } from '@/hooks/queries/usePulse';
import type { PulseMe } from '@/types/pulse.types';
import type { PulseNow } from '@/types/pulseScreens.types';
import { ModuleBars } from '../kit/Bars';
import { stripMarks } from '../kit/DayStrip';
import { LivePill, TeamPill } from '../kit/pills';
import { PulseCard } from '../kit/PulseCard';
import { clockOf } from '../kit/time';
import { PulseFrame } from '../PulseFrame';
import { PulseOff } from '../PulseOff';
import { pulseHref, pulseQuery, type PulseTab } from '../tabs';
import { LatestActivity } from './LatestActivity';
import { NowBlocks, NowTable } from './NowList';
import { NowTiles } from './NowTiles';
import { FILTERS, isIn, type NowFilter } from './nowText';

export interface RightNowTabProps {
    tabs: readonly PulseTab[];
    me: PulseMe;
    team: string | null;
}

/** Pulse › Right now (CRM-688): who is active, idle, offline or away, their day so far, and who needs attention. */
export function RightNowTab({ tabs, me, team }: RightNowTabProps) {
    const router = useRouter();
    const { data, isError, isFetching, isPlaceholderData, refetch } = usePulseNow(team, me.enabled);
    const refresh = () => void refetch();

    if (!me.enabled) {
        return (
            <PulseFrame tabs={tabs} open="now">
                <PulseOff me={me} />
            </PulseFrame>
        );
    }
    return (
        <PulseFrame
            tabs={tabs}
            open="now"
            team={team}
            actions={
                <>
                    <LivePill asOf={data?.asOf} failed={isError} reading={isFetching} everySeconds={NOW_REFRESH_MS / 1000} onRefresh={refresh} />
                    {data && <TeamPill teams={data.teams} value={team} onChange={(next) => router.replace(pulseHref('now', next), { scroll: false })} />}
                </>
            }
        >
            {isError && <FailNote onRetry={refresh}>{data ? `Couldn’t refresh. This is from ${clockOf(data.asOf)}.` : 'Couldn’t read what people are doing.'}</FailNote>}
            {data ? <Everyone data={data} team={team} stale={isPlaceholderData} /> : !isError && <Loading />}
        </PulseFrame>
    );
}

function Everyone({ data, team, stale }: { data: PulseNow; team: string | null; stale: boolean }) {
    const { user } = useAuth();
    const phone = useMediaQuery(useTheme().breakpoints.down('md'));
    const [filter, setFilter] = useState<NowFilter | null>(null);
    const remind = useRemindPerson();
    const rows = data.people.filter(isIn(filter));
    const List = phone ? NowBlocks : NowTable;
    return (
        <>
            <NowTiles people={data.people} filter={filter} onFilter={setFilter} />
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: { xs: '12px', md: '14px' } }}>
                <PulseCard
                    title="Today"
                    stale={stale}
                    aside={
                        <>
                            {filter && <FilterChip label={FILTERS.find((one) => one.key === filter)!.label} onClear={() => setFilter(null)} />}
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '3px 13px' }}>
                                <LegendItem mark={<Swatch sx={stripMarks.active} />}>Active</LegendItem>
                                <LegendItem mark={<Swatch sx={stripMarks.busy} />}>Call, meeting or visit</LegendItem>
                                <LegendItem mark={<Swatch sx={stripMarks.idle} />}>Idle</LegendItem>
                            </Box>
                        </>
                    }
                    sx={{ flex: '999 1 700px', maxWidth: '100%' }}
                >
                    {rows.length > 0 ? (
                        <List data={data} rows={rows} self={user?.username ?? ''} back={pulseQuery('now', team)} sending={remind.isPending ? remind.variables.username : null} onRemind={(username) => remind.mutate({ username, record: null })} />
                    ) : (
                        <Box sx={{ ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>{filter ? 'Nobody right now.' : 'Nobody reports to them.'}</Box>
                    )}
                </PulseCard>
                <Box sx={{ flex: '1 1 300px', minWidth: 0, display: 'flex', flexDirection: { xs: 'column', sm: 'row', lg: 'column' }, gap: { xs: '12px', md: '14px' }, '& > *': { flex: { sm: '1 1 0', lg: '0 0 auto' } } }}>
                    <PulseCard title="In use now" stale={stale}>
                        <ModuleBars rows={data.inUse} text={String} empty="Nobody is active." />
                    </PulseCard>
                    <PulseCard title="Latest activity" stale={stale}>
                        <LatestActivity events={data.latest} />
                    </PulseCard>
                </Box>
            </Box>
            <AppToast open={remind.isError} severity="error" message={errorMessage(remind.error, 'Couldn’t send the reminder.')} onClose={remind.reset} />
        </>
    );
}

const Loading = () => (
    <>
        <GhostCard height={92} />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '14px' }}>
            <GhostCard rows={9} sx={{ flex: '999 1 700px' }} />
            <GhostCard rows={5} sx={{ flex: '1 1 300px' }} />
        </Box>
    </>
);

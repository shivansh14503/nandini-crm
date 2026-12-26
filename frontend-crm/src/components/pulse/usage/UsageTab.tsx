'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Box, useMediaQuery, useTheme } from '@mui/material';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, staleSx, surface, type } from '@/components/dashboards/kit/dash';
import { FilterChip } from '@/components/dashboards/kit/FilterChip';
import { FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { usePulseUsage } from '@/hooks/queries/usePulse';
import type { PulseMe } from '@/types/pulse.types';
import type { PulseUsage } from '@/types/pulseScreens.types';
import { fmtShortDay } from '@/utils/formats';
import { FilterTiles } from '../kit/FilterTiles';
import { LevelMark } from '../kit/marks';
import { TeamPill } from '../kit/pills';
import { PulseCard } from '../kit/PulseCard';
import { PulseFrame } from '../PulseFrame';
import { PulseOff } from '../PulseOff';
import { pulseHref, pulseQuery, type PulseTab, type TeamPeriodPick } from '../tabs';
import { PeriodPill } from '../team/PeriodPill';
import { ModuleUse } from './ModuleUse';
import { UsageBlocks, UsageTable } from './UsageList';
import { filterLabel, isInUsage, LEVELS, type UsageFilter } from './usageText';

export interface UsageTabProps {
    tabs: readonly PulseTab[];
    me: PulseMe;
    team: string | null;
    period: TeamPeriodPick;
}

/** The list begins with this many: who uses the CRM least stands first, and the modules stay in reach under it on a phone. */
const FIRST_ROWS = 25;

/** Pulse › CRM usage (CRM-714): who hardly uses the CRM, and which modules nobody opens. */
export function UsageTab({ tabs, me, team, period }: UsageTabProps) {
    const router = useRouter();
    const { data, isError, error, isPlaceholderData: stale, refetch } = usePulseUsage({ team, ...period }, me.enabled);

    if (!me.enabled) {
        return (
            <PulseFrame tabs={tabs} open="usage">
                <PulseOff me={me} />
            </PulseFrame>
        );
    }
    return (
        <PulseFrame
            tabs={tabs}
            open="usage"
            team={team}
            actions={
                data && (
                    <>
                        <TeamPill teams={data.teams} value={team} onChange={(next) => router.replace(pulseHref('usage', next, period), { scroll: false })} />
                        <PeriodPill value={period} today={data.today} onChange={(next) => router.replace(pulseHref('usage', team, next), { scroll: false })} />
                    </>
                )
            }
        >
            {isError && <FailNote onRetry={() => void refetch()}>{errorMessage(error, 'Couldn’t read how the CRM is used.')}</FailNote>}
            {data && !isError && data.people.length === 0 && <Box sx={{ ...surface, ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>Nobody reports to them.</Box>}
            {data && !isError && data.people.length > 0 && <Usage data={data} stale={stale} back={pulseQuery('usage', team, period)} />}
            {!data && !isError && (
                <>
                    <GhostCard height={92} />
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '14px' }}>
                        <GhostCard rows={9} sx={{ flex: '999 1 700px' }} />
                        <GhostCard rows={9} sx={{ flex: '1 1 300px' }} />
                    </Box>
                </>
            )}
        </PulseFrame>
    );
}

function Usage({ data: { people, modules, since, today }, stale, back }: { data: PulseUsage; stale: boolean; back: string }) {
    const phone = useMediaQuery(useTheme().breakpoints.down('md'));
    const [filter, setFilter] = useState<UsageFilter | null>(null);
    const [all, setAll] = useState(false);
    const lists = useRef<HTMLDivElement>(null);
    const found = people.filter(isInUsage(filter));
    const rows = all ? found : found.slice(0, FIRST_ROWS);
    // On a small screen the modules stand under the list they narrow: it is brought back into view.
    const onModule = (module: string | null) => {
        setFilter(module === null ? null : { module });
        if (module !== null && (lists.current?.getBoundingClientRect().top ?? 0) < 0) lists.current?.scrollIntoView();
    };
    const List = phone ? UsageBlocks : UsageTable;
    const tiles = LEVELS.map((level) => ({ ...level, mark: <LevelMark level={level.key} />, count: people.filter(isInUsage({ level: level.key })).length }));
    return (
        <>
            <Box sx={{ ...surface, overflow: 'hidden', ...staleSx(stale) }}>
                <FilterTiles tiles={tiles} value={filter && 'level' in filter ? filter.level : null} onChange={(level) => setFilter(level && { level })} />
            </Box>
            <Box ref={lists} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: { xs: '12px', md: '14px' }, scrollMarginTop: '90px' }}>
                <PulseCard
                    title="People"
                    stale={stale}
                    aside={
                        <>
                            {since && <Box sx={{ ...type.small, color: dash.ink2 }}>Counted from {fmtShortDay(since)}, when Pulse began recording</Box>}
                            {filter && <FilterChip label={filterLabel(filter)} onClear={() => setFilter(null)} />}
                        </>
                    }
                    sx={{ flex: '999 1 700px', maxWidth: '100%' }}
                >
                    {rows.length > 0 ? <List rows={rows} today={today} withModules={modules !== null} back={back} /> : <Box sx={{ ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>Nobody.</Box>}
                    {rows.length < found.length && (
                        <Box sx={{ display: 'flex', justifyContent: 'center', borderTop: `1px solid ${dash.line}`, pb: '4px' }}>
                            <MoreButton onClick={() => setAll(true)}>Show all {found.length}</MoreButton>
                        </Box>
                    )}
                </PulseCard>
                {modules && (
                    <PulseCard title="Modules" stale={stale} sx={{ flex: '1 1 300px', maxWidth: '100%' }}>
                        <ModuleUse modules={modules} value={filter && 'module' in filter ? filter.module : null} onChange={onModule} />
                    </PulseCard>
                )}
            </Box>
        </>
    );
}

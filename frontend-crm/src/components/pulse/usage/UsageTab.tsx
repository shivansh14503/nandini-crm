'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Box, useMediaQuery, useTheme } from '@mui/material';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, staleSx, surface, type } from '@/components/dashboards/kit/dash';
import { FilterChip } from '@/components/dashboards/kit/FilterChip';
import { FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { usePulseUsage } from '@/hooks/queries/usePulse';
import type { PulseMe } from '@/types/pulse.types';
import type { PulseUsage, PulseUsageLevel } from '@/types/pulseScreens.types';
import { fmtShortDay } from '@/utils/formats';
import { FilterTiles } from '../kit/FilterTiles';
import { LevelMark } from '../kit/marks';
import { TeamPill } from '../kit/pills';
import { PulseCard } from '../kit/PulseCard';
import { useBackInView } from '../kit/useBackInView';
import { PulseFrame } from '../PulseFrame';
import { PulseOff } from '../PulseOff';
import { pulseHref, pulseQuery, type PulseTab, type TeamPeriodPick } from '../tabs';
import { PeriodPill } from '../team/PeriodPill';
import { ModuleUse } from './ModuleUse';
import { UsageBlocks, UsageTable } from './UsageList';
import { filterLabel, isInUsage, levelsOver, type UsageFilter } from './usageText';

export interface UsageTabProps {
    tabs: readonly PulseTab[];
    me: PulseMe;
    team: string | null;
    period: TeamPeriodPick;
    /** What the list opens narrowed to. */
    level: PulseUsageLevel | null;
}

/** The list begins with this many: who uses the CRM least stands first, and the modules stay in reach under it on a phone. */
const FIRST_ROWS = 25;

/** Pulse › CRM usage (CRM-714): how much everybody uses the CRM, by their active time (CRM-729), and which modules nobody opens. */
export function UsageTab({ tabs, me, team, period, level }: UsageTabProps) {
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
            {data && !isError && data.people.length === 0 && <Box sx={{ ...surface, ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>Nobody reports to this manager.</Box>}
            {data && !isError && data.people.length > 0 && <Usage data={data} stale={stale} level={level} back={pulseQuery('usage', team, period)} />}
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

function Usage({ data, stale, level: opensWith, back }: { data: PulseUsage; stale: boolean; back: string } & Pick<UsageTabProps, 'level'>) {
    const { people, modules, period, since, today } = data;
    const levels = levelsOver(data);
    const phone = useMediaQuery(useTheme().breakpoints.down('md'));
    const [filter, setFilter] = useState<UsageFilter | null>(opensWith && { level: opensWith });
    const [all, setAll] = useState(false);
    const { list, bringBack } = useBackInView<HTMLDivElement>();
    const found = people.filter(isInUsage(filter));
    const rows = all ? found : found.slice(0, FIRST_ROWS);
    const onModule = (module: string | null) => {
        setFilter(module === null ? null : { module });
        if (module !== null) bringBack();
    };
    const List = phone ? UsageBlocks : UsageTable;
    const tiles = levels.map((level) => ({ ...level, mark: <LevelMark level={level.key} />, count: people.filter(isInUsage({ level: level.key })).length }));
    return (
        <>
            <Box sx={{ ...surface, overflow: 'hidden', ...staleSx(stale) }}>
                <FilterTiles tiles={tiles} value={filter && 'level' in filter ? filter.level : null} onChange={(level) => setFilter(level && { level })} />
            </Box>
            <Box ref={list} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: { xs: '12px', md: '14px' }, scrollMarginTop: '90px' }}>
                <PulseCard
                    title="People"
                    hint={`Who uses the CRM least comes first.${period.from === today ? ' This is today so far: the day isn’t over yet.' : ''}`}
                    stale={stale}
                    aside={
                        <>
                            {since && <Box sx={{ ...type.small, color: dash.ink2 }}>Counted from {fmtShortDay(since)}, when Pulse began recording</Box>}
                            {filter && <FilterChip label={filterLabel(filter, levels)} onClear={() => setFilter(null)} />}
                        </>
                    }
                    sx={{ flex: '999 1 700px', maxWidth: '100%' }}
                >
                    {rows.length > 0 ? <List rows={rows} levels={levels} oneDay={period.from === period.to} today={today} withModules={modules !== null} back={back} /> : <Box sx={{ ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>Nobody.</Box>}
                    {rows.length < found.length && (
                        <Box sx={{ display: 'flex', justifyContent: 'center', borderTop: `1px solid ${dash.line}`, pb: '4px' }}>
                            <MoreButton onClick={() => setAll(true)}>Show all {found.length}</MoreButton>
                        </Box>
                    )}
                </PulseCard>
                {modules && (
                    <PulseCard title="Modules" hint="Of the people who can open each module, how many did. Press one to see who didn’t." stale={stale} sx={{ flex: '1 1 300px', maxWidth: '100%' }}>
                        <ModuleUse modules={modules} value={filter && 'module' in filter ? filter.module : null} onChange={onModule} />
                    </PulseCard>
                )}
            </Box>
        </>
    );
}

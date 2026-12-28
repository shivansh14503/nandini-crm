'use client';

import { useRouter } from 'next/navigation';
import { Box } from '@mui/material';
import { AppToast } from '@/components/common/AppToast';
import { dash, surface, type } from '@/components/dashboards/kit/dash';
import { FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useAuth } from '@/context/AuthContext';
import { useExportPulseTeam, usePulseTeam, useRemindPerson } from '@/hooks/queries/usePulse';
import type { PulseMe } from '@/types/pulse.types';
import { ModuleBars } from '../kit/Bars';
import { TeamPill } from '../kit/pills';
import { PulseCard } from '../kit/PulseCard';
import { lengthText } from '../kit/time';
import { PulseFrame } from '../PulseFrame';
import { PulseOff } from '../PulseOff';
import { pulseHref, pulseQuery, type PulseTab, type TeamPeriodPick } from '../tabs';
import { ActiveByHour } from './ActiveByHour';
import { ExportPill } from './ExportPill';
import { GoalsPill } from './GoalsPill';
import { PeriodPill } from './PeriodPill';
import { TeamGrid } from './TeamGrid';
import { TeamTiles } from './TeamTiles';

export interface TeamTabProps {
    tabs: readonly PulseTab[];
    me: PulseMe;
    team: string | null;
    period: TeamPeriodPick;
}

/** Pulse › Team (CRM-690): what everybody got done over some days, beside the days before. */
export function TeamTab({ tabs, me, team, period }: TeamTabProps) {
    const router = useRouter();
    const { user } = useAuth();
    const query = { team, ...period };
    const { data, isError, error, isPlaceholderData: stale, refetch } = usePulseTeam(query, me.enabled);
    const remind = useRemindPerson();
    const file = useExportPulseTeam();

    if (!me.enabled) {
        return (
            <PulseFrame tabs={tabs} open="team">
                <PulseOff me={me} />
            </PulseFrame>
        );
    }
    return (
        <PulseFrame
            tabs={tabs}
            open="team"
            team={team}
            actions={
                data && (
                    <>
                        <TeamPill teams={data.teams} value={team} onChange={(next) => router.replace(pulseHref('team', next, period), { scroll: false })} />
                        <PeriodPill value={period} today={data.today} onChange={(next) => router.replace(pulseHref('team', team, next), { scroll: false })} />
                        {me.setsGoals && <GoalsPill />}
                        {me.canExport && <ExportPill busy={file.isPending} onExport={(rows) => file.mutate({ query, rows })} />}
                    </>
                )
            }
        >
            {isError && <FailNote onRetry={() => void refetch()}>{errorMessage(error, 'Couldn’t read the team’s work.')}</FailNote>}
            {data && !isError && data.people.length === 0 && <Box sx={{ ...surface, ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>Nobody reports to this manager.</Box>}
            {data && !isError && data.people.length > 0 && (
                <>
                    <TeamTiles data={data} stale={stale} />
                    <TeamGrid data={data} stale={stale} back={pulseQuery('team', team, period)} self={user?.username ?? ''} sending={remind.isPending ? remind.variables.username : null} onRemind={(username) => remind.mutate({ username, record: null })} />
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: { xs: '12px', md: '14px' }, '& > *': { minWidth: 0, maxWidth: '100%' } }}>
                        <Box sx={{ flex: '3 1 480px' }}>
                            <ActiveByHour byHour={data.byHour} stale={stale} />
                        </Box>
                        <PulseCard title="Where the time went" hint="Everybody’s active time by the part of the CRM that was open." stale={stale} sx={{ flex: '2 1 340px' }}>
                            <ModuleBars rows={data.modules} text={lengthText} total={data.modules.reduce((sum, row) => sum + row.value, 0)} empty="Nobody was active." />
                        </PulseCard>
                    </Box>
                </>
            )}
            {!data && !isError && (
                <>
                    <GhostCard height={92} />
                    <GhostCard rows={9} />
                    <GhostCard height={240} />
                </>
            )}
            <AppToast open={remind.isError} severity="error" message={errorMessage(remind.error, 'Couldn’t send the reminder.')} onClose={remind.reset} />
            <AppToast open={file.isError} severity="error" message={errorMessage(file.error, 'Couldn’t export.')} onClose={file.reset} />
        </PulseFrame>
    );
}

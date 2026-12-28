'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import { Box, useMediaQuery, useTheme } from '@mui/material';
import { AppBreadcrumbsBar } from '@/components/common/AppBreadcrumbsBar';
import { AppToast } from '@/components/common/AppToast';
import { listEndSx, PAD } from '@/components/customer-360/kit';
import { LegendItem, MoreButton, Swatch } from '@/components/dashboards/kit/Card';
import { dash, hatch, surface, type } from '@/components/dashboards/kit/dash';
import { failureText } from '@/components/dashboards/kit/failureText';
import { monthName, monthOf, shiftDay } from '@/components/dashboards/kit/numbers';
import { EmptyNote, FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { useShowAll } from '@/components/dashboards/kit/useShowAll';
import { ChoicePills } from '@/components/pulse/kit/ChoicePills';
import { ExportButton } from '@/components/pulse/kit/ExportButton';
import { PillButton } from '@/components/pulse/kit/PillButton';
import { TeamPill } from '@/components/pulse/kit/pills';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import { PulseShell } from '@/components/pulse/PulseShell';
import { ROUTES } from '@/config/constants';
import { useEmployees, useExportEmployees } from '@/hooks/queries/useEmployee360';
import { ApiClientError } from '@/services/apiClient';
import type { EmployeeRow, EmployeesDto } from '@/types/employee360.types';
import { fmtCount } from '@/utils/formats';
import { monthWord } from '../words';
import { AwaySoon, HaveRoom, LateKinds } from './EmployeeCards';
import { EmployeeBlocks, EmployeeTable } from './EmployeeTable';
import { EmployeeTiles } from './EmployeeTiles';

const SetGoalsDialog = dynamic(() => import('@/components/dashboards/saved/SetGoalsDialog').then((m) => m.SetGoalsDialog), { ssr: false });

const CRUMBS = [{ label: 'Home' }, { label: 'Employees' }];
const GAP = { xs: '12px', md: '14px' } as const;
/** People in the list before "Show all". */
const FIRST = 12;

const VIEWS = {
    everyone: { label: 'Everyone', is: () => true, none: '' },
    help: { label: 'Need help', is: ({ help }: EmployeeRow) => help, none: 'Nobody needs help.' },
    room: { label: 'Have room', is: ({ room }: EmployeeRow) => room, none: 'Nobody has room right now.' },
    away: { label: 'Away soon', is: ({ away }: EmployeeRow) => away !== null, none: 'Nobody has set days away in the next month.' },
} as const;
type View = keyof typeof VIEWS;
const VIEW_KEYS = Object.keys(VIEWS) as View[];

/** Home › Employees (CRM-746): who needs help and why, who can take more on, and who is away soon. `team`: one manager's people. */
export function EmployeesPage({ team }: { team: string | null }) {
    const router = useRouter();
    const { data, error, isPlaceholderData: stale, refetch } = useEmployees(team);
    const file = useExportEmployees();
    const [settingGoals, setSettingGoals] = useState(false);
    const [said, setSaid] = useState<string | null>(null);

    const body = () => {
        if (error instanceof ApiClientError && error.status === 403) return <EmptyNote Icon={LockOutlinedIcon} title={error.message} sx={surface} />;
        if (error && !data) return <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read the employees.')}</FailNote>;
        if (!data) {
            return (
                <>
                    <GhostCard height={92} />
                    <GhostCard rows={10} />
                </>
            );
        }
        if (data.rows.length === 0) return <EmptyNote Icon={GroupOutlinedIcon} title="The people who report to you show here." sx={surface} />;
        return (
            <>
                {error && <FailNote onRetry={() => void refetch()}>Couldn’t refresh. These are the numbers from before.</FailNote>}
                <Loaded key={team ?? ''} data={data} stale={stale} />
            </>
        );
    };

    return (
        <PulseShell>
            <AppBreadcrumbsBar items={CRUMBS} sx={{ mb: 0 }} />
            <Box component="header" sx={{ ...surface, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', px: { xs: '14px', md: '18px' }, py: '12px' }}>
                <Box component="h1" sx={{ m: 0, flex: { xs: '1 1 100%', sm: '1 1 auto' }, ...type.title, fontSize: { xs: '1.0625rem', md: '1.25rem' }, fontWeight: 700 }}>
                    Employees
                </Box>
                {data && <TeamPill teams={data.teams} value={team} onChange={(next) => router.replace(next ? `${ROUTES.EMPLOYEES}?${new URLSearchParams({ team: next })}` : ROUTES.EMPLOYEES, { scroll: false })} />}
                {data?.can.setGoals && (
                    <PillButton Icon={FlagOutlinedIcon} tip={'Monthly goals\nWon value, new leads, activities done'} onClick={() => setSettingGoals(true)}>
                        Set goals
                    </PillButton>
                )}
                {data?.can.export && data.rows.length > 0 && <ExportButton busy={file.isPending} onClick={() => file.mutate(team)} />}
            </Box>
            {body()}
            {settingGoals && <SetGoalsDialog say={setSaid} onClose={() => setSettingGoals(false)} />}
            <AppToast open={said !== null} message={said ?? ''} onClose={() => setSaid(null)} />
            <AppToast open={file.isError} severity="error" message={failureText(file.error, 'Couldn’t make the file. Try again.')} onClose={file.reset} />
        </PulseShell>
    );
}

function Loaded({ data, stale }: { data: EmployeesDto; stale: boolean }) {
    const phone = useMediaQuery(useTheme().breakpoints.down('md'));
    const [view, setView] = useState<View>('everyone');
    const [all, showAll] = useShowAll(FIRST, view);
    const { rows, month, day } = data;
    const found = rows.filter(VIEWS[view].is);
    const shown = all || found.length <= FIRST + 2 ? found : found.slice(0, FIRST);
    const List = phone ? EmployeeBlocks : EmployeeTable;
    return (
        <>
            <EmployeeTiles data={data} before={monthName(shiftDay(monthOf(day).from, -1))} stale={stale} />
            <PulseCard
                title="Who needs help"
                stale={stale}
                aside={
                    <Box sx={{ display: 'flex', gap: '14px' }}>
                        <LegendItem mark={<Swatch sx={{ background: hatch(dash.warn) }} />}>Late</LegendItem>
                        <LegendItem mark={<Swatch sx={{ backgroundColor: dash.accent }} />}>Not late</LegendItem>
                    </Box>
                }
            >
                <Box sx={{ px: PAD, py: '11px' }}>
                    <ChoicePills label="Show" choices={VIEW_KEYS.map((key) => ({ key, label: VIEWS[key].label, count: rows.filter(VIEWS[key].is).length }))} value={view} onChange={setView} />
                </Box>
                {shown.length > 0 ? <List rows={shown} most={Math.max(...rows.map(({ load }) => load.open))} month={monthWord(month.key)} /> : <EmptyNote Icon={TaskAltIcon} title={VIEWS[view].none} sx={{ borderTop: `1px solid ${dash.line}` }} />}
                {found.length > shown.length && (
                    <Box sx={listEndSx}>
                        <MoreButton onClick={showAll}>Show all {fmtCount(found.length)}</MoreButton>
                    </Box>
                )}
            </PulseCard>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'stretch', gap: GAP, '& > *': { flex: '1 1 320px', maxWidth: '100%' } }}>
                <AwaySoon rows={rows} stale={stale} />
                <HaveRoom rows={rows} stale={stale} />
                <LateKinds data={data} stale={stale} />
            </Box>
        </>
    );
}

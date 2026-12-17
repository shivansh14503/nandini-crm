'use client';

import React from 'react';
import { Alert, Box, Typography } from '@mui/material';
import EmojiEventsRoundedIcon from '@mui/icons-material/EmojiEventsRounded';
import GroupsRoundedIcon from '@mui/icons-material/GroupsRounded';
import { UserAvatar } from '@/components/common/UserAvatar';
import { hintSx } from '@/components/reports/reportUi';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useTeamBoard } from '@/hooks/queries/useDashboards';
import { getModuleColor, moduleKeyFrom } from '@/theme/moduleColors';
import type { DashboardFilters, TeamBoard, TeamBoardDto, TeamColumn, TeamPerson } from '@/types/dashboard.types';
import { fmtCount, fmtMoney, useDisplayFormats } from '@/utils/formats';
import { ALL_TIME, periodLabel, rangeText, useDashboardFilters } from '../filters/dashboardFilters';
import { CountUp } from '../motion/CountUp';
import { chartMotionSx, useMotion } from '../motion/motion';
import { oneLineSx, WidgetEmpty, WidgetLoading } from '../WidgetCard';

/**
 * The team widgets (CRM-598): the people a manager looks after, side by side, counted with the viewer's own access.
 *
 * - **Leaderboard**: ranked by the first column (deals won), a bar against the leader, the other columns as a line.
 * - **Workload**: each person's open work as one bar in the modules' colours, overdue work called out.
 *
 * Both follow the page's people; the leaderboard also follows its period (workload is what is open now).
 */

const columnColor = (column: TeamColumn): string => {
    const key = moduleKeyFrom(column.module);
    return key ? getModuleColor(key).main : 'var(--mui-palette-primary-main)';
};

const money = (value: number) => fmtMoney(value, { maxDecimals: 0 });
const figure = (column: TeamColumn) => (column.money ? money : fmtCount);
/** "7 new leads", "3 won": a column's count in a sentence. */
const counted = (column: TeamColumn, count: number) => `${fmtCount(count)} ${column.label.toLowerCase()}`;

const trackSx = { display: 'flex', height: 8, borderRadius: '999px', overflow: 'hidden', backgroundColor: 'var(--mui-palette-background-hover)', minWidth: 0 } as const;
const nameSx = { flex: 1, minWidth: 0, fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', ...oneLineSx } as const;
const valueSx = { flexShrink: 0, fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const;

/** What of the page's filters the board shows, in one line. */
function boardCaption(page: DashboardFilters, data: TeamBoardDto): string {
    const period = data.columns.find((column) => column.period)?.period;
    const when = data.board === 'workload' ? 'Open now' : period ? (page.period.preset === 'custom' ? rangeText(period) : periodLabel(page.period)) : 'All time';
    return page.people.kind !== 'everyone' && !data.narrowed ? `${when} · Everyone` : when;
}

function Rank({ place, leads }: { place: number; leads: boolean }) {
    return (
        <Box
            aria-label={`Place ${place}`}
            sx={{
                width: 24,
                height: 24,
                borderRadius: '50%',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '0.72rem',
                fontWeight: 800,
                fontVariantNumeric: 'tabular-nums',
                color: leads ? 'var(--mui-palette-warning-main)' : 'var(--mui-palette-text-secondary)',
                backgroundColor: leads ? 'var(--mui-palette-warning-soft)' : 'var(--mui-palette-background-subtle)',
                border: `1px solid ${leads ? 'var(--mui-palette-warning-softBorder)' : 'var(--mui-palette-border-main)'}`,
            }}
        >
            {leads ? <EmojiEventsRoundedIcon aria-hidden sx={{ fontSize: 15 }} /> : place}
        </Box>
    );
}

/** One person of the leaderboard: place, name, the first column's figure with a bar against the leader, the rest below. */
function LeaderRow({ person, place, columns, top }: { person: TeamPerson; place: number; columns: TeamColumn[]; top: number }) {
    const [first, ...rest] = columns;
    const lead = person.cells[0];
    const details = [first.money ? counted(first, lead.count) : null, ...rest.map((column, i) => counted(column, person.cells[i + 1].value))].filter(Boolean);
    return (
        <Box role="listitem" sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25, minWidth: 0 }}>
            <Rank place={place} leads={place === 1 && lead.value > 0} />
            <UserAvatar name={person.name} photoUrl={person.photoUrl} size={28} />
            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, minWidth: 0 }}>
                    <Typography sx={nameSx}>{person.name}</Typography>
                    <Typography sx={{ ...valueSx, color: lead.value === 0 ? 'var(--mui-palette-text-muted)' : valueSx.color }}>
                        <CountUp value={lead.value} format={figure(first)} />
                    </Typography>
                </Box>
                <Box aria-hidden sx={trackSx}>
                    <Box data-mark="bar" sx={{ width: `${(lead.value / top) * 100}%`, borderRadius: '999px', backgroundColor: 'var(--crm-fill-blue-600)' }} />
                </Box>
                {details.length > 0 && <Typography sx={{ ...hintSx, fontSize: '0.74rem', overflowWrap: 'anywhere' }}>{details.join(' · ')}</Typography>}
            </Box>
        </Box>
    );
}

/** One person of the workload: name, overdue work called out, everything open as one bar in the modules' colours. */
function LoadRow({ person, columns, top }: { person: TeamPerson; columns: TeamColumn[]; top: number }) {
    const cells = columns.map((column, i) => ({ column, value: person.cells[i].value }));
    const alerts = cells.filter(({ column, value }) => column.alert && value > 0);
    const open = cells.filter(({ column }) => !column.alert);
    const total = open.reduce((sum, { value }) => sum + value, 0);
    return (
        <Box role="listitem" sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25, minWidth: 0 }}>
            <UserAvatar name={person.name} photoUrl={person.photoUrl} size={28} />
            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                    <Typography sx={nameSx}>{person.name}</Typography>
                    {alerts.map(({ column, value }) => (
                        <Box
                            key={column.key}
                            component="span"
                            sx={{
                                flexShrink: 0,
                                px: 0.75,
                                borderRadius: '999px',
                                border: '1px solid var(--mui-palette-error-softBorder)',
                                backgroundColor: 'var(--mui-palette-error-soft)',
                                color: 'var(--mui-palette-error-main)',
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                lineHeight: 1.7,
                                whiteSpace: 'nowrap',
                            }}
                        >
                            {counted(column, value)}
                        </Box>
                    ))}
                    <Typography sx={{ ...valueSx, color: total === 0 ? 'var(--mui-palette-text-muted)' : valueSx.color }}>
                        <CountUp value={total} format={fmtCount} />
                    </Typography>
                </Box>
                <Box aria-hidden sx={{ ...trackSx, backgroundColor: 'transparent' }}>
                    <Box data-mark="bar" sx={{ ...trackSx, width: `${(total / top) * 100}%`, minWidth: total > 0 ? 8 : 0 }}>
                        {open.map(({ column, value }) => value > 0 && <Box key={column.key} sx={{ flexGrow: value, flexBasis: 0, backgroundColor: columnColor(column) }} />)}
                    </Box>
                </Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1.25, rowGap: 0.25, minWidth: 0 }}>
                    {open.map(({ column, value }) => (
                        <Box key={column.key} component="span" aria-label={counted(column, value)} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, ...hintSx, fontSize: '0.74rem', fontVariantNumeric: 'tabular-nums' }}>
                            <Box aria-hidden sx={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: columnColor(column), opacity: value === 0 ? 0.4 : 1 }} />
                            {fmtCount(value)}
                        </Box>
                    ))}
                </Box>
            </Box>
        </Box>
    );
}

/** What each colour of the workload bars counts. */
function Legend({ columns }: { columns: TeamColumn[] }) {
    return (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.25, minWidth: 0 }}>
            {columns.map((column) => (
                <Box key={column.key} component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, ...hintSx, fontSize: '0.72rem' }}>
                    <Box aria-hidden sx={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: columnColor(column) }} />
                    {column.label}
                </Box>
            ))}
        </Box>
    );
}

export function TeamBoardBody({ board }: { board: TeamBoard }) {
    useDisplayFormats();
    const motion = useMotion();
    const page = useDashboardFilters();
    const workload = board === 'workload';
    // Workload is what is open now: it doesn't follow the period, so a new period doesn't read it again.
    const run = useTeamBoard(page ? { board, people: page.people, period: workload ? ALL_TIME : page.period } : null);
    if (run.isError && !run.data) return <Alert severity="error">{errorMessage(run.error, 'Could not load this widget.')}</Alert>;
    if (!run.data || !page) return <WidgetLoading />;
    const data = run.data;
    const { columns, people } = data;
    if (columns.length === 0) return <Typography sx={hintSx}>This widget isn&apos;t open to your role.</Typography>;
    const open = columns.flatMap((column, i) => (column.alert ? [] : [i]));
    // The longest bar: the leader's figure, or the most open work one person has.
    const top = Math.max(1, ...people.map((person) => (workload ? open.reduce((sum, i) => sum + person.cells[i].value, 0) : person.cells[0].value)));
    return (
        // Dimmed while another person or period is being read: what shows is still the last pick's.
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, flex: 1, minWidth: 0, opacity: run.isPlaceholderData ? 0.55 : 1, transition: 'opacity 0.2s ease', ...chartMotionSx(motion) }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.25, minWidth: 0 }}>
                <Typography sx={{ ...hintSx, fontSize: '0.74rem', fontWeight: 600 }}>
                    {boardCaption(page, data)}
                    {!workload && ` · by ${columns[0].label.toLowerCase()}`}
                </Typography>
                {workload && <Legend columns={open.map((i) => columns[i])} />}
            </Box>
            {people.length === 0 ? (
                <WidgetEmpty Icon={GroupsRoundedIcon} text={workload ? 'Nobody has open work.' : 'Nothing to rank yet.'} />
            ) : (
                <Box role="list" aria-label={workload ? 'Team workload' : 'Team leaderboard'} sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
                    {people.map((person, i) =>
                        workload ? <LoadRow key={person.username} person={person} columns={columns} top={top} /> : <LeaderRow key={person.username} person={person} place={i + 1} columns={columns} top={top} />,
                    )}
                </Box>
            )}
            {data.more > 0 && (
                <Typography sx={{ ...hintSx, fontSize: '0.74rem' }}>
                    and {fmtCount(data.more)} more {data.more === 1 ? 'person' : 'people'}
                </Typography>
            )}
        </Box>
    );
}

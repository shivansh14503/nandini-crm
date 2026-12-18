'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import { UserAvatar } from '@/components/common/UserAvatar';
import { hintSx } from '@/components/reports/reportUi';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useAuth } from '@/context/AuthContext';
import { useGoalProgress } from '@/hooks/queries/useDashboards';
import { moduleMarkColor } from '@/theme/moduleColors';
import type { GoalCell, GoalMetric, GoalMonth, GoalPerson, GoalProgressInput } from '@/types/dashboard.types';
import { fmtCount, fmtMoney, useDisplayFormats } from '@/utils/formats';
import { useDashboardFilters } from '../../filters/dashboardFilters';
import { chartMotionSx, useMotion } from '@/components/common/motion/motion';
import { oneLineSx, WidgetEmpty, WidgetLoading } from '../../WidgetCard';
import { monthName } from './goalMonth';
import { GoalRing } from './GoalRing';
import { SetGoalsDialog } from './SetGoalsDialog';

/**
 * The Monthly goals widget (CRM-606): this month's goals for the value of deals won, new leads and activities done,
 * each as a ring against what was brought in, with a notch for where it should stand today. It follows the page's
 * people: one person's goals, or a team's together with each person below. Managers and admins set the goals from here.
 */

type Month = GoalProgressInput['month'];
const MONTHS: { value: Month; label: string }[] = [
    { value: 'this', label: 'This month' },
    { value: 'last', label: 'Last month' },
];

const money = (value: number) => fmtMoney(value, { maxDecimals: 0 });
const figure = (metric: GoalMetric) => (metric.money ? money : fmtCount);
const share = (cell: GoalCell) => cell.actual / cell.goal;

const toggleSx = {
    minHeight: 32,
    px: 1.25,
    py: 0,
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.74rem',
    whiteSpace: 'nowrap',
    color: 'var(--mui-palette-text-secondary)',
    borderColor: 'var(--mui-palette-border-main)',
    '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
    '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-900)', borderColor: 'var(--mui-palette-primary-softBorder)' },
} as const;

/** How a goal stands, in a few words: reached, on or behind the day's pace, or what was missing when the month ended. */
function standing(metric: GoalMetric, cell: GoalCell, pace: number | null): { text: string; color: string } {
    if (cell.actual >= cell.goal) return { text: 'Goal reached', color: 'var(--mui-palette-success-main)' };
    const left = figure(metric)(cell.goal - cell.actual);
    if (pace === null) return { text: `${left} short`, color: 'var(--mui-palette-text-secondary)' };
    return share(cell) >= pace ? { text: `${left} to go · on pace`, color: 'var(--mui-palette-text-secondary)' } : { text: `${left} to go · behind pace`, color: 'var(--mui-palette-warning-main)' };
}

/** One figure's goal: its ring, then what was brought in of what, and how it stands. */
function GoalFigure({ metric, cell, pace }: { metric: GoalMetric; cell: GoalCell; pace: number | null }) {
    const fmt = figure(metric);
    const state = standing(metric, cell, pace);
    return (
        <Box role="listitem" aria-label={`${metric.label}: ${fmt(cell.actual)} of ${fmt(cell.goal)}`} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.75, minWidth: 0, textAlign: 'center' }}>
            <GoalRing share={share(cell)} pace={pace} color={moduleMarkColor(metric.module)} />
            <Box sx={{ minWidth: 0, maxWidth: '100%' }}>
                <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{metric.label}</Typography>
                <Typography sx={{ ...hintSx, fontSize: '0.74rem', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                    {fmt(cell.actual)} of {fmt(cell.goal)}
                </Typography>
                <Typography sx={{ fontSize: '0.72rem', fontWeight: 600, color: state.color, overflowWrap: 'anywhere' }}>{state.text}</Typography>
            </Box>
        </Box>
    );
}

/** One person of a team's goals: a bar per figure they have a goal for. */
function PersonRow({ person, metrics }: { person: GoalPerson; metrics: { metric: GoalMetric; index: number }[] }) {
    return (
        <Box role="listitem" sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25, minWidth: 0 }}>
            <UserAvatar name={person.name} photoUrl={person.photoUrl} size={28} />
            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', ...oneLineSx }}>{person.name}</Typography>
                <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${metrics.length}, minmax(0, 1fr))`, columnGap: 1.25, minWidth: 0 }}>
                    {metrics.map(({ metric, index }) => {
                        const cell = person.cells[index];
                        const fmt = figure(metric);
                        return (
                            <Box key={metric.key} aria-label={cell ? `${metric.label}: ${fmt(cell.actual)} of ${fmt(cell.goal)}` : `${metric.label}: no goal`} sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
                                <Box aria-hidden sx={{ display: 'flex', height: 6, borderRadius: '999px', overflow: 'hidden', backgroundColor: 'var(--mui-palette-background-hover)' }}>
                                    {cell && <Box data-mark="bar" sx={{ width: `${Math.min(100, share(cell) * 100)}%`, borderRadius: '999px', backgroundColor: moduleMarkColor(metric.module) }} />}
                                </Box>
                                <Typography sx={{ ...hintSx, fontSize: '0.7rem', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere', color: cell ? hintSx.color : 'var(--mui-palette-text-muted)' }}>
                                    {cell ? `${fmt(cell.actual)} of ${fmt(cell.goal)}` : 'No goal'}
                                </Typography>
                            </Box>
                        );
                    })}
                </Box>
            </Box>
        </Box>
    );
}

/** The month the widget shows, and how far into it today is. */
const monthCaption = (month: GoalMonth) => (month.day < month.days ? `${monthName(month.key)} · day ${month.day} of ${month.days}` : monthName(month.key));

export function GoalsBody() {
    useDisplayFormats();
    const motion = useMotion();
    const page = useDashboardFilters();
    const { user } = useAuth();
    const [month, setMonth] = useState<Month>('this');
    const [setting, setSetting] = useState(false);
    const run = useGoalProgress(page ? { people: page.people, month } : null);
    if (run.isError && !run.data) return <Alert severity="error">{errorMessage(run.error, 'Could not load the goals.')}</Alert>;
    if (!run.data || !page) return <WidgetLoading />;
    const { metrics, people, more, canSet } = run.data;
    if (metrics.length === 0) return <Typography sx={hintSx}>This widget isn&apos;t open to your role.</Typography>;
    const shown = run.data.month;
    const set = metrics.flatMap((metric, index) => (metric.goal === null ? [] : [{ metric, index, cell: { goal: metric.goal, actual: metric.actual } }]));
    // Nothing to keep pace with once the month is over.
    const pace = shown.day < shown.days ? shown.day / shown.days : null;
    const one = people.length === 1 && more === 0 ? people[0] : null;
    return (
        // Dimmed while another person or month is being read: what shows is still the last pick's.
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, flex: 1, minWidth: 0, opacity: run.isPlaceholderData ? 0.55 : 1, transition: 'opacity 0.2s ease', ...chartMotionSx(motion) }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.75, minWidth: 0 }}>
                <Typography sx={{ ...hintSx, fontSize: '0.74rem', fontWeight: 600, minWidth: 0, overflowWrap: 'anywhere' }}>
                    {monthCaption(shown)}
                    {one && one.username.toLowerCase() !== user?.username.toLowerCase() && ` · ${one.name}`}
                </Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                    <ToggleButtonGroup exclusive size="small" value={month} onChange={(_e, next: Month | null) => next && setMonth(next)} aria-label="Month the goals are for">
                        {MONTHS.map((option) => (
                            <ToggleButton key={option.value} value={option.value} sx={toggleSx}>
                                {option.label}
                            </ToggleButton>
                        ))}
                    </ToggleButtonGroup>
                    {canSet && (
                        <Button size="small" variant="outlined" startIcon={<FlagOutlinedIcon sx={{ fontSize: 16 }} />} onClick={() => setSetting(true)} sx={{ ...secondaryButtonSx, minHeight: 32, py: 0, fontSize: '0.74rem' }}>
                            Set goals
                        </Button>
                    )}
                </Box>
            </Box>

            {set.length === 0 ? (
                <WidgetEmpty Icon={FlagOutlinedIcon} text={canSet ? `No goals for ${monthName(shown.key)} yet. Set goals to follow them here.` : `No goals for ${monthName(shown.key)} yet. Your manager sets them.`} />
            ) : (
                <>
                    <Box role="list" aria-label={`Goals of ${monthName(shown.key)}`} sx={{ display: 'grid', gridTemplateColumns: `repeat(${set.length}, minmax(0, 1fr))`, columnGap: 1, minWidth: 0 }}>
                        {set.map(({ metric, cell }) => (
                            <GoalFigure key={metric.key} metric={metric} cell={cell} pace={pace} />
                        ))}
                    </Box>
                    {!one && (
                        <Box role="list" aria-label="Goals by person" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, pt: 1.5, borderTop: '1px solid var(--mui-palette-border-light)', minWidth: 0 }}>
                            {people.map((person) => (
                                <PersonRow key={person.username} person={person} metrics={set} />
                            ))}
                            {more > 0 && (
                                <Typography sx={{ ...hintSx, fontSize: '0.74rem' }}>
                                    and {fmtCount(more)} more {more === 1 ? 'person' : 'people'}
                                </Typography>
                            )}
                        </Box>
                    )}
                </>
            )}
            {setting && <SetGoalsDialog onClose={() => setSetting(false)} />}
        </Box>
    );
}

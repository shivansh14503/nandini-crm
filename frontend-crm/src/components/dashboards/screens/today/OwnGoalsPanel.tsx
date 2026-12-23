'use client';

import { Box } from '@mui/material';
import type { GoalKey, RecordSetKey, TodayScreenDto } from '@/types/dashboardScreens.types';
import { Card } from '../../kit/Card';
import { dash, focusRing, HOVER, plainButton, tint, type, type Sx } from '../../kit/dash';
import { Figure } from '../../kit/Figure';
import { exactFigure, monthOf, monthTitle } from '../../kit/numbers';
import { GoalBar } from '../../kit/Tiles';
import { useDesk } from '../../records/desk';

const SETS: Readonly<Record<GoalKey, RecordSetKey>> = { won: 'won', leads: 'leads', activities: 'activities-done' };

/** The viewer's own goals of this month, each with what is left to do. A press lists what counts: also what was finished ahead of its day. */
export function OwnGoalsPanel({ data, stale, sx }: { data: Pick<TodayScreenDto, 'goals' | 'day'>; stale: boolean; sx?: Sx }) {
    const desk = useDesk();
    const { goals, day } = data;
    if (!goals.length) return null;
    const month = monthTitle(day).split(' ')[0];
    return (
        <Card title="My goals" figure={month} stale={stale} sx={sx}>
            <Box component="ul" sx={{ m: 0, mx: '-10px', p: 0, listStyle: 'none', display: 'grid', gap: '4px' }}>
                {goals.map((goal) => (
                    <Box component="li" key={goal.key}>
                        <Box
                            component="button"
                            type="button"
                            disabled={goal.actual === 0}
                            onClick={() => desk.show({ title: goal.label, set: SETS[goal.key], days: { ...monthOf(day), label: month } })}
                            aria-label={`${goal.label}: ${exactFigure(goal.actual, goal.money)} of ${exactFigure(goal.target, goal.money)}`}
                            sx={{ ...plainButton, width: '100%', px: '10px', py: '8px', borderRadius: '10px', transition: `background-color ${HOVER}`, '&:disabled': { cursor: 'default' }, '&:not(:disabled):hover': { backgroundColor: tint(dash.accent, 6) }, ...focusRing }}
                        >
                            <Box component="span" sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1, mb: '4px' }}>
                                <Box component="span" sx={type.label}>
                                    {goal.label}
                                </Box>
                                <Figure value={goal.actual} money={goal.money} sx={{ fontSize: '1.0625rem', fontWeight: 600, letterSpacing: '-0.02em', color: dash.ink }} />
                            </Box>
                            <GoalBar goal={goal} money={goal.money} hue={goal.money ? 'money' : 'accent'} height={20} />
                        </Box>
                    </Box>
                ))}
            </Box>
        </Card>
    );
}

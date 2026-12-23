'use client';

import { useState } from 'react';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import { Box } from '@mui/material';
import type { GoalKey, RecordSetKey, TeamCellDto, TeamRowDto, TeamScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { dash, ellipsis, HOVER, plainButton, pressedSx, tint, tnum, type } from '../../kit/dash';
import { Figure } from '../../kit/Figure';
import { exactFigure, monthTitle, plural, shareText } from '../../kit/numbers';
import { EmptyNote } from '../../kit/States';
import { GoalBar, isBehind } from '../../kit/Tiles';
import { useDesk } from '../../records/desk';
import { OwnerMark } from '../../records/RecordRows';
import { SetGoals } from '../../screens/team/SetGoals';
import { factOf, spanOf } from '../../screens/team/teamFigures';
import { FactMark, TEAM_FLAGS, tonedSx } from '../../screens/team/TeamMarks';
import { MoreRows, useRowLimit } from './MoreRows';
import { columnsSx, Wide } from './reportForm';
import { WidgetFrame } from './WidgetFrame';

const GOALS: readonly { key: GoalKey; label: string; word: string; set: RecordSetKey; money: boolean }[] = [
    { key: 'won', label: 'Won', word: 'Won', set: 'won', money: true },
    { key: 'leads', label: 'New leads', word: 'Leads', set: 'leads', money: false },
    { key: 'activities', label: 'Activities done', word: 'Done', set: 'activities-done', money: false },
];

/** People before "Show all". */
const LIMIT = 5;

/** How far under an even pace somebody is, as a part of the goal: 0 while they aren't behind. */
const gapOf = (cell: TeamCellDto | null) => (cell?.target && isBehind({ target: cell.target, actual: cell.value, expected: cell.expected ?? 0 }) ? ((cell.expected ?? 0) - cell.value) / cell.target : 0);
const worstGap = (row: TeamRowDto) => Math.max(...GOALS.map(({ key }) => gapOf(row[key])));
const reached = (cell: TeamCellDto | null) => (cell?.target ? cell.value / cell.target : 0);

/**
 * The team's goals of this month, each with what is left to do, counted from the people who have one. Under them who is
 * behind on theirs, the furthest first; or, once a goal is pressed, everyone who shares it.
 */
export function TeamGoals({ title, data, stale, href }: { title: string; data: TeamScreenDto; stale: boolean; href: string }) {
    useDisplayFormats();
    const desk = useDesk();
    const [picked, setPicked] = useState<GoalKey | null>(null);
    const { goals, people, behind, withGoal, day } = data;
    const span = spanOf(data);
    const set = GOALS.flatMap((goal) => (goals[goal.key] ? [{ ...goal, goal: goals[goal.key]! }] : []));
    // Among other people nobody may have it.
    const one = set.find(({ key }) => key === picked);
    // One person's goals say it themselves.
    const shared = set.length > 0 && people.length > 1 && withGoal > 0;
    const rows = one ? people.filter((row) => row[one.key]?.target).sort((a, b) => reached(a[one.key]) - reached(b[one.key])) : people.filter(({ flags }) => flags.includes('behind')).sort((a, b) => worstGap(b) - worstGap(a));
    const [shown, more] = useRowLimit(rows, LIMIT);
    return (
        <WidgetFrame title={title} href={href} figure={monthTitle(day).split(' ')[0]} aside={<SetGoals />} stale={stale}>
            {!set.length ? (
                <EmptyNote Icon={FlagOutlinedIcon} title="No goals this month" />
            ) : (
                <Box component="ul" aria-label="Goals" sx={{ m: 0, mx: '-10px', p: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '4px 16px' }}>
                    {set.map(({ key, label, set: records, money, goal }) => (
                        <Box component="li" key={key}>
                            <Box
                                component="button"
                                type="button"
                                aria-pressed={shared ? key === one?.key : undefined}
                                disabled={!shared && goal.actual === 0}
                                onClick={() => (shared ? setPicked(key === one?.key ? null : key) : desk.show({ title: label, set: records, span }))}
                                aria-label={`${label}: ${exactFigure(goal.actual, money)} of ${exactFigure(goal.target, money)}`}
                                sx={{
                                    ...plainButton,
                                    width: '100%',
                                    px: '10px',
                                    py: '8px',
                                    borderRadius: '10px',
                                    transition: `background-color ${HOVER}`,
                                    '&:disabled': { cursor: 'default' },
                                    ...(key === one?.key ? pressedSx(money ? 'money' : 'accent') : { '&:not(:disabled):hover': { backgroundColor: tint(dash.accent, 6) } }),
                                }}
                            >
                                <Box component="span" data-tip={`${exactFigure(goal.actual, money)} of ${exactFigure(goal.target, money)}\n${span}\n${plural(goal.people, 'person', 'people')} with this goal`} sx={{ display: 'flex', alignItems: 'baseline', gap: '5px', mb: '4px' }}>
                                    <Box component="span" sx={{ ...type.label, ...ellipsis, flex: 1 }}>
                                        {label}
                                    </Box>
                                    <Figure value={goal.actual} money={money} sx={{ fontSize: '1.0625rem', fontWeight: 600, letterSpacing: '-0.02em', color: dash.ink }} />
                                    <Box component="span" sx={{ ...type.small, whiteSpace: 'nowrap' }}>
                                        of <Figure value={goal.target} money={money} />
                                    </Box>
                                </Box>
                                <GoalBar goal={goal} money={money} hue={money ? 'money' : 'accent'} height={20} />
                            </Box>
                        </Box>
                    ))}
                </Box>
            )}
            {shared && (
                <Box sx={{ mt: '12px', pt: '12px', borderTop: `1px solid ${dash.line}` }}>
                    <Box data-tip={one ? undefined : TEAM_FLAGS.behind.rule} aria-live="polite" sx={{ display: 'inline-flex', gap: '8px', ...type.label, fontWeight: 600, mb: '4px' }}>
                        {one ? one.label : behind ? 'Behind' : 'All on pace'}
                        <Box component="span" sx={{ fontWeight: 400, color: dash.muted, ...tnum }}>
                            {one ? plural(rows.length, 'person', 'people') : behind ? `${fmtCount(behind)} of ${fmtCount(withGoal)}` : fmtCount(withGoal)}
                        </Box>
                    </Box>
                    <Wide>
                        <Box component="ul" aria-label={one ? one.label : 'Behind'} sx={{ m: 0, p: 0, listStyle: 'none', ...columnsSx }}>
                            {shown.map((row) => (
                                <Box component="li" key={row.person.username} sx={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: 40 }}>
                                    <OwnerMark person={row.person} size={26} />
                                    <Box component="span" sx={{ flex: 1, ...type.body, ...ellipsis }}>
                                        {row.person.name}
                                    </Box>
                                    <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '4px' }}>
                                        {one ? <Reached row={row} goal={one.key} data={data} /> : GOALS.map(({ key, word }) => gapOf(row[key]) > 0 && <Behind key={key} row={row} goal={key} word={word} data={data} />)}
                                    </Box>
                                </Box>
                            ))}
                        </Box>
                    </Wide>
                    <MoreRows {...more} href={href} />
                </Box>
            )}
        </WidgetFrame>
    );
}

interface MarkProps {
    row: TeamRowDto;
    goal: GoalKey;
    data: TeamScreenDto;
}

/** A goal somebody is behind on, and how much of it is reached. */
function Behind({ row, goal, word, data }: MarkProps & { word: string }) {
    const fact = factOf(row, goal, data);
    if (!fact?.target) return null;
    return (
        <FactMark fact={fact} sx={{ height: 24, px: '8px', fontSize: '0.75rem', gap: '5px', ...tonedSx('warn') }}>
            {word} {shareText(fact.value, fact.target)}
        </FactMark>
    );
}

/** What somebody reached of the goal, as a figure and a share. */
function Reached({ row, goal, data }: MarkProps) {
    const fact = factOf(row, goal, data);
    if (!fact?.target) return null;
    return (
        <FactMark fact={fact} sx={{ height: 28, px: '8px', mr: '-8px', gap: '8px', ...type.body }}>
            <Figure value={fact.value} money={fact.money} sx={{ fontWeight: 500 }} />
            <Box component="span" sx={{ width: 42, textAlign: 'right', fontSize: '0.8125rem', ...(fact.tone === 'warn' ? { color: dash.warnText, fontWeight: 600 } : { color: dash.muted }) }}>
                {shareText(fact.value, fact.target)}
            </Box>
        </FactMark>
    );
}

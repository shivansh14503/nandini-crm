'use client';

import { useState } from 'react';
import Link from 'next/link';
import AssignmentLateOutlinedIcon from '@mui/icons-material/AssignmentLateOutlined';
import EmojiEventsOutlinedIcon from '@mui/icons-material/EmojiEventsOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import { Box, Button } from '@mui/material';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { usePermissions } from '@/hooks/usePermissions';
import type { TeamFlag, TeamScreenDto } from '@/types/dashboardScreens.types';
import { useDisplayFormats } from '@/utils/formats';
import { staleSx, type Sx } from '../../kit/dash';
import { Delta } from '../../kit/Delta';
import { TileRow } from '../../kit/Layout';
import { plural } from '../../kit/numbers';
import { EmptyNote } from '../../kit/States';
import { GoalBar, StatTile, type StatTileProps } from '../../kit/Tiles';
import { useDesk } from '../../records/desk';
import { ScreenGate, type ScreenProps } from '../ScreenGate';
import { againstOf, COLUMN_FACES, spanOf, type TeamColumn } from './teamFigures';
import { TeamGhost } from './TeamGhost';
import { TEAM_FLAGS } from './TeamMarks';
import { TeamTablePanel } from './TeamTablePanel';

/**
 * Team: who is ahead, and who needs help?
 *
 * Layout: a leaderboard crossed with a heatmap. The team's own figures over the period, and under them everyone's side by
 * side with their last working days.
 */
export function TeamScreen({ filters }: ScreenProps) {
    return (
        <ScreenGate screen="team" input={filters} ghost={<TeamGhost />} empty={<NoTeam />}>
            {(data, stale) => <Team data={data} stale={stale} />}
        </ScreenGate>
    );
}

/** How many deals were won is in the tooltip of what they brought in. */
const COLUMNS: readonly TeamColumn[] = ['won', 'leads', 'activities', 'days', 'overdue', 'openDeals', 'tickets'];

function Team({ data, stale }: { data: TeamScreenDto; stale: boolean }) {
    const [picked, setPicked] = useState<TeamFlag | null>(null);
    // Nobody may have that problem any more.
    const flag = picked && data.people.some(({ flags }) => flags.includes(picked)) ? picked : null;
    return (
        <>
            <TeamTiles data={data} stale={stale} flag={flag} onFlag={setPicked} />
            <TeamTablePanel data={data} stale={stale} title="People" columns={COLUMNS} flag={flag} onFlag={setPicked} docked />
        </>
    );
}

/** What is left and what is reached stay on one line each on the narrowest phones. */
const GOAL_LINE: Sx = { '& > span': { flexWrap: 'wrap', columnGap: '4px', whiteSpace: 'nowrap' } };

interface TeamTilesProps {
    data: TeamScreenDto;
    stale: boolean;
    flag: TeamFlag | null;
    onFlag: (flag: TeamFlag | null) => void;
}

/** What the team brought in, against the days before and its goals, what is overdue, and how many are behind. */
function TeamTiles({ data, stale, flag, onFlag }: TeamTilesProps) {
    useDisplayFormats();
    const desk = useDesk();
    const { won, activities, overdue, goals, withGoal, behind, people } = data;
    const span = spanOf(data);
    const against = againstOf(data);
    const many = people.filter(({ flags }) => flags.includes('overdue')).length;
    // The team's own figures count more than the people below them do.
    const tipOf = (column: 'won' | 'activities' | 'overdue') => `${COLUMN_FACES[column].tip}${data.narrowed ? '' : '\nGroup logins and unassigned records included'}`;
    const tiles: StatTileProps[] = [
        ...(won
            ? [
                  {
                      label: 'Won',
                      Icon: EmojiEventsOutlinedIcon,
                      value: won.value,
                      money: true,
                      note: <Delta value={won.value} previous={won.previous} money against={against} />,
                      tip: tipOf('won'),
                      onPress: won.value ? () => desk.show({ title: 'Won', set: 'won', span }) : undefined,
                      children: goals.won && <GoalBar goal={goals.won} money hue="money" height={17} sx={GOAL_LINE} />,
                  },
              ]
            : []),
        ...(activities
            ? [
                  {
                      label: 'Activities done',
                      Icon: TaskAltIcon,
                      value: activities.value,
                      note: <Delta value={activities.value} previous={activities.previous} more="neutral" against={against} />,
                      tip: tipOf('activities'),
                      onPress: activities.value ? () => desk.show({ title: 'Activities done', set: 'activities-done', span }) : undefined,
                      children: goals.activities && <GoalBar goal={goals.activities} height={17} sx={GOAL_LINE} />,
                  },
              ]
            : []),
        ...(overdue === null
            ? []
            : [
                  {
                      label: 'Overdue',
                      Icon: AssignmentLateOutlinedIcon,
                      value: overdue,
                      tone: overdue ? ('bad' as const) : undefined,
                      note: !overdue ? 'none late' : people.length < 2 ? undefined : many ? `${plural(many, 'person has', 'people have')} 5+` : 'under 5 each',
                      tip: tipOf('overdue'),
                      onPress: overdue ? () => desk.show({ title: 'Overdue', set: 'overdue-work' }) : undefined,
                  },
              ]),
        // One person's goals say it themselves, and there is nobody to narrow the table to.
        ...(withGoal > 0 && people.length > 1
            ? [
                  {
                      label: 'Behind goal',
                      Icon: TEAM_FLAGS.behind.Icon,
                      value: `${behind} / ${withGoal}`,
                      tone: behind ? ('warn' as const) : undefined,
                      note: behind ? 'people with a goal' : 'all on pace',
                      tip: TEAM_FLAGS.behind.rule,
                      ...(behind ? { pressed: flag === 'behind', onPress: () => onFlag(flag === 'behind' ? null : 'behind') } : {}),
                  },
              ]
            : []),
    ];
    return (
        <Box sx={staleSx(stale)}>
            <TileRow count={tiles.length} label="The team">
                {tiles.map((tile) => (
                    <StatTile key={tile.label} {...tile} />
                ))}
            </TileRow>
        </Box>
    );
}

function NoTeam() {
    const { can } = usePermissions();
    return (
        <EmptyNote Icon={GroupsOutlinedIcon} title="How everyone is doing, side by side">
            {can('activities', 'create') && (
                <Button component={Link} href={ROUTES.CALENDAR} variant="contained" sx={{ ...primaryButtonSx, minHeight: 36 }}>
                    Open the calendar
                </Button>
            )}
        </EmptyNote>
    );
}

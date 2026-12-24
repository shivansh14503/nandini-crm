'use client';

import AssignmentLateOutlinedIcon from '@mui/icons-material/AssignmentLateOutlined';
import EmojiEventsOutlinedIcon from '@mui/icons-material/EmojiEventsOutlined';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import type { TeamFlag, TeamScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import type { Sx } from '../../kit/dash';
import { Delta } from '../../kit/Delta';
import { TileRow } from '../../kit/Layout';
import { plural } from '../../kit/numbers';
import { GoalBar, StatTile, type StatTileProps } from '../../kit/Tiles';
import { useDesk } from '../../records/desk';
import { againstOf, COLUMN_FACES, isOver, openTeamTiles, spanOf, type TeamTile } from './teamFigures';
import { flagFace } from './TeamMarks';

/** What is left and what is reached stay on one line each on the narrowest phones. */
const GOAL_LINE: Sx = { '& > span': { flexWrap: 'wrap', columnGap: '4px', whiteSpace: 'nowrap' } };

export interface TeamTilesProps {
    data: TeamScreenDto;
    stale: boolean;
    title: string;
    /** Which figures, in order. */
    tiles: readonly TeamTile[];
    /** The problem the table is narrowed to; null = everyone. */
    flag: TeamFlag | null;
    /** Left out where there is no table to narrow. */
    onFlag?: (flag: TeamFlag | null) => void;
}

/** What the team brought in, against the days before and its goals, what is overdue, and how many are behind. */
export function TeamTiles({ data, stale, title, tiles, flag, onFlag }: TeamTilesProps) {
    const desk = useDesk();
    const { won, activities, overdue, goals, withGoal, behind, people } = data;
    const span = spanOf(data);
    const against = againstOf(data);
    const late = flagFace('behind', isOver(data));
    const many = people.filter(({ flags }) => flags.includes('overdue')).length;
    // The team's own figures count more than the people below them do.
    const tipOf = (column: 'won' | 'activities' | 'overdue') => `${COLUMN_FACES[column].tip}${data.narrowed ? '' : '\nGroup logins and unassigned records included'}`;
    const faces: Readonly<Record<TeamTile, StatTileProps>> = {
        won: {
            label: 'Won',
            Icon: EmojiEventsOutlinedIcon,
            value: won?.value ?? 0,
            money: true,
            note: <Delta value={won?.value ?? 0} previous={won?.previous ?? null} money against={against} />,
            tip: tipOf('won'),
            onPress: won?.value ? () => desk.show({ title: 'Won', set: 'won', span }) : undefined,
            children: goals.won && <GoalBar goal={goals.won} money hue="money" height={17} sx={GOAL_LINE} />,
        },
        activities: {
            label: 'Activities done',
            Icon: TaskAltIcon,
            value: activities?.value ?? 0,
            note: <Delta value={activities?.value ?? 0} previous={activities?.previous ?? null} more="neutral" against={against} />,
            tip: tipOf('activities'),
            onPress: activities?.value ? () => desk.show({ title: 'Activities done', set: 'activities-done', span }) : undefined,
            children: goals.activities && <GoalBar goal={goals.activities} height={17} sx={GOAL_LINE} />,
        },
        overdue: {
            label: 'Overdue',
            Icon: AssignmentLateOutlinedIcon,
            value: overdue ?? 0,
            tone: overdue ? 'bad' : undefined,
            note: !overdue ? 'none late' : people.length < 2 ? undefined : many ? `${plural(many, 'person has', 'people have')} 5+` : 'under 5 each',
            tip: tipOf('overdue'),
            onPress: overdue ? () => desk.show({ title: 'Overdue', set: 'overdue-work' }) : undefined,
        },
        behind: {
            label: `${late.label} goal`,
            Icon: late.Icon,
            value: `${fmtCount(behind)} / ${fmtCount(withGoal)}`,
            tone: behind ? 'warn' : undefined,
            note: behind ? 'people with a goal' : isOver(data) ? 'none missed' : 'all on pace',
            tip: late.rule,
            ...(behind && onFlag ? { pressed: flag === 'behind', onPress: () => onFlag(flag === 'behind' ? null : 'behind') } : {}),
        },
    };
    return (
        <TileRow title={title} stale={stale}>
            {openTeamTiles(data, tiles).map((tile) => (
                <StatTile key={tile} {...faces[tile]} />
            ))}
        </TileRow>
    );
}

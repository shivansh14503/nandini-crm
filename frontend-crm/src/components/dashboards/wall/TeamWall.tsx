'use client';

import type { FigureDto, GoalKey, TeamScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { Bullet } from '../kit/Bullet';
import { LegendItem, Swatch } from '../kit/Card';
import { dash, hatch, type Hue } from '../kit/dash';
import { Figure } from '../kit/Figure';
import { plural } from '../kit/numbers';
import { gapOf, goalOf, isOver } from '../screens/team/teamFigures';
import { flagFace } from '../screens/team/TeamMarks';
import { heightFor, WallBody, type WallPanel } from './WallBody';
import { goalFoot, QUIET_BAR, shareFoot, WallChange, type WallTile } from './WallNumbers';
import { ROW, WallRows, type WallRow } from './WallRows';
import { useWallSize } from './wallSize';
import { againstText, wasText } from './wallWords';

const FACES: Readonly<Record<GoalKey, { label: string; money: boolean; hue: Hue }>> = {
    won: { label: 'Won', money: true, hue: 'money' },
    leads: { label: 'New leads', money: false, hue: 'accent' },
    activities: { label: 'Activities done', money: false, hue: 'accent' },
};
/** What the wall is about, by what the viewer's role lists. */
const LEADS = ['won', 'leads', 'activities'] as const;
/** People on the leaderboard, and how many of them stand one under the other before a second column begins. */
const TOP = 10;
const COLUMN = 5;

/**
 * The team on a wall: who is ahead, and who needs help? What the team won and how far that is into its goal, what it did,
 * and as the one number that is coloured what it left undone. Below, the leaderboard against each one's goal.
 */
export function TeamWall({ data, stale }: { data: TeamScreenDto; stale: boolean }) {
    const { goals, overdue, withGoal, behind, people, period, day } = data;
    const against = againstText(period, day);
    const { form } = useWallSize();
    const first = LEADS.find((key) => data[key]);
    const figure = (key: GoalKey, { value, previous }: FigureDto): WallTile => {
        const { label, money, hue } = FACES[key];
        const goal = goals[key];
        return {
            key,
            label,
            value,
            money,
            big: key === first,
            note: <WallChange value={value} previous={previous} money={money} against={key === first ? against : undefined} />,
            said: wasText(previous, money, against),
            foot: goal && goalFoot(goal, money, hue),
        };
    };
    // New leads stand in while nobody has a goal to be behind on.
    const shown = LEADS.filter((key) => key === first || key === 'activities' || (key === 'leads' && withGoal === 0));
    const tiles: WallTile[] = shown.flatMap((key) => (data[key] ? [figure(key, data[key])] : []));
    if (overdue !== null) {
        // Who has too much of it, by the rule of the Team screen.
        const many = people.filter(({ flags }) => flags.includes('overdue')).length;
        const note = !overdue ? 'none late' : people.length < 2 ? undefined : many ? `${plural(many, 'person has', 'people have')} 5+` : 'under 5 each';
        tiles.push({ key: 'overdue', label: 'Overdue', value: overdue, tone: overdue ? 'bad' : undefined, note, said: note });
    }
    // One person's goals say it themselves.
    if (withGoal > 0 && people.length > 1) {
        const worst = behind > 0 && !overdue;
        const note = `of ${fmtCount(withGoal)} with a goal`;
        tiles.push({ key: 'behind', label: `${flagFace('behind', isOver(data)).label} goal`, value: behind, tone: worst ? 'warn' : undefined, note, said: note, foot: shareFoot(behind, withGoal, worst ? hatch(dash.warn) : QUIET_BAR) });
    }
    return <WallBody tiles={tiles} panels={leaderboard(data, form === 'wide')} stale={stale} />;
}

/** Up to ten people by what they brought in, each against their own goal and all on one scale. */
function leaderboard(data: TeamScreenDto, wide: boolean): WallPanel[] {
    const { people } = data;
    const over = isOver(data);
    // While nobody has won anything yet, by the next thing somebody did.
    const by = LEADS.find((key) => people.some((row) => (row[key]?.value ?? 0) > 0));
    if (!by) return [];
    const { label, money, hue } = FACES[by];
    const listed = people
        .flatMap(({ person, [by]: cell }) => (cell && (cell.value > 0 || cell.target !== null) ? [{ person, cell }] : []))
        .sort((a, b) => b.cell.value - a.cell.value)
        .slice(0, TOP);
    const goals = listed.map(({ cell }) => goalOf(cell));
    const late = listed.map(({ cell }) => gapOf(cell) > 0);
    const max = Math.max(...listed.map(({ cell }, i) => Math.max(cell.value, goals[i]?.mark ?? 0)));
    const rows = listed.map(({ person, cell: { value } }, i): WallRow => ({ key: person.username, person, title: person.name, figure: <Figure value={value} money={money} />, bar: <Bullet value={value} target={goals[i]?.mark ?? null} expected={goals[i]?.pace} max={max} behind={late[i]} hue={hue} height={12} /> }));
    const title = `${label} by person`;
    return [
        {
            key: 'leaderboard',
            title,
            legend: listed.some(({ cell }) => cell.target !== null) && (
                <>
                    <LegendItem mark={<Swatch sx={{ width: 2, height: 12, borderRadius: 0, backgroundColor: dash.ink }} />}>Goal</LegendItem>
                    {/* The track is that grey twice up to where an even pace would be: once the period is over, that is the goal. */}
                    {!over && <LegendItem mark={<Swatch sx={{ background: `linear-gradient(${dash.track}, ${dash.track}), ${dash.track}` }} />}>Pace</LegendItem>}
                    {late.includes(true) && <LegendItem mark={<Swatch sx={{ background: hatch(dash.warn) }} />}>{flagFace('behind', over).label}</LegendItem>}
                </>
            ),
            share: 1,
            least: heightFor(rows.length, ROW),
            draw: (height) => <WallRows label={title} rows={rows} height={height} columns={wide && rows.length > COLUMN ? 2 : 1} ranked />,
        },
    ];
}

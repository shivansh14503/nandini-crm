'use client';

import { Box } from '@mui/material';
import { AppToast } from '@/components/common/AppToast';
import { dash, staleSx, surface, type } from '@/components/dashboards/kit/dash';
import { plural } from '@/components/dashboards/kit/numbers';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useRemindPerson } from '@/hooks/queries/usePulse';
import type { PulseFigure, PulseGoalFigure, PulseGoalKey, PulsePersonDay } from '@/types/pulseScreens.types';
import { fmtShortDay } from '@/utils/formats';
import { DueTile } from '../kit/DueTile';
import { FigureTile, figureTilesSx } from '../kit/FigureTile';
import { GOAL_COUNTS, GOAL_LABELS } from '../kit/goals';
import { DayFeed } from './DayFeed';
import { DaySignedInAs } from './DaySignedInAs';
import { DayTasks } from './DayTasks';
import { WhereTimeWent, LastDays } from './DayTime';
import { DayGraph } from './DayGraph';
import { DaysGraph, type DaysGraphProps } from './DaysGraph';

/** An average: whole numbers from ten up, a digit after the point below. */
const averageText = (value: number) => String(value >= 10 ? Math.round(value) : Math.round(value * 10) / 10);

export interface PersonDayProps {
    data: PulsePersonDay;
    /** Other days are being read. */
    stale: boolean;
    /** Where one of several days opens. */
    openDay: DaysGraphProps['open'];
    /** The query of the Pulse screen it was opened from. */
    back?: string | null;
    /** One's own day, in My Profile: nobody to remind. */
    own?: boolean;
}

/**
 * What one person did on a day (CRM-689): what they got done beside their usual, the day along its hours, and what is left
 * of it. Or on several (CRM-725): the same added up, and each day along its hours.
 */
export function PersonDay({ data, stale, openDay, back = null, own = false }: PersonDayProps) {
    const { person, period, today, detailsFrom, calls, meetings, followUps, emails, changes, recordsOpened, due, tasks, rows, modules, records, days, activeSeconds } = data;
    const remind = useRemindPerson();
    const single = period.from === period.to;
    const isToday = single && period.to === today;
    const workdays = rows.filter((row) => row.workday).length || rows.length;
    /** What a number is compared with, short on the tile and in full in its tooltip. */
    const compared = ({ value, usual }: PulseFigure): { note: string; tip: string } => {
        if (!single) return workdays > 1 ? { note: `${averageText(value / workdays)} a day`, tip: `About ${averageText(value / workdays)} a day over ${plural(workdays, 'working day')}` } : { note: '', tip: '' };
        return usual === null ? { note: '', tip: '' } : { note: `usual ${usual}`, tip: `Usual: ${usual}, the average of the working days before${isToday ? ', up to this time of day' : ''}` };
    };
    // With a goal the tile is about that; what it is compared with goes into its tooltip.
    const tile = (label: string, one: PulseFigure, counts: string, goal: number | null = null) => {
        const { note, tip } = compared(one);
        const { value } = one;
        return <FigureTile label={label} value={value} {...(goal === null ? { note } : { note: `goal ${goal}`, reached: value / goal })} tip={[counts, goal === null ? '' : `Goal: ${goal}${single ? '' : ', the days’ goals added up'}`, tip].filter(Boolean).join('\n')} />;
    };
    const goalTile = (key: PulseGoalKey, one: PulseGoalFigure) => tile(GOAL_LABELS[key], one, GOAL_COUNTS[key], one.goal);
    return (
        <>
            <Box sx={{ ...surface, display: 'flex', flexWrap: 'wrap', overflow: 'hidden', ...staleSx(stale) }}>
                <Box sx={{ flex: '5 1 480px', minWidth: 0, ...figureTilesSx }}>
                    {calls && goalTile('calls', calls)}
                    {meetings && goalTile('meetings', meetings)}
                    {goalTile('followUps', followUps)}
                    {tile('Emails sent', emails, 'Emails sent from the CRM and from the connected mailbox')}
                    {tile('Changes made', changes, `Records created, edited or moved to another stage\n${plural(recordsOpened, 'record')} opened`)}
                </Box>
                <DueTile due={due} when={isToday ? 'today' : single ? 'day' : 'days'} sx={{ borderTop: { xs: `1px solid ${dash.line}`, lg: 0 } }} />
            </Box>
            {!single ? (
                <DaysGraph key={`${period.from}${period.to}`} data={data} stale={stale} open={openDay} />
            ) : period.to < detailsFrom ? (
                <Box sx={{ ...surface, p: '14px 18px', ...type.label }}>The details of days before {fmtShortDay(detailsFrom, { weekday: true })} are deleted. Only the totals are left.</Box>
            ) : (
                <DayGraph key={period.to} data={data} stale={stale} />
            )}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: { xs: '12px', md: '14px' } }}>
                <Box sx={{ flex: '999 1 560px', minWidth: 0, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: { xs: '12px', md: '14px' } }}>
                    {data.signedInAs.length > 0 && <DaySignedInAs data={data} own={own} back={back} stale={stale} />}
                    <DayFeed key={`${period.from}${period.to}`} data={data} own={own} stale={stale} />
                </Box>
                <Box sx={{ flex: '1 1 380px', minWidth: 0, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: { xs: '12px', md: '14px' } }}>
                    {isToday && (
                        <DayTasks
                            tasks={tasks}
                            today={today}
                            stale={stale}
                            remind={own ? null : { name: person.name, sending: remind.isPending ? (remind.variables.record?.id ?? null) : null, onRemind: (record) => remind.mutate({ username: person.username, record }) }}
                        />
                    )}
                    <WhereTimeWent modules={modules} records={records} activeSeconds={activeSeconds.value} stale={stale} />
                    {single && <LastDays days={days} today={today} stale={stale} />}
                </Box>
            </Box>
            <AppToast open={remind.isError} severity="error" message={errorMessage(remind.error, 'Couldn’t send the reminder.')} onClose={remind.reset} />
        </>
    );
}

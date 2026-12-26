'use client';

import { Box } from '@mui/material';
import { AppToast } from '@/components/common/AppToast';
import { dash, staleSx, surface, type } from '@/components/dashboards/kit/dash';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useRemindPerson } from '@/hooks/queries/usePulse';
import type { PulseFigure, PulseGoalFigure, PulseGoalKey, PulsePersonDay } from '@/types/pulseScreens.types';
import { fmtShortDay } from '@/utils/formats';
import { DueTile } from '../kit/DueTile';
import { FigureTile, figureTilesSx } from '../kit/FigureTile';
import { GOAL_LABELS } from '../kit/goals';
import { DayFeed } from './DayFeed';
import { DayTasks } from './DayTasks';
import { WhereTimeWent, LastDays } from './DayTime';
import { DayTimeline } from './DayTimeline';

export interface PersonDayProps {
    data: PulsePersonDay;
    /** The day of another date is being read. */
    stale: boolean;
    /** One's own day, in My Profile: nobody to remind. */
    own?: boolean;
}

/** One person's day (CRM-689): what they got done beside their usual, the day along its hours, and what is left of it. */
export function PersonDay({ data, stale, own = false }: PersonDayProps) {
    const { person, day, today, detailsFrom, calls, meetings, followUps, emails, changes, recordsOpened, due, tasks, moments, modules, records, days, activeSeconds } = data;
    const remind = useRemindPerson();
    const isToday = day === today;
    const usual = isToday ? 'Usual by this time of day' : 'Usual on a working day';
    const figure = ({ value, usual: typical }: PulseFigure) => ({ value, note: typical === null ? '' : `usual ${typical}`, tip: usual });
    // With a goal the tile is about that; what is usual goes into its tooltip.
    const goalTile = (key: PulseGoalKey, one: PulseGoalFigure, counts = '') => {
        const { goal, usual: typical, value } = one;
        const lines = goal === null ? [usual] : [`Goal of the day: ${goal}`, ...(typical === null ? [] : [`${usual}: ${typical}`])];
        return <FigureTile label={GOAL_LABELS[key]} {...figure(one)} {...(goal !== null && { note: `of ${goal}`, reached: value / goal })} tip={[...(counts ? [counts] : []), ...lines].join('\n')} />;
    };
    return (
        <>
            <Box sx={{ ...surface, display: 'flex', flexWrap: 'wrap', overflow: 'hidden', ...staleSx(stale) }}>
                <Box sx={{ flex: '5 1 480px', minWidth: 0, ...figureTilesSx }}>
                    {calls && goalTile('calls', calls)}
                    {meetings && goalTile('meetings', meetings, 'Visits too')}
                    {goalTile('followUps', followUps, 'Made on leads and opportunities')}
                    <FigureTile label="Emails" {...figure(emails)} />
                    <FigureTile label="Changes" value={changes.value} note={`${recordsOpened} opened`} tip={`Records changed and opened${changes.usual === null ? '' : `\nUsually ${changes.usual} changes ${isToday ? 'by this time' : 'a day'}`}`} />
                </Box>
                <DueTile due={due} isToday={isToday} sx={{ borderTop: { xs: `1px solid ${dash.line}`, lg: 0 } }} />
            </Box>
            {day < detailsFrom ? (
                <Box sx={{ ...surface, p: '14px 18px', ...type.label }}>The details of days before {fmtShortDay(detailsFrom, { weekday: true })} are deleted. Only the totals are left.</Box>
            ) : (
                <DayTimeline data={data} stale={stale} />
            )}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: { xs: '12px', md: '14px' } }}>
                <Box sx={{ flex: '999 1 560px', minWidth: 0, maxWidth: '100%' }}>
                    <DayFeed key={day} moments={moments} own={own} stale={stale} />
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
                    <LastDays days={days} today={today} stale={stale} />
                </Box>
            </Box>
            <AppToast open={remind.isError} severity="error" message={errorMessage(remind.error, 'Couldn’t send the reminder.')} onClose={remind.reset} />
        </>
    );
}

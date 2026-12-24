'use client';

import { Box } from '@mui/material';
import { AppToast } from '@/components/common/AppToast';
import { dash, staleSx, surface, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useRemindPerson } from '@/hooks/queries/usePulse';
import type { PulseFigure, PulsePersonDay } from '@/types/pulseScreens.types';
import { fmtShortDay } from '@/utils/formats';
import { DueTile } from '../kit/DueTile';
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
    const { person, day, today, detailsFrom, calls, meetings, emails, changes, recordsOpened, due, tasks, moments, modules, records, days, activeSeconds } = data;
    const remind = useRemindPerson();
    const isToday = day === today;
    const usual = isToday ? 'Usual by this time of day' : 'Usual on a working day';
    const figure = ({ value, usual: typical }: PulseFigure) => ({ value, note: typical === null ? '' : `usual ${typical}`, tip: usual });
    return (
        <>
            <Box sx={{ ...surface, display: 'flex', flexWrap: 'wrap', overflow: 'hidden', ...staleSx(stale) }}>
                <Box sx={{ flex: '5 1 480px', minWidth: 0, ...tilesSx }}>
                    {calls && <Tile label="Calls" {...figure(calls)} />}
                    {meetings && <Tile label="Meetings" {...figure(meetings)} tip={`Visits too\n${usual}`} />}
                    <Tile label="Emails" {...figure(emails)} />
                    <Tile label="Changes" value={changes.value} note={`${recordsOpened} opened`} tip={`Records changed and opened${changes.usual === null ? '' : `\nUsually ${changes.usual} changes ${isToday ? 'by this time' : 'a day'}`}`} />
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

/** Two by two on a phone; the lines between them are the ground showing through. */
const tilesSx: Sx = { display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(auto-fit, minmax(110px, 1fr))' }, gap: '1px', backgroundColor: dash.line, borderRight: { lg: `1px solid ${dash.line}` } };

/** A figure of the day, with what it is compared to. */
const Tile = ({ label, value, note, tip }: { label: string; value: number; note: string; tip: string }) => (
    <Box data-tip={tip} sx={{ minWidth: 0, p: { xs: '10px 14px', md: '14px 18px' }, backgroundColor: dash.card }}>
        <Box sx={{ minHeight: 22, ...type.label, whiteSpace: 'nowrap' }}>{label}</Box>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: '8px', mt: '2px' }}>
            <Box component="span" sx={{ ...type.value, fontSize: { xs: '1.375rem', md: '1.75rem' } }}>
                {value}
            </Box>
            <Box component="span" sx={{ fontSize: '0.75rem', color: dash.ink2, whiteSpace: 'nowrap', ...tnum }}>
                {note}
            </Box>
        </Box>
    </Box>
);

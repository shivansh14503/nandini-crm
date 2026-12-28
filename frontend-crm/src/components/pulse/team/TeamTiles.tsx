import { Box } from '@mui/material';
import { dash, staleSx, surface } from '@/components/dashboards/kit/dash';
import { daysText, plural } from '@/components/dashboards/kit/numbers';
import type { PulseTeamWork } from '@/types/pulseScreens.types';
import { FigureTile, figureTilesSx } from '../kit/FigureTile';
import { goalLines } from '../kit/goals';
import { lengthText } from '../kit/time';

/** Under this many the period before, a change in percent says nothing. */
const SMALL = 5;

interface ChangeProps {
    /** How much it changed, as text; null = not worth a percentage. */
    text: string | null;
    /** Up, down, or the same. */
    by: number;
    was: string;
    /** Whether more is better: active time is neither. */
    judged?: boolean;
}

/** How a figure changed against the days before: `▲ 7%, was 264`. */
function Change({ text, by, was, judged = true }: ChangeProps) {
    if (text === null) return <>was {was}</>;
    return (
        <>
            <Box component="span" sx={{ fontWeight: 600, color: by === 0 || !judged ? dash.ink2 : by > 0 ? dash.goodText : dash.badText }}>
                {by === 0 ? 'no change' : `${by > 0 ? '▲' : '▼'} ${text}`}
            </Box>
            {by !== 0 && `, was ${was}`}
        </>
    );
}

const count = (now: number, was: number | null | undefined) => (was === null || was === undefined ? '' : <Change text={was < SMALL ? null : `${Math.round((100 * Math.abs(now - was)) / was)}%`} by={now - was} was={String(was)} />);

/** What everybody got done together, beside the days before. */
export function TeamTiles({ data: { total, before, period, previous, today }, stale }: { data: PulseTeamWork; stale: boolean }) {
    const running = period.to === today ? ', up to this time of day' : '';
    const against = previous ? `\nCompared with ${daysText(previous, today)}${running}` : '';
    const { goals } = total;
    const oneDay = period.from === period.to;
    // Today alone: its work can't be on time or late before the day is over, only done or not yet.
    const soFar = period.from === today ? total.cells[0] : null;
    const minutes = before ? Math.floor(total.activeSeconds / 60) - Math.floor(before.activeSeconds / 60) : 0;
    return (
        <Box sx={{ ...surface, overflow: 'hidden', ...staleSx(stale) }}>
            <Box sx={{ ...figureTilesSx, borderRight: 0 }}>
                {soFar ? (
                    <FigureTile
                        label="Done so far today"
                        value={soFar.total ? `${soFar.onTime} of ${soFar.total}` : '–'}
                        note={soFar.total ? 'The day isn’t over' : 'Nothing is due today'}
                        tip={'Work due today that is done already\nCounted: follow-ups, tasks, calls, meetings and tickets\nHow much was on time shows once the day is over'}
                    />
                ) : (
                    <FigureTile
                        label="Done on time"
                        value={total.onTime === null ? '–' : `${total.onTime}%`}
                        note={total.onTime !== null && before && before.onTime !== null && <Change text={plural(Math.abs(total.onTime - before.onTime), 'point')} by={total.onTime - before.onTime} was={`${before.onTime}%`} />}
                        tip={`Share of the work due before today that was done by its date\nCounted: follow-ups, tasks, calls, meetings and tickets${against}`}
                    />
                )}
                {goals && (
                    <FigureTile
                        label="Daily goals reached"
                        value={`${goals.share}%`}
                        note={before?.goals && <Change text={plural(Math.abs(goals.share - before.goals.share), 'point')} by={goals.share - before.goals.share} was={`${before.goals.share}%`} />}
                        tip={`${goalLines(goals)}\nOn the working days before today${previous ? `\nCompared with ${daysText(previous, today)}` : ''}`}
                    />
                )}
                <FigureTile label="Follow-ups" value={total.followUps} note={count(total.followUps, before?.followUps)} tip={`Follow-ups made on leads and opportunities${against}`} />
                {total.calls !== null && total.meetings !== null && (
                    <FigureTile label="Calls and meetings" value={total.calls + total.meetings} note={count(total.calls + total.meetings, before && (before.calls ?? 0) + (before.meetings ?? 0))} tip={`${total.calls} calls, ${total.meetings} meetings and visits${against}`} />
                )}
                <FigureTile label="Emails sent" value={total.emails} note={count(total.emails, before?.emails)} tip={`Emails sent from the CRM or a connected mailbox${against}`} />
                <FigureTile
                    label={oneDay ? 'Active time a person' : 'Active time a day'}
                    value={lengthText(total.activeSeconds)}
                    note={before && before.activeSeconds > 0 && <Change text={lengthText(Math.abs(minutes) * 60)} by={minutes} was={lengthText(before.activeSeconds)} judged={false} />}
                    tip={`Average time a person used the CRM, ${oneDay ? 'of those who were in it' : 'on the days they were in it'}${against}`}
                />
            </Box>
        </Box>
    );
}

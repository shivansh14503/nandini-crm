import { fakeUtcToInstant } from '../../../utils/zonedTime.js';
import { clockOf, type SlaStamps, type SlaTimer } from '../../sla/sla.core.js';
import type { RecordRowDto } from './screen.types.js';

/** How an open ticket stands, judged here once: a ticket is late at the same moment on every screen and in every list. */

export type TicketTimer = SlaTimer & SlaStamps;

/** What a ticket is judged by. */
export interface TicketTimes {
    /** Its Due Date: a business wall clock stored as if UTC. */
    dueDate: Date;
    /** Its SLA timer; null while no policy covers it. */
    sla: TicketTimer | null;
}

export interface TicketStanding {
    state: 'late' | 'due' | 'paused';
    tone: RecordRowDto['tone'];
    /** The moment it goes by. */
    at: string;
}

/** A ticket is due soon this long before its moment, or from the SLA's own warning point when that comes first. */
const SOON_MS = 24 * 3_600_000;

/** The SLA clock an open ticket waits on: the first answer, then the solution. */
const nextClock = (sla: TicketTimer) =>
    (['response', 'resolve'] as const)
        .map((key) => clockOf(sla, sla, key))
        .flatMap(({ dueAt, warnAt, doneAt }) => (dueAt && !doneAt ? [{ dueAt, warnAt }] : []))
        .at(0);

/**
 * How an open ticket stands at `now` (pure). It goes by the deadline of the SLA clock it waits on, else by its Due Date,
 * and is late once that moment has passed: what counts is how long the customer waits now, so a first answer that came
 * late doesn't keep it late. A stopped clock counts only when it had run out before it was stopped.
 */
export function standingOf({ dueDate, sla }: TicketTimes, now: Date, timeZone: string): TicketStanding {
    const clock = sla ? nextClock(sla) : undefined;
    const stopped = sla?.pausedAt ?? null;
    const moment = clock && (!stopped || stopped > clock.dueAt) ? clock.dueAt : fakeUtcToInstant(dueDate, timeZone);
    const at = moment.toISOString();
    if (moment <= now) return { state: 'late', tone: 'bad', at };
    if (stopped) return { state: 'paused', tone: 'plain', at };
    const warned = Boolean(clock?.warnAt && clock.warnAt <= now);
    return { state: 'due', tone: warned || moment.getTime() - now.getTime() <= SOON_MS ? 'warn' : 'plain', at };
}

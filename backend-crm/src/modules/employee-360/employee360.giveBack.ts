import { randomUUID } from 'node:crypto';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { isRedisReady, redis } from '../../config/redis.js';
import type { HandOver } from '../../generated/prisma/client.js';
import { runWithAuditOrigin } from '../../services/auditContext.js';
import type { AuthUser } from '../../types/user.types.js';
import { fromDateOnly, toDateOnly } from '../../utils/mappers.js';
import { addDays } from '../../utils/zonedTime.js';
import { SYSTEM_USER } from '../audit/auditUsers.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { addBusinessDays, type BusinessCalendar } from '../business-hours/businessTime.js';
import { clockAt } from '../dashboards/screens/screen.context.js';
import { describeError } from '../mass-actions/massAction.runner.js';
import { outOfOfficeRangeOf } from '../preferences/preferences.dto.js';
import type { OutOfOfficeRange } from '../preferences/preferences.rules.js';
import { SUPER_ADMIN_ROLE } from '../roles/roleDefaults.js';
import { ensureFresh } from '../roles/roleRegistry.js';
import { tellOfReturn } from './employee360.handOverNotes.js';
import { lower } from './employee360.people.js';
import { assignRecord, heldRecords, recordKey } from './employee360.records.js';
import type { DaysAway, HandedModule } from './employee360.types.js';

/**
 * Work that was handed over goes back by itself (CRM-747): on the first working day after the days its owner is away, or at
 * once when they take their days off back; while the admin's On leave switch is on, it waits. A record goes back only while it
 * is still with the deputy: what they did or closed, and what was given to somebody else meanwhile, stays where it is.
 *
 * Checked every SWEEP_MS (one process at a time with Redis) and when somebody changes their days out of office. A record that
 * can't change hands now, because it waits for an approval for example, is tried again the next time.
 */

export const SWEEP_MS = 10 * 60_000;
const FIRST_SWEEP_MS = 60_000;
const SWEEP_LOCK_KEY = 'hand-over:sweep';
/** Shorter than the time between two, so a process that stopped halfway holds nobody up. */
const SWEEP_LOCK_SECONDS = 5 * 60;

/** How a hand-over ends. */
export type Ending = 'returned' | 'undone' | 'passed' | 'kept';

/** It was theirs before: nobody needs a right to give it back. Their name is on the change in the record's history. */
export const givingBackAs = ({ id, username }: Pick<AuthUser, 'id' | 'username'>): AuthUser => ({ id, username, role: SUPER_ADMIN_ROLE });
const BY_ITSELF = givingBackAs({ id: 0, username: SYSTEM_USER });

export const daysOf = ({ fromDay, toDay }: Pick<HandOver, 'fromDay' | 'toDay'>): DaysAway => ({ from: toDateOnly(fromDay), to: toDateOnly(toDay) });

/** The first working day after `days`. Pure. */
export const backDay = (days: DaysAway, calendar: BusinessCalendar): string => addBusinessDays(calendar, days.to, 1) ?? addDays(days.to, 1);

/** The days a hand-over covers by now, and whether it is over. `ownDays`: it follows the owner's days out of office as they are now. Pure. */
export function standingOf({ days, ownDays }: { days: DaysAway; ownDays: boolean }, owner: { away: OutOfOfficeRange | null; onLeave: boolean }, calendar: BusinessCalendar, today: string): { days: DaysAway; over: boolean } {
    const moved = ownDays && owner.away && owner.away.from <= addDays(days.to, 1) && owner.away.to >= days.from ? owner.away : null;
    const now = moved ?? days;
    const takenBack = ownDays && !moved;
    return { days: now, over: !owner.onLeave && (takenBack || today >= backDay(now, calendar)) };
}

/** How many things of each person others do now (names in lower case). */
export async function handedByOwner(): Promise<Map<string, number>> {
    const rows = await prisma.handOver.groupBy({ by: ['owner'], where: { endedAt: null, partOf: null }, _count: { _all: true } });
    return new Map(rows.map(({ owner, _count }) => [lower(owner), _count._all]));
}

/** Ends an open hand-over; false when somebody else just did. */
export const endHandOver = async (id: number, ending: Ending, by: string, now: Date): Promise<boolean> => (await prisma.handOver.updateMany({ where: { id, endedAt: null }, data: { endedAt: now, ending, endedBy: by } })).count > 0;

export interface GivenBack {
    /** Those that are with their owner again. */
    returned: HandOver[];
    /** Why some couldn't be: they are still with the deputy. */
    refused: string[];
}

/** Gives the records of `rows` back to their owners, as far as the deputies still have them open. `active`: the owners who still sign in. */
export async function giveBack(rows: readonly HandOver[], active: ReadonlySet<string>, by: AuthUser, ending: Extract<Ending, 'returned' | 'undone'>, now: Date): Promise<GivenBack> {
    const records = await heldRecords(rows.map(({ module, recordId }) => ({ module: module as HandedModule, id: recordId })));
    const outcome: GivenBack = { returned: [], refused: [] };
    for (const row of rows) {
        const record = records.get(recordKey(row.module, row.recordId));
        const goesBack = record && !record.deleted && !record.done && lower(record.assignedTo ?? '') === lower(row.deputy) && active.has(lower(row.owner));
        if (!goesBack) {
            await endHandOver(row.id, 'kept', by.username, now);
            continue;
        }
        try {
            await assignRecord(row.module as HandedModule, row.recordId, row.owner, by);
        } catch (err) {
            outcome.refused.push(describeError(err));
            continue;
        }
        if (await endHandOver(row.id, ending, by.username, now)) outcome.returned.push(row);
    }
    return outcome;
}

/** Gives back what is over, of everybody or of one owner, and moves the day of what follows days that changed. */
export async function giveBackWhatIsOver(owner?: string, now = new Date()): Promise<void> {
    const open = await prisma.handOver.findMany({ where: { endedAt: null, ...(owner ? { owner } : {}) }, orderBy: { id: 'asc' } });
    if (open.length === 0) return;
    const [owners, calendar] = await Promise.all([
        prisma.user.findMany({ where: { username: { in: [...new Set(open.map((row) => row.owner))] }, isActive: true }, select: { username: true, onLeave: true, preference: { select: { outOfOfficeFrom: true, outOfOfficeTo: true } } } }),
        businessCalendar(now),
    ]);
    const { day: today } = clockAt(now);
    const known = new Map(owners.map(({ username, onLeave, preference }) => [lower(username), { onLeave, away: outOfOfficeRangeOf(preference) }]));
    const over: HandOver[] = [];
    let early = false;
    for (const row of open) {
        const person = known.get(lower(row.owner));
        const days = daysOf(row);
        const standing = person ? standingOf({ days, ownDays: row.ownDays }, person, calendar, today) : { days, over: true };
        if (standing.over) {
            over.push(row);
            early ||= today < backDay(days, calendar);
        } else if (standing.days.from !== days.from || standing.days.to !== days.to) {
            await prisma.handOver.update({ where: { id: row.id }, data: { fromDay: fromDateOnly(standing.days.from), toDay: fromDateOnly(standing.days.to) } });
        }
    }
    if (over.length === 0) return;
    // The worker answers no requests, so nothing else has read the roles there.
    await ensureFresh();
    const { returned, refused } = await runWithAuditOrigin({ source: 'JOB', route: 'job:hand-over' }, () => giveBack(over, new Set(known.keys()), BY_ITSELF, 'returned', now));
    if (refused.length) logger.warn({ refused: refused.length, reasons: [...new Set(refused)] }, 'Some work that was handed over could not go back yet');
    await tellOfReturn(returned, { early, by: null });
}

/** After somebody changed their days out of office: what follows those days does so at once. Never throws: the next sweep does it too. */
export async function followDaysOf(username: string): Promise<void> {
    try {
        await giveBackWhatIsOver(username);
    } catch (err) {
        logger.error({ err: (err as Error).message }, 'Work that was handed over could not follow the changed days');
    }
}

// ── The sweep ────────────────────────────────────────────────────────────────

async function claim(): Promise<boolean> {
    if (!isRedisReady()) return true;
    try {
        return (await redis.set(SWEEP_LOCK_KEY, randomUUID(), 'EX', SWEEP_LOCK_SECONDS, 'NX')) === 'OK';
    } catch {
        return true;
    }
}

let firstTimer: NodeJS.Timeout | undefined;
let timer: NodeJS.Timeout | undefined;
let running = false;

async function sweep(): Promise<void> {
    if (running) return;
    running = true;
    try {
        if (await claim()) await giveBackWhatIsOver();
    } catch (err) {
        logger.error({ err: (err as Error).message }, 'Giving back work that was handed over failed');
    } finally {
        running = false;
    }
}

/** In the API and the standalone worker: a run FIRST_SWEEP_MS after start-up, then every SWEEP_MS. */
export function startHandOverSweep(): void {
    if (firstTimer || timer) return;
    firstTimer = setTimeout(() => {
        firstTimer = undefined;
        void sweep();
        timer = setInterval(() => void sweep(), SWEEP_MS);
        timer.unref();
    }, FIRST_SWEEP_MS);
    firstTimer.unref();
}

export function stopHandOverSweep(): void {
    clearTimeout(firstTimer);
    clearInterval(timer);
    firstTimer = undefined;
    timer = undefined;
}

import type { Load, LoadLevel, LoadReason } from './employee360.types.js';
import type { OnTime } from './employee360.figures.js';
import { isAway, lower, sameTeam, type Employee } from './employee360.people.js';

/**
 * How much somebody has to do, held against the others of their team (CRM-745): never a score, and nobody is put in a row of
 * best to worst. And what asks for help, by fixed rules. Pure.
 */

/** A third more, or less, than the others have on average. */
const HEAVY = 1.3;
const LIGHT = 0.7;
/** With fewer things apart than this it says nothing: 3 against 2 is half as much again. */
const APART = 5;

/** Who needs help: so many things late, or less done on time than this. A heavy load does as well. */
const MANY_LATE = 3;
const ON_TIME_BELOW = 75;
/** With fewer things due than this the share says little: one late thing of two is half of them. */
const DUE_AT_LEAST = 5;

/** What was done by its day this month: the share in %, and of how many. */
type Punctual = Pick<OnTime, 'now' | 'due'>;
const isSlow = ({ now, due }: Punctual): boolean => now !== null && due >= DUE_AT_LEAST && now < ON_TIME_BELOW;

/** What the others of somebody's team have open on average. Who has nothing open, or is away, doesn't do this work now. Null without such others. */
export function othersOf(employee: Employee, everybody: readonly Employee[], openOf: (username: string) => number, today: string): number | null {
    const others = everybody.filter((one) => lower(one.username) !== lower(employee.username) && sameTeam(one, employee) && !isAway(one, today)).map(({ username }) => openOf(username));
    const working = others.filter((open) => open > 0);
    return working.length ? Math.round(working.reduce((sum, open) => sum + open, 0) / working.length) : null;
}

export function levelOf(open: number, others: number | null): LoadLevel | null {
    if (others === null) return null;
    if (Math.abs(open - others) < APART) return 'normal';
    return open > others * HEAVY ? 'heavy' : open < others * LIGHT ? 'light' : 'normal';
}

/** `works`: they had such work lately. Who had none and has nothing open isn't doing little: they do something else. */
export function loadOf(employee: Employee, everybody: readonly Employee[], openOf: (username: string) => number, today: string, works: boolean): Load {
    const open = openOf(employee.username);
    const others = othersOf(employee, everybody, openOf, today);
    return { level: open > 0 || works ? levelOf(open, others) : null, open, others, team: employee.team };
}

/** What asks for a look, the most pressing first. `alone`: customers only this person talks with; `away`: due on their days away, and nobody has it yet. */
export function reasonsOf({ late, atRisk, onTime, alone, away }: { late: number; atRisk: number; onTime: Punctual; alone: number; away: number }): LoadReason[] {
    const reasons: LoadReason[] = [
        { kind: 'late', count: late },
        { kind: 'risk', count: atRisk },
        { kind: 'alone', count: alone },
        ...(isSlow(onTime) ? [{ kind: 'onTime', count: onTime.now! } as const] : []),
        { kind: 'away', count: away },
    ];
    return reasons.filter(({ kind, count }) => kind === 'onTime' || count > 0);
}

export const needsHelp = (level: LoadLevel | null, late: number, onTime: Punctual): boolean => level === 'heavy' || late >= MANY_LATE || isSlow(onTime);

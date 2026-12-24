import { prisma } from '../../../config/prisma.js';
import type { AuthUser } from '../../../types/user.types.js';
import type { PermissionModule } from '../../roles/permissions.js';
import { reportsOf } from '../../roles/roleRegistry.js';
import { hasAdminArea } from '../../shared/accessControl.js';
import { goalMonth, standingGoals } from '../dashboard.goals.js';
import { ROLE_DASHBOARD_AREA } from '../dashboard.run.js';
import { seesWorkOf } from './screen.context.js';
import { addMoney } from './screen.period.js';
import type { GoalDto, GoalKey } from './screen.types.js';

/**
 * The monthly goals (dashboard.goals.ts) against a screen's period. A goal belongs to a person and a month, so a quarter
 * adds up its months, and what a person brought in counts only in the months they hold the goal for.
 */

/** One person's goal for one figure in one month. */
export interface PersonGoal {
    /** Lower case. */
    username: string;
    key: GoalKey;
    /** `YYYY-MM`. */
    month: string;
    target: number;
}

/** The module a goal's figure is counted in. */
export const GOAL_MODULE: Readonly<Record<GoalKey, PermissionModule>> = { won: 'opportunities', leads: 'leads', activities: 'activities' };

/** What a person (lower case) brought in for the figure in a month. */
export type ActualOf = (username: string, month: string) => number;

/** The part of a month's days that have begun by the end of `today`: 0 for a month ahead, 1 for one that is over. Pure. */
export function monthShare(month: string, today: string): number {
    if (month > today.slice(0, 7)) return 0;
    if (month < today.slice(0, 7)) return 1;
    const { day, days } = goalMonth(today);
    return day / days;
}

/** Where `goals` (of one figure) stand together on `today`; null without any. Pure. */
export function goalStanding(goals: readonly PersonGoal[], actualOf: ActualOf, today: string): GoalDto | null {
    if (goals.length === 0) return null;
    return {
        target: goals.reduce((sum, goal) => addMoney(sum, goal.target), 0),
        actual: goals.reduce((sum, goal) => addMoney(sum, actualOf(goal.username, goal.month)), 0),
        expected: goals.reduce((sum, goal) => addMoney(sum, goal.target * monthShare(goal.month, today)), 0),
        over: goals.every(({ month }) => month < today.slice(0, 7)),
        people: new Set(goals.map((goal) => goal.username)).size,
    };
}

/** How far under an even pace is a problem, as a part of the goal. */
export const BEHIND_BY = 0.1;
/** More than a tenth of the goal under pace, and not reached yet. Pure. */
export const isBehind = ({ target, actual, expected }: Pick<GoalDto, 'target' | 'actual' | 'expected'>): boolean => actual < target && expected - actual > target * BEHIND_BY;

/**
 * The goals of `months` the viewer may see, of the picked people (`owners`; null = everyone): everyone's for an admin who
 * manages users, else their own and those of the people who report to them, as on Set goals. A goal counts only when the
 * viewer sees that person's work in its module (`seesWorkOf`): held against records they can't see, it would look missed.
 */
export async function goalsOf(user: AuthUser, owners: readonly string[] | null, months: readonly string[]): Promise<PersonGoal[]> {
    if (months.length === 0) return [];
    const everyone = hasAdminArea(user, ROLE_DASHBOARD_AREA);
    const mine = new Set([user.username, ...reportsOf(user.username)].map((name) => name.toLowerCase()));
    const visible = everyone ? owners : (owners ?? [...mine]).filter((name) => mine.has(name.toLowerCase()));
    const last = months.reduce((a, b) => (a > b ? a : b));
    const rows = await prisma.userGoal.findMany({
        where: { month: { lte: last }, user: { isActive: true, ...(visible ? { username: { in: [...visible] } } : {}) } },
        select: { userId: true, metric: true, month: true, target: true, user: { select: { username: true } } },
    });
    const usernameOf = new Map(rows.map((row) => [row.userId, row.user.username.toLowerCase()]));
    const plain = rows.map((row) => ({ userId: row.userId, metric: row.metric, month: row.month, target: row.target === null ? null : Number(row.target) }));
    const seen: Record<GoalKey, (username: string) => boolean> = { won: seesWorkOf(user, GOAL_MODULE.won), leads: seesWorkOf(user, GOAL_MODULE.leads), activities: seesWorkOf(user, GOAL_MODULE.activities) };
    return months
        .flatMap((month) => [...standingGoals(plain, month)].flatMap(([userId, goals]) => [...goals].map(([key, target]): PersonGoal => ({ username: usernameOf.get(userId)!, key, month, target }))))
        .filter((goal) => seen[goal.key](goal.username));
}

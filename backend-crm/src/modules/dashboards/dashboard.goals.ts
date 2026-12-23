import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { addDays } from '../../utils/zonedTime.js';
import { businessToday } from '../../validators/notInPast.js';
import { photoUrlOf } from '../profile/profile.dto.js';
import type { PermissionModule } from '../roles/permissions.js';
import { reportsOf } from '../roles/roleRegistry.js';
import { hasAdminArea } from '../shared/accessControl.js';
import { ownersOf, peopleSchema, usernameSchema } from './dashboard.filters.js';
import { ROLE_DASHBOARD_AREA } from './dashboard.run.js';
import { tallyBoard, type TeamColumnDto, type TeamPerson } from './dashboard.team.js';

/**
 * Monthly goals (dashboard redesign, Jira CRM-606): what a person is to bring in each month, and how far they are.
 *
 * - **Three figures**, the team leaderboard's own (dashboard.team.ts), so a goal is measured exactly as the leaderboard
 *   counts: the value of the deals won, new leads, activities done, by Assigned To, with the viewer's access.
 * - **A goal stands until it is changed**: it is saved with the month it applies from (`UserGoal`), and a month's goal
 *   is the newest one at or before it. Earlier months keep the goal they had.
 * - **Who sets them**: a person's manager (anyone above them in Reports to) and admins with Users & roles, who can set
 *   anyone's. Nobody else sets a goal, their own included.
 * - **Who sees them**: everyone their own; a manager their team's; those admins everyone's.
 *
 * The pure parts (`goalMonth`, `standingGoals`, `goalProgress`, `goalChanges`) are unit tested in
 * dashboard.goals.test.ts.
 */

/** The figures a goal can be set for: each is a column of the team leaderboard, by its key. */
export const GOAL_METRICS = [
    { key: 'won', label: 'Won value' },
    { key: 'leads', label: 'New leads' },
    { key: 'activities', label: 'Activities done' },
] as const;
export type GoalMetricKey = (typeof GOAL_METRICS)[number]['key'];
const METRIC_KEYS = GOAL_METRICS.map((metric) => metric.key) as [GoalMetricKey, ...GoalMetricKey[]];
/** The figure counted in rupees; the others are whole numbers. */
const MONEY_METRIC: GoalMetricKey = 'won';

/** People the widget lists; the rest are counted (`more`) and still in the totals. */
export const GOAL_ROWS = 10;
/** The largest goal that can be saved (Decimal(18, 2) holds more; nobody's month does). */
const MAX_TARGET = 999_999_999_999;

export const goalProgressSchema = z.object({
    /** Whose goals; default everyone's the viewer may see. */
    people: peopleSchema.default({ kind: 'everyone' }),
    /** The running month, or the one before it. */
    month: z.enum(['this', 'last']).default('this'),
});

export const goalTargetsSchema = z.object({
    /** The goals to set from this month on; null (or 0) ends a goal. */
    goals: z
        .array(
            z
                .object({ username: usernameSchema, metric: z.enum(METRIC_KEYS), target: z.number().min(0).max(MAX_TARGET).nullable() })
                .refine((goal) => goal.target === null || goal.metric === MONEY_METRIC || Number.isInteger(goal.target), { message: 'This goal is a whole number.', path: ['target'] }),
        )
        .min(1)
        .max(3000),
});

// ── Months ───────────────────────────────────────────────────────────────────

export interface GoalMonth {
    /** `YYYY-MM`. */
    key: string;
    from: string;
    to: string;
    days: number;
    /** How many of its days have begun: today's date in the running month, all of them in a past one. */
    day: number;
}

/** The month of `today` (`YYYY-MM-DD`), or the one `back` months before it (pure). */
export function goalMonth(today: string, back = 0): GoalMonth {
    const first = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - back, 1));
    const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
    const from = first.toISOString().slice(0, 10);
    const days = Math.round((next.getTime() - first.getTime()) / 86_400_000);
    return { key: from.slice(0, 7), from, to: addDays(from, days - 1), days, day: back === 0 ? Number(today.slice(8, 10)) : days };
}

// ── Goals ────────────────────────────────────────────────────────────────────

interface GoalRow {
    userId: number;
    metric: string;
    month: string;
    target: number | null;
}

/** Each person's goals in `month` (pure): per figure, the newest row at or before it, unless that row ends the goal. */
export function standingGoals(rows: readonly GoalRow[], month: string): Map<number, Map<GoalMetricKey, number>> {
    const newest = new Map<string, GoalRow>();
    for (const row of rows) {
        if (row.month > month) continue;
        const key = `${row.userId}|${row.metric}`;
        const held = newest.get(key);
        if (!held || row.month > held.month) newest.set(key, row);
    }
    const goals = new Map<number, Map<GoalMetricKey, number>>();
    for (const row of newest.values()) {
        const metric = METRIC_KEYS.find((key) => key === row.metric);
        if (!metric || !row.target || row.target <= 0) continue;
        const own = goals.get(row.userId) ?? new Map<GoalMetricKey, number>();
        own.set(metric, row.target);
        goals.set(row.userId, own);
    }
    return goals;
}

export interface GoalCell {
    goal: number;
    actual: number;
}

export interface GoalMetricDto {
    key: GoalMetricKey;
    label: string;
    /** `goal` and `actual` are rupee amounts. */
    money: boolean;
    /** The module it counts (its identity colour marks the figure). */
    module: PermissionModule;
    /** The listed people's goals together; null when none of them has one for this figure. */
    goal: number | null;
    /** What the people with this goal brought in. */
    actual: number;
}

export interface GoalPerson {
    username: string;
    name: string;
    /** One per figure, in the figures' order; null = no goal for it. */
    cells: (GoalCell | null)[];
}

export interface GoalPersonDto extends GoalPerson {
    photoUrl: string | null;
}

interface GoalHolder {
    username: string;
    name: string;
    goals: ReadonlyMap<GoalMetricKey, number>;
}

/** How far a person is, all their goals together: the mean share reached, each counted to its goal at most. */
const reached = (person: GoalPerson): number => {
    const cells = person.cells.filter((cell): cell is GoalCell => cell !== null);
    return cells.length === 0 ? 0 : cells.reduce((sum, cell) => sum + Math.min(1, cell.actual / cell.goal), 0) / cells.length;
};

/**
 * The goals against what was counted (pure): the figures the viewer's role can count (`columns`: the leaderboard's),
 * each with the holders' goals and results together, and the holders who have a goal for one of them, the furthest
 * along first.
 */
export function goalProgress(columns: readonly TeamColumnDto[], counted: readonly TeamPerson[], holders: readonly GoalHolder[]): { metrics: GoalMetricDto[]; people: GoalPerson[] } {
    const figures = GOAL_METRICS.flatMap((metric) => {
        const index = columns.findIndex((column) => column.key === metric.key);
        return index < 0 ? [] : [{ ...metric, index, column: columns[index] }];
    });
    const countedOf = new Map(counted.map((person) => [person.username.toLowerCase(), person]));
    const people = holders
        .map((holder): GoalPerson => {
            const cells = countedOf.get(holder.username.toLowerCase())?.cells;
            return {
                username: holder.username,
                name: holder.name,
                cells: figures.map((figure) => {
                    const goal = holder.goals.get(figure.key);
                    return goal ? { goal, actual: cells?.[figure.index].value ?? 0 } : null;
                }),
            };
        })
        .filter((person) => person.cells.some((cell) => cell !== null))
        .sort((a, b) => reached(b) - reached(a) || a.name.localeCompare(b.name));
    const metrics = figures.map((figure, i): GoalMetricDto => {
        const cells = people.flatMap((person) => person.cells[i] ?? []);
        return {
            key: figure.key,
            label: figure.label,
            money: figure.column.money,
            module: figure.column.module,
            goal: cells.length ? cells.reduce((sum, cell) => sum + cell.goal, 0) : null,
            actual: cells.reduce((sum, cell) => sum + cell.actual, 0),
        };
    });
    return { metrics, people };
}

export interface GoalProgressDto {
    month: GoalMonth;
    metrics: GoalMetricDto[];
    /** The first people with a goal, the furthest along first. */
    people: GoalPersonDto[];
    /** People with a goal past the ones listed (they are in the totals). */
    more: number;
    /** The viewer may set goals (GET / PUT /goals). */
    canSet: boolean;
}

/** Whose goals the user may set: everyone's (an admin who manages users) or the people below them in Reports to; null = nobody's. */
function settable(user: AuthUser): { everyone: boolean; reports: string[] } | null {
    const everyone = hasAdminArea(user, ROLE_DASHBOARD_AREA);
    const reports = reportsOf(user.username);
    return everyone || reports.length > 0 ? { everyone, reports } : null;
}

const nameOf = (user: { username: string; fullName: string }) => user.fullName.trim() || user.username;
const toGoalRow = (row: { userId: number; metric: string; month: string; target: { toString(): string } | null }): GoalRow => ({ ...row, target: row.target === null ? null : Number(row.target) });

/** The goals of a month against what was brought in, for the page's people, as the user may see them. 403 for a person the user may not pick. */
export async function loadGoalProgress(body: unknown, user: AuthUser): Promise<GoalProgressDto> {
    const { people, month: which } = goalProgressSchema.parse(body);
    const scope = settable(user);
    const owners = ownersOf(people, user.username, scope?.reports ?? [], scope?.everyone ?? false);
    // "Everyone" is everyone whose goals the viewer may see: all of them for an admin, else their own and their team's.
    const visible = owners ?? (scope?.everyone ? null : [user.username, ...(scope?.reports ?? [])]);
    const month = goalMonth(businessToday(), which === 'last' ? 1 : 0);
    const [rows, tally] = await Promise.all([
        prisma.userGoal.findMany({
            where: { month: { lte: month.key }, user: { isActive: true, ...(visible ? { username: { in: visible } } : {}) } },
            select: { userId: true, metric: true, month: true, target: true, user: { select: { username: true, fullName: true, photo: { select: { id: true } } } } },
        }),
        tallyBoard('leaderboard', people, { preset: 'custom', from: month.from, to: month.to }, user),
    ]);
    const userOf = new Map(rows.map((row) => [row.userId, row.user]));
    const holders = [...standingGoals(rows.map(toGoalRow), month.key)].map(([userId, goals]) => ({ username: userOf.get(userId)!.username, name: nameOf(userOf.get(userId)!), goals }));
    const { metrics, people: everyone } = goalProgress(tally.columns, tally.everyone, holders);
    const photoOf = new Map(rows.map((row) => [row.user.username.toLowerCase(), photoUrlOf(row.user.photo?.id)]));
    return {
        month,
        metrics,
        people: everyone.slice(0, GOAL_ROWS).map((person) => ({ ...person, photoUrl: photoOf.get(person.username.toLowerCase()) ?? null })),
        more: Math.max(0, everyone.length - GOAL_ROWS),
        canSet: scope !== null,
    };
}

/**
 * The user's own goals of `today`'s month and how far they are, for the morning summary email; no rows for someone
 * without a goal (the usual case: one small read, nothing counted).
 */
export async function loadOwnGoals(user: AuthUser, today: string): Promise<{ day: number; days: number; rows: (GoalCell & { key: GoalMetricKey; label: string; money: boolean })[] }> {
    const month = goalMonth(today);
    const { day, days } = month;
    const set = await prisma.userGoal.findMany({ where: { userId: user.id, month: { lte: month.key } }, select: { userId: true, metric: true, month: true, target: true } });
    const goals = standingGoals(set.map(toGoalRow), month.key).get(user.id);
    if (!goals) return { day, days, rows: [] };
    const tally = await tallyBoard('leaderboard', { kind: 'me' }, { preset: 'custom', from: month.from, to: month.to }, user);
    const { metrics } = goalProgress(tally.columns, tally.everyone, [{ username: user.username, name: user.username, goals }]);
    return { day, days, rows: metrics.flatMap(({ key, label, money, goal, actual }) => (goal === null ? [] : [{ key, label, money, goal, actual }])) };
}

// ── Setting goals ────────────────────────────────────────────────────────────

export interface GoalTargetsDto {
    /** The month a change applies from: the running one. */
    month: GoalMonth;
    metrics: { key: GoalMetricKey; label: string; money: boolean }[];
    /** The people whose goals the user may set, by name, each with their goals of the month (null = none). */
    people: { username: string; name: string; photoUrl: string | null; targets: (number | null)[] }[];
}

const NOT_YOURS = 'Goals are set by a person’s manager, or by an admin who manages users.';

/** The people whose goals the user may set, with the goals they have this month. 403 for someone who sets nobody's. */
export async function loadGoalTargets(user: AuthUser): Promise<GoalTargetsDto> {
    const scope = settable(user);
    if (!scope) throw HttpError.forbidden(NOT_YOURS);
    const month = goalMonth(businessToday());
    const whose = { isActive: true, ...(scope.everyone ? {} : { username: { in: scope.reports } }) };
    const [users, rows] = await Promise.all([
        prisma.user.findMany({ where: whose, select: { id: true, username: true, fullName: true, photo: { select: { id: true } } }, orderBy: [{ fullName: 'asc' }, { username: 'asc' }] }),
        prisma.userGoal.findMany({ where: { month: { lte: month.key }, user: whose }, select: { userId: true, metric: true, month: true, target: true } }),
    ]);
    const goals = standingGoals(rows.map(toGoalRow), month.key);
    return {
        month,
        metrics: GOAL_METRICS.map((metric) => ({ ...metric, money: metric.key === MONEY_METRIC })),
        people: users.map((u) => ({ username: u.username, name: nameOf(u), photoUrl: photoUrlOf(u.photo?.id), targets: METRIC_KEYS.map((key) => goals.get(u.id)?.get(key) ?? null) })),
    };
}

interface GoalChange {
    userId: number;
    metric: GoalMetricKey;
    target: number | null;
}

/**
 * What a save changes (pure): each asked goal that differs from the one standing now, once (the last one asked wins).
 * 0 is no goal; a rupee goal keeps two decimals.
 */
export function goalChanges(asked: readonly { userId: number; metric: GoalMetricKey; target: number | null }[], standing: ReadonlyMap<number, ReadonlyMap<GoalMetricKey, number>>): GoalChange[] {
    const last = new Map(asked.map((goal) => [`${goal.userId}|${goal.metric}`, goal]));
    return [...last.values()].flatMap((goal) => {
        const target = goal.target ? Math.round(goal.target * 100) / 100 : null;
        return target === (standing.get(goal.userId)?.get(goal.metric) ?? null) ? [] : [{ userId: goal.userId, metric: goal.metric, target }];
    });
}

/** Sets goals from the running month on, and answers them as they stand. 403 for a person whose goals the user may not set. */
export async function saveGoalTargets(body: unknown, user: AuthUser): Promise<GoalTargetsDto> {
    const { goals } = goalTargetsSchema.parse(body);
    const scope = settable(user);
    if (!scope) throw HttpError.forbidden(NOT_YOURS);
    const mine = new Set(scope.reports.map((r) => r.toLowerCase()));
    const asked = [...new Set(goals.map((goal) => goal.username.toLowerCase()))];
    if (!scope.everyone && asked.some((username) => !mine.has(username))) throw HttpError.forbidden('You can set the goals of the people who report to you only.');
    const users = await prisma.user.findMany({ where: { isActive: true, username: { in: asked } }, select: { id: true, username: true } });
    const idOf = new Map(users.map((u) => [u.username.toLowerCase(), u.id]));
    if (asked.some((username) => !idOf.has(username))) throw HttpError.badRequest('One of these people is no longer an active user. Reload and try again.');

    const month = goalMonth(businessToday()).key;
    const rows = await prisma.userGoal.findMany({ where: { userId: { in: users.map((u) => u.id) }, month: { lte: month } }, select: { userId: true, metric: true, month: true, target: true } });
    const changes = goalChanges(
        goals.map((goal) => ({ userId: idOf.get(goal.username.toLowerCase())!, metric: goal.metric, target: goal.target })),
        standingGoals(rows.map(toGoalRow), month),
    );
    if (changes.length > 0) {
        const stamp = { setBy: user.username, updatedAt: new Date() };
        await prisma.$transaction(
            changes.map(({ userId, metric, target }) =>
                prisma.userGoal.upsert({ where: { userId_metric_month: { userId, metric, month } }, create: { userId, metric, month, target, ...stamp }, update: { target, ...stamp } }),
            ),
        );
    }
    return loadGoalTargets(user);
}

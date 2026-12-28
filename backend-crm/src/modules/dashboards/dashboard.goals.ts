import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { addDays, zonedStartOfDay } from '../../utils/zonedTime.js';
import { businessToday } from '../../validators/notInPast.js';
import { photoUrlOf } from '../profile/profile.dto.js';
import type { PermissionModule } from '../roles/permissions.js';
import { reportsOf } from '../roles/roleRegistry.js';
import { canDo, hasAdminArea } from '../shared/accessControl.js';
import { usernameSchema } from './dashboard.filters.js';
import { ROLE_DASHBOARD_AREA } from './dashboard.run.js';
import { askedBy, type Asked } from './screens/screen.context.js';
import { doneRows, leadRows, wonRows } from './screens/screen.facts.js';
import type { DaysDto } from './screens/screen.types.js';

/**
 * Monthly goals (dashboard redesign, Jira CRM-606): what a person is to bring in each month, and how far they are.
 *
 * - **Three figures**: the value of the deals won (by Closed Won On), new leads (Created On) and activities done (Start),
 *   by Assigned To, with the viewer's access. The Sales and Team tabs count the same records (screens/screen.facts.ts).
 * - **A goal stands until it is changed**: it is saved with the month it applies from (`UserGoal`), and a month's goal
 *   is the newest one at or before it. Earlier months keep the goal they had.
 * - **Who sets them**: a person's manager (anyone above them in Reports to) and admins with Users & roles, who can set
 *   anyone's. Nobody else sets a goal, their own included.
 * - **Who sees them**: everyone their own; a manager their team's; those admins everyone's. The screens show them
 *   (screens/screen.goals.ts); the morning summary email has the reader's own (`loadOwnGoals`).
 *
 * The pure parts (`goalMonth`, `standingGoals`, `broughtInSql`, `goalChanges`) are unit tested in dashboard.goals.test.ts.
 */

/** The figures a goal can be set for. */
export const GOAL_METRICS = [
    { key: 'won', label: 'Won value' },
    { key: 'leads', label: 'New leads' },
    { key: 'activities', label: 'Activities done' },
] as const;
export type GoalMetricKey = (typeof GOAL_METRICS)[number]['key'];
const METRIC_KEYS = GOAL_METRICS.map((metric) => metric.key) as [GoalMetricKey, ...GoalMetricKey[]];
/** The figure counted in rupees; the others are whole numbers. */
const MONEY_METRIC: GoalMetricKey = 'won';

/** The largest goal that can be saved (Decimal(18, 2) holds more; nobody's month does). */
const MAX_TARGET = 999_999_999_999;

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
    /** How many of its days have begun: today's date. */
    day: number;
}

/** The month of `today` (`YYYY-MM-DD`). Pure. */
export function goalMonth(today: string): GoalMonth {
    const from = `${today.slice(0, 7)}-01`;
    const days = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
    return { key: from.slice(0, 7), from, to: addDays(from, days - 1), days, day: Number(today.slice(8, 10)) };
}

// ── Goals ────────────────────────────────────────────────────────────────────

/** A goal that stands `from` a month (or, for Pulse's daily goals, a day) on, until a later one of the same person and figure. */
export interface StandingRow {
    userId: number;
    metric: string;
    from: string;
    /** null ends the goal. */
    target: number | null;
}

/** Each person's goals `at` a month or day (pure): per figure, the newest row at or before it, unless that row ends the goal. */
export function standingAt<K extends string>(rows: readonly StandingRow[], keys: readonly K[], at: string): Map<number, Map<K, number>> {
    const newest = new Map<string, StandingRow>();
    for (const row of rows) {
        if (row.from > at) continue;
        const key = `${row.userId}|${row.metric}`;
        const held = newest.get(key);
        if (!held || row.from > held.from) newest.set(key, row);
    }
    const goals = new Map<number, Map<K, number>>();
    for (const row of newest.values()) {
        const metric = keys.find((key) => key === row.metric);
        if (!metric || !row.target || row.target <= 0) continue;
        const own = goals.get(row.userId) ?? new Map<K, number>();
        own.set(metric, row.target);
        goals.set(row.userId, own);
    }
    return goals;
}

interface GoalRow extends Omit<StandingRow, 'from'> {
    month: string;
}

/** Each person's goals in `month`. Pure. */
export const standingGoals = (rows: readonly GoalRow[], month: string): Map<number, Map<GoalMetricKey, number>> => standingAt(rows.map(({ month: from, ...row }) => ({ ...row, from })), METRIC_KEYS, month);

// ── What was brought in ──────────────────────────────────────────────────────

const COUNT = Prisma.sql`COUNT(*)`;
/** The records a figure counts, as the tabs count them, and what they come to. */
const FIGURES: Readonly<Record<GoalMetricKey, { module: PermissionModule; rows: (asked: Asked, days: DaysDto) => Prisma.Sql; total: Prisma.Sql }>> = {
    won: { module: 'opportunities', rows: wonRows, total: Prisma.sql`SUM([r].[amount])` },
    leads: { module: 'leads', rows: leadRows, total: COUNT },
    activities: { module: 'activities', rows: doneRows, total: COUNT },
};

/** One row per figure: what the asked people brought in on `days`, as the asking user may see it. Pure. */
export const broughtInSql = (keys: readonly GoalMetricKey[], asked: Asked, days: DaysDto): Prisma.Sql =>
    Prisma.join(
        keys.map((key) => Prisma.sql`SELECT ${key} AS [key], ${FIGURES[key].total} AS [total] FROM (${FIGURES[key].rows(asked, days)}) AS [r]`),
        ' UNION ALL ',
    );

/** What the user brought in over the month of `today`; the records they share with somebody count in full. */
async function ownResults(keys: readonly GoalMetricKey[], { from, to }: GoalMonth, today: string, user: AuthUser): Promise<ReadonlyMap<string, number>> {
    if (keys.length === 0) return new Map();
    const asked = await askedBy(user, { kind: 'me' }, zonedStartOfDay(today, ENV.BUSINESS_TIMEZONE));
    const rows = await prisma.$queryRaw<{ key: string; total: Prisma.Decimal | null }[]>(broughtInSql(keys, asked, { from, to }));
    return new Map(rows.map(({ key, total }) => [key, Number(total ?? 0)]));
}

/** A goal of the user's own, and what they brought in so far. */
export interface OwnGoal {
    key: GoalMetricKey;
    label: string;
    /** `goal` and `actual` are rupee amounts. */
    money: boolean;
    goal: number;
    actual: number;
}

/** Whose goals the user may set: everyone's (an admin who manages users) or the people below them in Reports to; null = nobody's. */
function settable(user: AuthUser): { everyone: boolean; reports: string[] } | null {
    const everyone = hasAdminArea(user, ROLE_DASHBOARD_AREA);
    const reports = reportsOf(user.username);
    return everyone || reports.length > 0 ? { everyone, reports } : null;
}

/** Whether the user sets anybody's goals. */
export const setsGoals = (user: AuthUser): boolean => settable(user) !== null;

/** Whether the user sets the goals of `username`. */
export function setsGoalsOf(user: AuthUser, username: string): boolean {
    const scope = settable(user);
    return scope !== null && (scope.everyone || scope.reports.some((name) => name.toLowerCase() === username.toLowerCase()));
}

const nameOf = (user: { username: string; fullName: string }) => user.fullName.trim() || user.username;
const toGoalRow = (row: { userId: number; metric: string; month: string; target: { toString(): string } | null }): GoalRow => ({ ...row, target: row.target === null ? null : Number(row.target) });

/** The goals `userIds` have in `month`, as far as `viewer`'s role lists what they count: a figure it can't list is left out, as on the tabs. Nobody without a goal is in it. */
export async function goalsHeld(userIds: readonly number[], month: GoalMonth, viewer: AuthUser): Promise<Map<number, Omit<OwnGoal, 'actual'>[]>> {
    const set = await prisma.userGoal.findMany({ where: { userId: { in: [...userIds] }, month: { lte: month.key } }, select: { userId: true, metric: true, month: true, target: true } });
    const listed = GOAL_METRICS.filter(({ key }) => canDo(viewer, FIGURES[key].module, 'list'));
    return new Map(
        [...standingGoals(set.map(toGoalRow), month.key)].map(([userId, goals]) => [
            userId,
            listed.flatMap(({ key, label }) => {
                const goal = goals.get(key);
                return goal ? [{ key, label, money: key === MONEY_METRIC, goal }] : [];
            }),
        ]),
    );
}

/**
 * The user's own goals of `today`'s month and how far they are, for Today and the morning summary email; no rows for someone
 * without a goal (the usual case: one small read, nothing counted).
 */
export async function loadOwnGoals(user: AuthUser, today: string): Promise<{ day: number; days: number; rows: OwnGoal[] }> {
    const month = goalMonth(today);
    const held = (await goalsHeld([user.id], month, user)).get(user.id) ?? [];
    const results = await ownResults(
        held.map(({ key }) => key),
        month,
        today,
        user,
    );
    return { day: month.day, days: month.days, rows: held.map((own) => ({ ...own, actual: results.get(own.key) ?? 0 })) };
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

/** The active people whose goals the user may set, by name. 403 for someone who sets nobody's. */
export async function settablePeople(user: AuthUser): Promise<{ id: number; username: string; name: string; photoUrl: string | null }[]> {
    const scope = settable(user);
    if (!scope) throw HttpError.forbidden(NOT_YOURS);
    const users = await prisma.user.findMany({
        where: { isActive: true, ...(scope.everyone ? {} : { username: { in: scope.reports } }) },
        select: { id: true, username: true, fullName: true, photo: { select: { id: true } } },
        orderBy: [{ fullName: 'asc' }, { username: 'asc' }],
    });
    return users.map((u) => ({ id: u.id, username: u.username, name: nameOf(u), photoUrl: photoUrlOf(u.photo?.id) }));
}

/** The ids of the people whose goals are being set, by username in lower case. 403 for one whose goals the user may not set, 400 for one who is no longer active. */
export async function idsToSet(usernames: readonly string[], user: AuthUser): Promise<Map<string, number>> {
    const scope = settable(user);
    if (!scope) throw HttpError.forbidden(NOT_YOURS);
    const mine = new Set(scope.reports.map((r) => r.toLowerCase()));
    const asked = [...new Set(usernames.map((username) => username.toLowerCase()))];
    if (!scope.everyone && asked.some((username) => !mine.has(username))) throw HttpError.forbidden('You can set the goals of the people who report to you only.');
    const users = await prisma.user.findMany({ where: { isActive: true, username: { in: asked } }, select: { id: true, username: true } });
    const idOf = new Map(users.map((u) => [u.username.toLowerCase(), u.id]));
    if (asked.some((username) => !idOf.has(username))) throw HttpError.badRequest('One of these people is no longer an active user. Reload and try again.');
    return idOf;
}

/** The people whose goals the user may set, with the goals they have this month. 403 for someone who sets nobody's. */
export async function loadGoalTargets(user: AuthUser): Promise<GoalTargetsDto> {
    const people = await settablePeople(user);
    const month = goalMonth(businessToday());
    const rows = await prisma.userGoal.findMany({ where: { month: { lte: month.key }, user: { isActive: true } }, select: { userId: true, metric: true, month: true, target: true } });
    const goals = standingGoals(rows.map(toGoalRow), month.key);
    return {
        month,
        metrics: GOAL_METRICS.map((metric) => ({ ...metric, money: metric.key === MONEY_METRIC })),
        people: people.map(({ id, ...person }) => ({ ...person, targets: METRIC_KEYS.map((key) => goals.get(id)?.get(key) ?? null) })),
    };
}

interface GoalChange<K extends string> {
    userId: number;
    metric: K;
    target: number | null;
}

/**
 * What a save changes (pure): each asked goal that differs from the one standing now, once (the last one asked wins).
 * 0 is no goal; a rupee goal keeps two decimals.
 */
export function goalChanges<K extends string>(asked: readonly GoalChange<K>[], standing: ReadonlyMap<number, ReadonlyMap<K, number>>): GoalChange<K>[] {
    const last = new Map(asked.map((goal) => [`${goal.userId}|${goal.metric}`, goal]));
    return [...last.values()].flatMap((goal) => {
        const target = goal.target ? Math.round(goal.target * 100) / 100 : null;
        return target === (standing.get(goal.userId)?.get(goal.metric) ?? null) ? [] : [{ userId: goal.userId, metric: goal.metric, target }];
    });
}

/** Sets goals from the running month on, and answers them as they stand. 403 for a person whose goals the user may not set. */
export async function saveGoalTargets(body: unknown, user: AuthUser): Promise<GoalTargetsDto> {
    const { goals } = goalTargetsSchema.parse(body);
    const idOf = await idsToSet(goals.map((goal) => goal.username), user);
    const month = goalMonth(businessToday()).key;
    const rows = await prisma.userGoal.findMany({ where: { userId: { in: [...idOf.values()] }, month: { lte: month } }, select: { userId: true, metric: true, month: true, target: true } });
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
        // The screens show how far along the goals are, and keep their numbers for a while.
        await cacheService.invalidateAreas('dashboard');
    }
    return loadGoalTargets(user);
}

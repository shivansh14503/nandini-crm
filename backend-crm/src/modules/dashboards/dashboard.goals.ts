import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { addDays } from '../../utils/zonedTime.js';
import { businessToday } from '../../validators/notInPast.js';
import { COMPLETED_STATUS } from '../activities/activity.schedule.js';
import { CLOSED_WON_AT_FIELD, CLOSED_WON_STAGE } from '../opportunities/opportunity.closedWon.js';
import { photoUrlOf } from '../profile/profile.dto.js';
import { summaryDefinitionSchema, type ReportModule, type SummaryDefinition } from '../reports/report.definition.js';
import { REPORT_QUERIES } from '../reports/report.queries.js';
import type { SummaryRow } from '../reports/report.run.js';
import { reportsOf } from '../roles/roleRegistry.js';
import { canDo, hasAdminArea } from '../shared/accessControl.js';
import { OWNER_FIELD, usernameSchema } from './dashboard.filters.js';
import { holds, ROLE_DASHBOARD_AREA, runNarrowed, widgetNarrowing } from './dashboard.run.js';

/**
 * Monthly goals (dashboard redesign, Jira CRM-606): what a person is to bring in each month, and how far they are.
 *
 * - **Three figures**: the value of the deals won (by Closed Won On), new leads (Created On) and activities done (Start),
 *   by Assigned To, with the viewer's access. The Sales and Team screens count them the same way (screens/screen.tally.ts).
 * - **A goal stands until it is changed**: it is saved with the month it applies from (`UserGoal`), and a month's goal
 *   is the newest one at or before it. Earlier months keep the goal they had.
 * - **Who sets them**: a person's manager (anyone above them in Reports to) and admins with Users & roles, who can set
 *   anyone's. Nobody else sets a goal, their own included.
 * - **Who sees them**: everyone their own; a manager their team's; those admins everyone's. The screens show them
 *   (screens/screen.goals.ts); the morning summary email has the reader's own (`loadOwnGoals`).
 *
 * The pure parts (`goalMonth`, `standingGoals`, `resultOf`, `goalChanges`) are unit tested in dashboard.goals.test.ts.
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

// ── What was brought in ──────────────────────────────────────────────────────

/** How a figure is counted: a summary of its module's records by Assigned To, by the date they count on. */
interface GoalReport {
    module: ReportModule;
    periodField: string;
    definition: SummaryDefinition;
    /** What a row of the summary adds to the figure. */
    read: (row: SummaryRow) => number;
}

const byOwner = (definition: Partial<Pick<SummaryDefinition, 'measures' | 'conditions'>>): SummaryDefinition =>
    summaryDefinitionSchema.parse({ kind: 'summary', groups: [{ fieldKey: OWNER_FIELD }], measures: [], conditions: null, ...definition });

export const GOAL_REPORTS: Readonly<Record<GoalMetricKey, GoalReport>> = {
    won: {
        module: 'opportunities',
        periodField: CLOSED_WON_AT_FIELD,
        definition: byOwner({ measures: [{ fn: 'sum', fieldKey: 'builtin.grandTotal' }], conditions: holds('salesStage', 'in', [CLOSED_WON_STAGE]) }),
        read: (row) => row.values[0] ?? 0,
    },
    leads: { module: 'leads', periodField: 'createdAt', definition: byOwner({}), read: (row) => row.count },
    activities: { module: 'activities', periodField: 'startAt', definition: byOwner({ conditions: holds('status', 'in', [COMPLETED_STATUS]) }), read: (row) => row.count },
};

/** What a person brought in, out of a figure's rows (pure): a record several people share counts for each of them. */
export function resultOf(rows: readonly SummaryRow[], read: GoalReport['read'], username: string): number {
    const person = username.trim().toLowerCase();
    return rows.filter((row) => (row.keys[0]?.value ?? '').split(',').some((owner) => owner.trim().toLowerCase() === person)).reduce((sum, row) => sum + read(row), 0);
}

/** What the user brought in for a figure over the month. */
async function ownResult(metric: GoalMetricKey, { from, to }: GoalMonth, user: AuthUser): Promise<number> {
    const { module, definition, periodField, read } = GOAL_REPORTS[metric];
    const { narrow } = await widgetNarrowing({ module, definition }, { people: { kind: 'me' }, period: { preset: 'custom', from, to }, followsPeriod: true, periodField }, user);
    const result = await runNarrowed(user, module, definition, 'list', narrow);
    return result.kind === 'summary' ? resultOf(result.rows, read, user.username) : 0;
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

const nameOf = (user: { username: string; fullName: string }) => user.fullName.trim() || user.username;
const toGoalRow = (row: { userId: number; metric: string; month: string; target: { toString(): string } | null }): GoalRow => ({ ...row, target: row.target === null ? null : Number(row.target) });

/**
 * The user's own goals of `today`'s month and how far they are, for the morning summary email; no rows for someone
 * without a goal (the usual case: one small read, nothing counted).
 */
export async function loadOwnGoals(user: AuthUser, today: string): Promise<{ day: number; days: number; rows: OwnGoal[] }> {
    const month = goalMonth(today);
    const set = await prisma.userGoal.findMany({ where: { userId: user.id, month: { lte: month.key } }, select: { userId: true, metric: true, month: true, target: true } });
    const goals = standingGoals(set.map(toGoalRow), month.key).get(user.id);
    // A figure the user's role can't list is left out, as on the screens.
    const held = GOAL_METRICS.flatMap(({ key, label }) => {
        const goal = goals?.get(key);
        return goal && canDo(user, REPORT_QUERIES[GOAL_REPORTS[key].module].permissionModule, 'list') ? [{ key, label, money: key === MONEY_METRIC, goal }] : [];
    });
    const rows = await Promise.all(held.map(async (own) => ({ ...own, actual: await ownResult(own.key, month, user) })));
    return { day: month.day, days: month.days, rows };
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
        // The screens show how far along the goals are, and keep their numbers for a while.
        await cacheService.invalidateAreas('dashboard');
    }
    return loadGoalTargets(user);
}

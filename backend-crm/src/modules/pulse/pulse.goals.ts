import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { fromDateOnly } from '../../utils/mappers.js';
import { businessToday } from '../../validators/notInPast.js';
import { isBusinessDay, type BusinessCalendar } from '../business-hours/businessTime.js';
import { usernameSchema } from '../dashboards/dashboard.filters.js';
import { goalChanges, idsToSet, setsGoals, settablePeople, standingAt, type StandingRow } from '../dashboards/dashboard.goals.js';
import { assertSeesPeople, sees, sightOf } from './pulse.access.js';
import type { PulseUser } from './pulse.people.js';
import { loadPulse, type PulseSettings } from './pulse.setting.js';
import type { PulseDailyGoals, PulseGoal, PulseGoalKey, PulseGoals } from './pulse.types.js';

/**
 * Daily goals (Pulse, CRM-713): how many calls, meetings and follow-ups a person is to get done on a working day.
 *
 * - **A goal stands until it is changed**, like a monthly goal of the Dashboard (dashboard.goals.ts): it is saved with the
 *   day it applies from (`DailyGoal`), and days before keep the goal they had.
 * - **A day has goals** when it is a working day and the person isn't away, or worked on it anyway.
 * - **Who sets them**: who sets the person's monthly goals (their managers, and admins who manage users), as far as they
 *   see the person's activity.
 * - What counts is what Pulse counts: calls, meetings (visits too) that took place, and follow-ups made on leads and
 *   opportunities. Without calls and meetings (a setting) only follow-ups have goals.
 */

const GOALS = [
    { key: 'calls', label: 'Calls' },
    { key: 'meetings', label: 'Meetings' },
    { key: 'followUps', label: 'Follow-ups' },
] as const satisfies readonly { key: PulseGoalKey; label: string }[];
const KEYS = GOALS.map(({ key }) => key) as [PulseGoalKey, ...PulseGoalKey[]];
/** Nobody gets more done in a day. */
export const MAX_DAILY_GOAL = 1000;

export const dailyGoalsSchema = z.object({
    /** The goals to set from today on; null (or 0) ends a goal. */
    goals: z
        .array(z.object({ username: usernameSchema, metric: z.enum(KEYS), target: z.number().int('A daily goal is a whole number.').min(0).max(MAX_DAILY_GOAL, `A daily goal is at most ${MAX_DAILY_GOAL}.`).nullable() }))
        .min(1)
        .max(3000),
});

// ── What a day asks for ──────────────────────────────────────────────────────

export type DayGoals = ReadonlyMap<PulseGoalKey, number>;
/** Somebody's goals on a day. */
export type GoalBook = (user: Pick<PulseUser, 'id' | 'awayOn'>, day: string, worked: boolean) => DayGoals;

const NONE: DayGoals = new Map();
export const noGoals: GoalBook = () => NONE;

/** The goals of each person and day, out of the rows as stored: none on a day off, nor on one they were away and didn't work. Pure. */
export function goalBook(rows: readonly StandingRow[], keys: readonly PulseGoalKey[], isWorkday: (day: string) => boolean): GoalBook {
    const byUser = Map.groupBy(rows, (row) => row.userId);
    return (user, day, worked) => {
        const theirs = byUser.get(user.id);
        if (!theirs || !isWorkday(day) || (user.awayOn(day) && !worked)) return NONE;
        return standingAt(theirs, keys, day).get(user.id) ?? NONE;
    };
}

/** Goals against what was done, those without a target left out; null without any. Pure. */
export function goalsReached(all: readonly PulseGoal[]): PulseGoals | null {
    const goals = all.filter(({ target }) => target > 0);
    if (!goals.length) return null;
    // More calls than asked for don't make up for a meeting that didn't happen.
    const share = goals.reduce((sum, { target, done }) => sum + Math.min(1, done / target), 0) / goals.length;
    return { share: share >= 1 ? 100 : Math.min(99, Math.round(100 * share)), goals };
}

/** One person's goals of a day against what they did on it. Pure. */
export const reachedOn = (goals: DayGoals, done: (key: PulseGoalKey) => number): PulseGoals | null => goalsReached(KEYS.map((key) => ({ key, target: goals.get(key) ?? 0, done: done(key) })));

/** The goals of several people or days as one: what was asked for and what was done towards it, added up by figure. Pure. */
export const goalsTogether = (all: readonly (PulseGoals | null)[]): PulseGoals | null =>
    goalsReached(
        KEYS.map((key) => {
            const own = all.flatMap((one) => one?.goals.filter((goal) => goal.key === key) ?? []);
            return { key, target: own.reduce((sum, goal) => sum + goal.target, 0), done: own.reduce((sum, goal) => sum + goal.done, 0) };
        }),
    );

// ── Reading ──────────────────────────────────────────────────────────────────

const keysIn = ({ record }: Pick<PulseSettings, 'record'>): PulseGoalKey[] => KEYS.filter((key) => record.meetings || key === 'followUps');

/** The goals saved up to `day`. A person has a few rows: everybody's are read together. */
async function goalRows(day: string, userId?: number): Promise<StandingRow[]> {
    const rows = await prisma.dailyGoal.findMany({ where: { day: { lte: fromDateOnly(day) }, ...(userId === undefined ? {} : { userId }) }, select: { userId: true, metric: true, day: true, target: true } });
    return rows.map(({ day: from, ...row }) => ({ ...row, from: from.toISOString().slice(0, 10) }));
}

/** The goals of the days up to `to`; `calendar` reaches back to the first of them. */
export async function loadGoalBook(settings: Pick<PulseSettings, 'record'>, calendar: BusinessCalendar, to: string, userId?: number): Promise<GoalBook> {
    return goalBook(await goalRows(to, userId), keysIn(settings), (day) => isBusinessDay(calendar, day));
}

// ── Setting them ─────────────────────────────────────────────────────────────

/** Whether the user sets anybody's daily goals. */
export const setsDailyGoals = (user: AuthUser): boolean => sightOf(user).kind !== 'nobody' && setsGoals(user);

/** GET /api/pulse/goals: the people whose goals the user may set, with the goals they have today. 403 for someone who sets nobody's. */
export async function dailyGoals(user: AuthUser): Promise<PulseDailyGoals> {
    const sight = sightOf(user);
    assertSeesPeople(sight);
    const [settings, people, rows] = await Promise.all([loadPulse(), settablePeople(user), goalRows(businessToday())]);
    const keys = keysIn(settings);
    const goals = standingAt(rows, keys, businessToday());
    return {
        metrics: GOALS.filter(({ key }) => keys.includes(key)).map((metric) => ({ ...metric, money: false, max: MAX_DAILY_GOAL })),
        people: people.filter(({ username }) => sees(sight, username)).map(({ id, ...person }) => ({ ...person, targets: keys.map((key) => goals.get(id)?.get(key) ?? null) })),
    };
}

/** PUT /api/pulse/goals: sets goals from today on, and answers them as they stand. 403 for a person whose goals the user may not set. */
export async function saveDailyGoals(body: unknown, user: AuthUser): Promise<PulseDailyGoals> {
    const { goals } = dailyGoalsSchema.parse(body ?? {});
    const sight = sightOf(user);
    assertSeesPeople(sight);
    if (goals.some(({ username }) => !sees(sight, username))) throw HttpError.forbidden('You can set the goals of the people whose activity you see only.');
    const idOf = await idsToSet(
        goals.map(({ username }) => username),
        user,
    );
    const today = businessToday();
    const changes = goalChanges(
        goals.map(({ username, metric, target }) => ({ userId: idOf.get(username.toLowerCase())!, metric, target })),
        standingAt(await goalRows(today), KEYS, today),
    );
    if (changes.length > 0) {
        const day = fromDateOnly(today);
        const stamp = { setBy: user.username, updatedAt: new Date() };
        await prisma.$transaction(
            changes.map(({ userId, metric, target }) =>
                prisma.dailyGoal.upsert({ where: { userId_metric_day: { userId, metric, day } }, create: { userId, metric, day, target, ...stamp }, update: { target, ...stamp } }),
            ),
        );
    }
    return dailyGoals(user);
}

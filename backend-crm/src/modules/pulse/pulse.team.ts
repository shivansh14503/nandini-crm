import type { Response } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import type { TableCell } from '../../utils/xlsxWriter.js';
import { sharedRead } from '../../utils/sharedRead.js';
import { addDays, daysBetween, instantToZonedWallClock, zonedDayOf, zonedStartOfDay, zonedWallClockToInstant } from '../../utils/zonedTime.js';
import { isBusinessDay, openIntervalsOn, type BusinessCalendar } from '../business-hours/businessTime.js';
import { daySchema, resolvePeriod, type PeriodRange } from '../dashboards/dashboard.filters.js';
import { clockAt, type Clock } from '../dashboards/screens/screen.context.js';
import { sendTabularFile } from '../exports/listExportFile.js';
import { noteListExport } from '../security-alerts/securityAlert.signals.js';
import { assertMayExport, assertSeesPeople, sightOf } from './pulse.access.js';
import { busyCounts } from './pulse.busy.js';
import { activeUntil } from './pulse.day.js';
import { emailsBetween } from './pulse.emails.js';
import { goalsTogether, loadGoalBook, noGoals, reachedOn, type GoalBook } from './pulse.goals.js';
import { totalsBetween } from './pulse.history.js';
import { calendarBack } from './pulse.now.js';
import { inTeam, peopleOf, teamsOf, type PulseUser } from './pulse.people.js';
import { lastReminders } from './pulse.remind.js';
import { loadPulse, TOTALS_KEPT_DAYS, type PulseSettings } from './pulse.setting.js';
import type { DayTotals } from './pulse.spans.js';
import { noteView } from './pulse.views.js';
import type { PulseCell, PulseDays, PulseTeamRow, PulseTeamWork, PulseWork } from './pulse.types.js';
import { followUpCounts, onTimeShare, workOf, type DayCount, type PersonWork } from './pulse.work.js';

/**
 * Pulse › Team (CRM-690): what everybody got done over some days beside the days before, person by person and day by day,
 * and the hours and modules their time went to. The database only counts; the figures are worked out by pure functions.
 */

/** The longest period: its numbers are counted from the records themselves. */
export const TEAM_MAX_DAYS = 92;
/** From more days than this on, a column is a week. */
const DAY_COLUMNS = 14;
/** Active for less in an hour is no work in that hour. */
const HOUR_COUNTS_FROM = 5 * 60;
const PRESETS = ['this_week', 'last_week', 'this_month', 'last_month', 'last_7_days', 'last_30_days', 'custom'] as const;

/** Whose days, and which: a screen's query. `usual` are the days without any asked for. */
export const daysQuerySchema = (usual: (typeof PRESETS)[number]) =>
    z
        .object({ team: z.string().trim().min(1).max(100).optional(), period: z.enum(PRESETS).default(usual), from: daySchema.optional(), to: daySchema.optional() })
        .refine((query) => query.period !== 'custom' || Boolean(query.from && query.to), { message: 'Pick both dates of the period.', path: ['from'] });
export const teamQuerySchema = daysQuerySchema('last_7_days');
type TeamQuery = z.infer<typeof teamQuerySchema>;

export const teamExportSchema = teamQuerySchema.and(z.object({ rows: z.enum(['people', 'days']).default('people') }));

const lower = (name: string) => name.trim().toLowerCase();
const weekdayOf = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
export const daysOf = ({ from, to }: PulseDays): string[] => Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));

// ── The period ───────────────────────────────────────────────────────────────

/** The first day something is still kept of. */
export const firstDayKept = ({ keep }: Pick<PulseSettings, 'keep'>, today: string): string => addDays(today, -Math.max(TOTALS_KEPT_DAYS, keep.detailDays));

/** The days asked for, as far as they are over, and those they are compared with as far as something is kept of them. Pure. */
export function teamPeriod({ period, from, to }: Pick<TeamQuery, 'period' | 'from' | 'to'>, today: string, firstDay: string): { period: PeriodRange; previous: PeriodRange | null } {
    // None of the periods goes by the financial year.
    const { range, previous } = resolvePeriod({ preset: period, from, to }, today, 1)!;
    if (range.from > today) throw HttpError.badRequest('These days are still to come.');
    if (range.from < firstDay) throw HttpError.badRequest('Nothing is kept from so long ago.');
    const days = { from: range.from, to: range.to < today ? range.to : today };
    if (daysBetween(days.from, days.to) >= TEAM_MAX_DAYS) throw HttpError.badRequest(`Pick at most ${TEAM_MAX_DAYS} days.`);
    if (!previous) return { period: days, previous: null };
    // The viewer's own dates may reach past today: as many days before as there have been.
    const before = period === 'custom' ? { from: addDays(days.from, -(daysBetween(days.from, days.to) + 1)), to: addDays(days.from, -1) } : previous;
    return { period: days, previous: before.from < firstDay ? null : before };
}

// ── What was counted ─────────────────────────────────────────────────────────

type ByDay = Map<string, number>;
/** By username in lower case. */
type Counted = Map<string, ByDay>;

/** What the records say, whoever asks. */
export interface TeamCounts {
    totals: Map<number, Map<string, DayTotals>>;
    work: Map<string, PersonWork>;
    followUps: Counted;
    emails: Counted;
    /** Null when Pulse leaves them out. */
    calls: Counted | null;
    meetings: Counted | null;
}

export interface TeamFacts extends TeamCounts {
    goals: GoalBook;
}

/** What a set of people did on a set of days; today is no day to judge what is on time by. Pure. */
export function workFigures(users: readonly PulseUser[], days: readonly string[], facts: TeamFacts, today: string): PulseWork {
    const on = (counted: Counted | null, { person }: PulseUser, day: string) => counted?.get(lower(person.username))?.get(day) ?? 0;
    const count = (counted: Counted) => users.reduce((sum, user) => sum + days.reduce((all, day) => all + on(counted, user, day), 0), 0);
    const active = users.flatMap(({ id }) => days.map((day) => facts.totals.get(id)?.get(day)?.activeSeconds ?? 0)).filter((seconds) => seconds > 0);
    const over = days.filter((day) => day < today);
    return {
        onTime: onTimeShare(users.flatMap(({ person }) => over.map((day) => facts.work.get(lower(person.username))?.days.get(day)))),
        followUps: count(facts.followUps),
        goals: goalsTogether(users.flatMap((user) => over.map((day) => reachedOn(facts.goals(user, day, Boolean(facts.totals.get(user.id)?.get(day)?.activeSeconds)), (key) => on(facts[key], user, day))))),
        calls: facts.calls && count(facts.calls),
        meetings: facts.meetings && count(facts.meetings),
        emails: count(facts.emails),
        activeSeconds: active.length ? Math.round(active.reduce((sum, seconds) => sum + seconds, 0) / active.length) : 0,
    };
}

/** The columns of the grid: the working days, and the days off with something on them; weeks (Monday to Sunday) for a long period. Pure. */
export function columnsOf(period: PulseDays, users: readonly PulseUser[], facts: TeamFacts, calendar: BusinessCalendar): PulseDays[] {
    const days = daysOf(period);
    if (days.length > DAY_COLUMNS) {
        return [...Map.groupBy(days, (day) => addDays(day, -weekdayOf(day))).values()].map((week) => ({ from: week[0], to: week.at(-1)! }));
    }
    const something = (day: string) => users.some(({ id, person }) => facts.totals.get(id)?.has(day) || facts.work.get(lower(person.username))?.days.has(day));
    return days.filter((day) => isBusinessDay(calendar, day) || something(day)).map((day) => ({ from: day, to: day }));
}

/** One cell for one or more people. Pure. */
export function cellOf(users: readonly PulseUser[], column: PulseDays, facts: TeamFacts, today: string): PulseCell {
    const days = daysOf(column);
    const own = days.length === 1;
    const due = users.flatMap(({ person }) => days.filter((day) => own || day < today).flatMap((day) => facts.work.get(lower(person.username))?.days.get(day) ?? []));
    const { activeSeconds } = workFigures(users, days, facts, today);
    return {
        total: due.reduce((sum, day) => sum + day.total, 0),
        onTime: due.reduce((sum, day) => sum + day.onTime, 0),
        activeSeconds,
        // Somebody who worked anyway wasn't away.
        away: activeSeconds === 0 && users.length > 0 && users.every((user) => days.every(user.awayOn)),
    };
}

/** How many people were active in each clock hour, on average, by day of the week. Pure. */
export function byHourOf(period: PulseDays, users: readonly PulseUser[], facts: TeamFacts, calendar: BusinessCalendar, clock: Clock): PulseTeamWork['byHour'] {
    const wall = (at: Date) => instantToZonedWallClock(at, clock.timeZone);
    const active = (day: string) => users.map(({ id }) => facts.totals.get(id)?.get(day)?.hours ?? {});
    const days = daysOf(period).filter((day) => isBusinessDay(calendar, day) || active(day).some((hours) => Object.keys(hours).length > 0));
    const open = days.flatMap((day) => openIntervalsOn(calendar, day)).flatMap(({ start, end }) => [Number(wall(start).slice(11, 13)), Number(wall(new Date(end.getTime() - 1)).slice(11, 13))]);
    const worked = days.flatMap((day) => active(day).flatMap((hours) => Object.entries(hours).filter(([, seconds]) => seconds >= HOUR_COUNTS_FROM).map(([hour]) => Number(hour))));
    const shown = [...open, ...worked];
    if (!shown.length) return { hours: [], days: [] };
    const first = Math.min(...shown);
    const hours = Array.from({ length: Math.max(...shown) - first + 1 }, (_, i) => first + i);
    const nowHour = Number(wall(clock.now).slice(11, 13));
    const weekdays = Map.groupBy(days, weekdayOf);
    return {
        hours,
        days: [...weekdays].sort(([a], [b]) => a - b).map(([weekday, dates]) => ({
            weekday,
            people: hours.map((hour) => {
                const over = dates.filter((day) => day < clock.day || hour <= nowHour);
                if (!over.length) return null;
                const count = over.reduce((sum, day) => sum + active(day).filter((theirs) => (theirs[hour] ?? 0) >= HOUR_COUNTS_FROM).length, 0);
                return Math.round((10 * count) / over.length) / 10;
            }),
        })),
    };
}

/** Everybody's rows. Pure. */
export function teamRows(users: readonly PulseUser[], columns: readonly PulseDays[], period: PulseDays, facts: TeamFacts, reminders: ReadonlyMap<string, Date>, { attention }: Pick<PulseSettings, 'attention'>, today: string): PulseTeamRow[] {
    const days = daysOf(period);
    return users.map((user) => {
        const figures = workFigures([user], days, facts, today);
        const late = facts.work.get(lower(user.person.username))?.late ?? 0;
        const slow = attention.onTimeBelow !== null && figures.onTime !== null && figures.onTime < attention.onTimeBelow;
        return {
            person: user.person,
            ...figures,
            cells: columns.map((column) => cellOf([user], column, facts, today)),
            late,
            needsHelp: slow || (attention.lateItems !== null && late >= attention.lateItems),
            remindedAt: reminders.get(lower(user.person.username))?.toISOString() ?? null,
        };
    });
}

// ── Reading ──────────────────────────────────────────────────────────────────

/** The counts by person, those of one person and day added up. */
function counted(rows: readonly DayCount[]): Counted {
    const people: Counted = new Map();
    for (const { username, day, count } of rows) {
        const theirs = people.get(lower(username)) ?? new Map<string, number>();
        theirs.set(day, (theirs.get(day) ?? 0) + count);
        people.set(lower(username), theirs);
    }
    return people;
}

/** A day's totals as they stood at a time of day (`HH:mm`). Pure. */
export const totalsUntil = (day: DayTotals, until: string): DayTotals => ({ ...day, activeSeconds: activeUntil(day.hours, until) });

/** What was counted on some days; with `until` (`HH:mm`), on the last of them only up to that time of day. */
export async function factsOf(users: readonly PulseUser[], { from, to }: PulseDays, clock: Clock, withBusy: boolean, until: string | null = null): Promise<TeamCounts> {
    const names = users.map(({ person }) => person.username);
    const [start, end] = [zonedStartOfDay(from, clock.timeZone), until ? zonedWallClockToInstant(`${to}T${until}`, clock.timeZone) : zonedStartOfDay(addDays(to, 1), clock.timeZone)];
    const [totals, work, busy, emails, followUps] = await Promise.all([
        totalsBetween(users.map(({ id }) => id), from, to, clock.now),
        workOf(names, from, to, clock),
        withBusy ? busyCounts(start, end, clock.now, clock.timeZone) : null,
        emailsBetween(names, start, end),
        followUpCounts(start, end, clock.timeZone),
    ]);
    return {
        totals: new Map([...Map.groupBy(totals, (row) => row.userId)].map(([id, rows]) => [id, new Map(rows.map((row) => [row.day, until && row.day === to ? totalsUntil(row, until) : row]))])),
        work,
        followUps: counted(followUps),
        emails: counted(emails.map(({ username, at }) => ({ username, day: zonedDayOf(at, clock.timeZone), count: 1 }))),
        calls: busy && counted(busy.filter((one) => one.kind === 'call')),
        meetings: busy && counted(busy.filter((one) => one.kind !== 'call')),
    };
}

/** Several people often look at the same team: they share one reading of what was counted for this long. */
const SHARED_MS = 30_000;
const shared = sharedRead<{ facts: TeamCounts; at: Date }>(SHARED_MS);

/** `factsOf` and when they were read. Never what one viewer may see and another may not: names of records aren't among them. */
const sharedFacts = (users: readonly PulseUser[], days: PulseDays, clock: Clock, withBusy: boolean, until: string | null = null) =>
    shared(JSON.stringify([users.map(({ id }) => id), days, clock.day, withBusy, until]), async () => ({ facts: await factsOf(users, days, clock, withBusy, until), at: clock.now }));

/** The people and the days asked for, with what was counted. 403 for somebody who sees nobody's activity. */
async function read(query: TeamQuery, viewer: AuthUser, now: Date) {
    const settings = await loadPulse();
    const sight = sightOf(viewer);
    assertSeesPeople(sight);
    if (!settings.enabled) throw HttpError.badRequest('Pulse is off.');
    const clock = clockAt(now);
    const { period, previous } = teamPeriod(query, clock.day, firstDayKept(settings, clock.day));
    const [everyone, calendar] = await Promise.all([peopleOf(sight), calendarBack(now, daysBetween(previous?.from ?? period.from, clock.day) + 1)]);
    const users = inTeam(everyone, query.team ?? null);
    // Goals aren't shared: who changes one sees it at once.
    const [{ facts, at }, goals] = await Promise.all([sharedFacts(users, period, clock, settings.record.meetings), loadGoalBook(settings, calendar, period.to)]);
    return { settings, clock, period, previous, everyone, calendar, users, facts: { ...facts, goals }, at };
}

/** GET /api/pulse/team. */
export async function teamWork(query: unknown, viewer: AuthUser, now = new Date()): Promise<PulseTeamWork> {
    const parsed = teamQuerySchema.parse(query ?? {});
    const { settings, clock, period, previous, everyone, calendar, users, facts, at } = await read(parsed, viewer, now);
    await noteView(viewer, { screen: 'team', team: parsed.team ?? null, people: users.length, ...period });
    const today = clock.day;
    // Today isn't over: the day it is held against counts only up to this time of day.
    const until = period.to === today ? instantToZonedWallClock(now, clock.timeZone).slice(11, 16) : null;
    const [before, reminders] = await Promise.all([
        previous && sharedFacts(users, previous, clock, settings.record.meetings, until),
        lastReminders(users.map(({ person }) => person.username), now),
    ]);
    // Half a day isn't held against the goal of a whole one.
    const goalsBefore: GoalBook = (user, day, worked) => (until !== null && day === previous?.to ? noGoals : facts.goals)(user, day, worked);
    const columns = columnsOf(period, users, facts, calendar);
    const modules = new Map<string, number>();
    for (const days of facts.totals.values()) {
        for (const day of days.values()) for (const [module, seconds] of Object.entries(day.modules)) modules.set(module, (modules.get(module) ?? 0) + seconds);
    }
    return {
        asOf: at.toISOString(),
        today,
        period,
        previous,
        columns,
        people: teamRows(users, columns, period, facts, reminders, settings, today),
        total: { ...workFigures(users, daysOf(period), facts, today), cells: columns.map((column) => cellOf(users, column, facts, today)) },
        before: previous && before && workFigures(users, daysOf(previous), { ...before.facts, goals: goalsBefore }, today),
        byHour: byHourOf(period, users, facts, calendar, clock),
        modules: [...modules].map(([module, value]) => ({ module, value })).sort((a, b) => b.value - a.value || a.module.localeCompare(b.module)),
        onTimeBelow: settings.attention.onTimeBelow,
        teams: teamsOf(everyone),
    };
}

// ── The file ─────────────────────────────────────────────────────────────────

const hoursOf = (seconds: number) => Math.round(seconds / 36) / 100;

/** The columns and rows of the exported file: one row a person, or one a person and day with something on it. Pure. */
export function teamTable(rows: 'people' | 'days', users: readonly PulseUser[], period: PulseDays, facts: TeamFacts, today: string): { columns: { header: string; width: number }[]; cells: TableCell[][] } {
    const days = daysOf(period);
    const lines = rows === 'people' ? users.map((user) => ({ user, days })) : days.flatMap((day) => users.map((user) => ({ user, days: [day] })));
    const cells = lines.flatMap((line): TableCell[][] => {
        const { person, id } = line.user;
        const figures = workFigures([line.user], line.days, facts, today);
        const work = facts.work.get(lower(person.username));
        const due = line.days.flatMap((day) => work?.days.get(day) ?? []);
        const sum = (pick: (day: (typeof due)[number]) => number) => due.reduce((all, day) => all + pick(day), 0);
        const totals = line.days.flatMap((day) => facts.totals.get(id)?.get(day) ?? []);
        const activeSeconds = totals.reduce((all, day) => all + day.activeSeconds, 0);
        const { onTime, followUps, goals, calls, meetings, emails } = figures;
        const total = sum((day) => day.total);
        if (rows === 'days' && !total && !followUps && !calls && !meetings && !emails && !totals.length) return [];
        return [
            [
                ...(rows === 'days' ? line.days : [period.from, period.to]),
                person.name,
                person.role,
                total,
                sum((day) => day.done),
                sum((day) => day.onTime),
                onTime ?? '',
                goals?.share ?? '',
                ...(rows === 'people' ? [work?.late ?? 0] : []),
                followUps,
                ...(calls === null || meetings === null ? [] : [calls, meetings]),
                emails,
                hoursOf(activeSeconds),
                ...(rows === 'people' ? [totals.filter((day) => day.activeSeconds > 0).length, hoursOf(figures.activeSeconds)] : []),
            ],
        ];
    });
    const column = (header: string, width = 12) => ({ header, width });
    return {
        columns: [
            ...(rows === 'days' ? [column('Day')] : [column('From'), column('To')]),
            column('Person', 26),
            column('Role', 22),
            column('Due'),
            column('Done'),
            column('Done on time', 14),
            column('On time %'),
            column('Goals %'),
            ...(rows === 'people' ? [column('Late now')] : []),
            column('Follow-ups'),
            ...(facts.calls ? [column('Calls'), column('Meetings')] : []),
            column('Emails'),
            column('Active hours', 14),
            ...(rows === 'people' ? [column('Days active'), column('Active hours a day', 18)] : []),
        ],
        cells,
    };
}

/** GET /api/pulse/team/export: the same numbers as an Excel file, audited like a list's export. 403 without the right to export. */
export async function exportTeamWork(res: Response, query: unknown, viewer: AuthUser, now = new Date()): Promise<void> {
    assertMayExport(viewer);
    const parsed = teamExportSchema.parse(query ?? {});
    const { clock, period, users, facts } = await read(parsed, viewer, now);
    const { columns, cells } = teamTable(parsed.rows, users, period, facts, clock.day);
    const rows = await sendTabularFile(res, {
        format: 'xlsx',
        stem: parsed.rows === 'days' ? 'Pulse team by day' : 'Pulse team',
        columns,
        batches: (async function* () {
            yield cells;
        })(),
    });
    void noteListExport({ username: viewer.username, module: 'pulse', rows, total: rows, truncated: false, selection: 'view', format: 'xlsx' });
}

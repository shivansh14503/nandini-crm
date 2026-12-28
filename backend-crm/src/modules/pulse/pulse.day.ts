import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { addDays, daysBetween, instantToZonedWallClock, zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import type { AuditRowLike } from '../audit/auditAdmin.present.js';
import { isBusinessDay } from '../business-hours/businessTime.js';
import { daySchema } from '../dashboards/dashboard.filters.js';
import { clockAt } from '../dashboards/screens/screen.context.js';
import { assertSeesDayOf, sameName } from './pulse.access.js';
import { busyBetween, tookPlace, type Busy } from './pulse.busy.js';
import { assertDaysKept, daysOf, firstDayKept } from './pulse.days.js';
import { emailsBetween } from './pulse.emails.js';
import { onePerRequest, ownChanges, presentEvents } from './pulse.events.js';
import { loadGoalBook } from './pulse.goals.js';
import { totalsBetween } from './pulse.history.js';
import { calendarBack, hoursOf, nowRows, stretchesOf, workdaysBefore } from './pulse.now.js';
import { oneself, peopleOf } from './pulse.people.js';
import { spansOf } from './pulse.record.js';
import { recordNames, type RecordNames } from './pulse.records.js';
import { recordReminders } from './pulse.remind.js';
import { loadPulse } from './pulse.setting.js';
import { GAP_MS, secondsOf, type Span } from './pulse.spans.js';
import { presentTaken, takenBetween } from './pulse.taken.js';
import { noteView } from './pulse.views.js';
import type { PulseDayRow, PulseDue, PulseFigure, PulseGoalFigure, PulseGoalKey, PulseMoment, PulsePersonDay, PulseTask } from './pulse.types.js';
import { followUpMoments, openWorkOf, workOf, type PersonWork } from './pulse.work.js';

/**
 * One person's day (Pulse, CRM-689): when they were active, what they opened and changed, their calls, meetings and emails,
 * what is still to do, and how that compares with their other days. Or several of their days (CRM-725): the same added up,
 * and each day along its hours.
 */

export const dayQuerySchema = z
    .object({ date: daySchema.optional(), from: daySchema.optional(), to: daySchema.optional() })
    .refine(({ from, to }) => Boolean(from) === Boolean(to), { message: 'Pick both the first and the last day.', path: ['to'] })
    .refine(({ from, to }) => !from || !to || from <= to, { message: 'The last day is before the first one.', path: ['to'] });

/** Working days before the day that say what is usual, and how many of them something must be known of. */
const USUAL_DAYS = 10;
const USUAL_AT_LEAST = 3;
/** Working days in the chart, the day itself included. */
const CHART_DAYS = 6;
const RECORDS_SHOWN = 8;
/** A record shown for less was only passed by. */
const OPENED_SECONDS = 5;
/** An import can write thousands of entries in one request. */
const CHANGES_READ = 4_000;
/** Of several days: how many entries are counted, and how many of the things they did are told one by one, the newest. */
const CHANGES_COUNTED = 50_000;
const MOMENTS_TOLD = 300;
const HOUR_MS = 3_600_000;

// ── Pure pieces ──────────────────────────────────────────────────────────────

/** The records somebody had open, one after the other: going from its page to its drawer or back is still the same visit. */
export function visitsOf(spans: readonly Span[]): { module: string; id: string; from: Date; to: Date }[] {
    const visits: { module: string; id: string; from: Date; to: Date }[] = [];
    let last: Span | null = null;
    for (const span of spans) {
        const visit = visits.at(-1);
        const goesOn = last !== null && visit && last.recordId === span.recordId && last.module === span.module && span.startedAt.getTime() - last.endedAt.getTime() <= GAP_MS;
        if (span.recordId && goesOn) visit.to = span.endedAt;
        else if (span.recordId) visits.push({ module: span.module, id: span.recordId, from: span.startedAt, to: span.endedAt });
        last = span;
    }
    return visits.filter(({ from, to }) => to.getTime() - from.getTime() >= OPENED_SECONDS * 1000);
}

/** Active seconds by record, the most first. */
export function timeByRecord(spans: readonly Span[]): { module: string; id: string; seconds: number }[] {
    const time = new Map<string, { module: string; id: string; seconds: number }>();
    for (const span of spans) {
        if (!span.recordId || span.state !== 'active') continue;
        const key = `${span.module}:${span.recordId}`;
        const entry = time.get(key) ?? { module: span.module, id: span.recordId, seconds: 0 };
        entry.seconds += secondsOf(span);
        time.set(key, entry);
    }
    return [...time.values()].filter(({ seconds }) => seconds > 0).sort((a, b) => b.seconds - a.seconds || a.id.localeCompare(b.id));
}

/** The average over the days something is known of, rounded; null with too few of them. */
export function usualOf(values: readonly number[]): number | null {
    return values.length >= USUAL_AT_LEAST ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
}

/** How many of `moments` fall on each day, only those before `until` (`HH:mm`) of it. */
export function countByDay(moments: readonly Date[], timeZone: string, until: string | null): Map<string, number> {
    const counts = new Map<string, number>();
    for (const moment of moments) {
        const wall = instantToZonedWallClock(moment, timeZone);
        if (until !== null && wall.slice(11, 16) >= until) continue;
        const day = wall.slice(0, 10);
        counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    return counts;
}

/** Active seconds up to a time of day (`HH:mm`), from the seconds of each clock hour. */
export function activeUntil(hours: Readonly<Record<string, number>>, until: string): number {
    const [hour, minute] = until.split(':').map(Number);
    return Math.round(Object.entries(hours).reduce((sum, [h, seconds]) => sum + (Number(h) < hour ? seconds : Number(h) === hour ? (seconds * minute) / 60 : 0), 0));
}

/** What was open when: the same record or part of the CRM without a break is one, idle or not. */
export function openOf(spans: readonly Span[]): { module: string; id: string | null; from: Date; to: Date }[] {
    const open: { module: string; id: string | null; from: Date; to: Date }[] = [];
    for (const { module, recordId: id, startedAt: from, endedAt: to } of spans) {
        const last = open.at(-1);
        if (last && last.module === module && last.id === id && last.to >= from) last.to = to > last.to ? to : last.to;
        else open.push({ module, id, from, to });
    }
    return open.filter(({ from, to }) => to > from);
}

/** Rows along the same clock hours: from the earliest of any day to the latest. */
export function alongSameHours<Row extends Pick<PulseDayRow, 'day' | 'hours'>>(rows: readonly Row[], timeZone: string): Row[] {
    const hourOf = (day: string, iso: string) => Math.round((Date.parse(iso) - zonedStartOfDay(day, timeZone).getTime()) / HOUR_MS);
    const from = Math.min(...rows.map(({ day, hours }) => hourOf(day, hours.from)));
    const to = Math.max(...rows.map(({ day, hours }) => hourOf(day, hours.to)));
    return rows.map((row) => {
        const start = zonedStartOfDay(row.day, timeZone).getTime();
        return { ...row, hours: { from: new Date(start + from * HOUR_MS).toISOString(), to: new Date(start + to * HOUR_MS).toISOString() } };
    });
}

/** Work that was due over some days: of a day that is over what was done on time and what wasn't, of today what is done by now. */
export function dueOver(work: PersonWork | undefined, days: readonly string[], today: string): PulseDue {
    return days.reduce(
        (sum, day) => {
            const { total = 0, done = 0, onTime = 0 } = work?.days.get(day) ?? {};
            return day === today ? { ...sum, total: sum.total + total, done: sum.done + done } : { total: sum.total + total, done: sum.done + onTime, late: sum.late + total - onTime };
        },
        { total: 0, done: 0, late: 0 },
    );
}

// ── Reading ──────────────────────────────────────────────────────────────────

const CHANGE_KEYS = { id: true, createdAt: true, requestId: true, module: true, route: true } as const;

/** What the person changed; a PDF they made of a record is told with what they took out (pulse.taken.ts). */
const theirChanges = (username: string, from: Date, to: Date) => ({ ...ownChanges([username], from, to), action: { not: 'PDF_GENERATED' } });

/** When the person changed something, one entry a request, the newest first. */
const changeKeys = async (username: string, from: Date, to: Date, take = CHANGES_READ) =>
    onePerRequest(await prisma.auditLog.findMany({ where: theirChanges(username, from, to), select: CHANGE_KEYS, orderBy: { id: 'desc' }, take }));

async function dayChanges(username: string, from: Date, to: Date): Promise<AuditRowLike[]> {
    return onePerRequest(await prisma.auditLog.findMany({ where: theirChanges(username, from, to), orderBy: { id: 'desc' }, take: CHANGES_READ }));
}

const changesById = (ids: readonly bigint[]): Promise<AuditRowLike[]> => prisma.auditLog.findMany({ where: { id: { in: [...ids] } }, orderBy: { id: 'desc' } });

const signIns = (username: string, from: Date, to: Date) =>
    prisma.auditLog.findMany({ where: { changedBy: username, action: 'LOGIN', impersonatorId: null, createdAt: { gte: from, lt: to } }, select: { id: true, createdAt: true }, orderBy: { id: 'desc' } });

/** What is left of today, as the viewer may read it. */
async function tasksOf(username: string, now: Date, viewer: AuthUser): Promise<PulseTask[]> {
    const items = await openWorkOf(username, clockAt(now));
    const [names, reminders] = await Promise.all([recordNames(items, viewer), recordReminders(username, now)]);
    return items.map(({ module, id, due, at, late, type }) => ({ record: names(module, id), type, due, at, late, remindedAt: reminders.get(`${module}:${id}`)?.toISOString() ?? null }));
}

const moment = (kind: PulseMoment['kind'], id: string, at: Date, over: Partial<PulseMoment> = {}): PulseMoment => ({ id: `${kind}:${id}`, kind, at: at.toISOString(), to: null, action: null, text: null, record: null, ...over });

const busyMoment = (names: RecordNames, now: Date) => (busy: Busy) =>
    moment(busy.kind, busy.activityId, busy.from, { to: (busy.to < now ? busy.to : now).toISOString(), record: names('activities', busy.activityId) });

/** GET /api/pulse/people/:username/day. 403 unless the viewer sees the person, or it is their own day and they may see that. */
export async function personDay(username: string, query: unknown, viewer: AuthUser, now = new Date()): Promise<PulsePersonDay> {
    const { date, from: first, to: last } = dayQuerySchema.parse(query ?? {});
    const settings = await loadPulse();
    if (!settings.enabled) throw HttpError.badRequest('Pulse is off.');
    assertSeesDayOf(viewer, username, settings.access);
    const clock = clockAt(now);
    const { day: today, timeZone } = clock;
    const from = first ?? date ?? today;
    const wanted = last ?? from;
    const firstDay = firstDayKept(settings, today);
    const period = { from, to: from <= today && wanted > today ? today : wanted };
    assertDaysKept(period, firstDay, today);
    const { to } = period;
    const single = from === to;
    const [user] = await peopleOf(oneself({ username }), username);
    if (!user) throw HttpError.notFound('This person is no longer active in the CRM.');
    const name = user.person.username;
    if (!sameName(name, viewer.username)) await noteView(viewer, { screen: 'day', person: user.person, ...period });

    const calendar = await calendarBack(now, daysBetween(from, today) + USUAL_DAYS * 3);
    // What is usual says how one day compares: several days are told as they are.
    const before = single ? workdaysBefore(calendar, from, USUAL_DAYS) : [];
    const since = before[0] ?? from;
    const start = zonedStartOfDay(from, timeZone);
    const end = zonedStartOfDay(addDays(to, 1), timeZone);
    const usualFrom = zonedStartOfDay(since, timeZone);

    const isToday = single && to === today;
    const withBusy = settings.record.meetings;
    const [spans, totals, busyAll, followUpsAll, emailsAll, goals, changesBefore, changesOfDay, changesOfDays, logins, taken, work, tasks, nowRow] = await Promise.all([
        spansOf([user.id], from, to),
        totalsBetween([user.id], since, to, now),
        withBusy ? busyBetween([name], usualFrom, end) : [],
        followUpMoments(name, usualFrom, end),
        emailsBetween([name], usualFrom, end),
        loadGoalBook(settings, calendar, to, user.id),
        single ? changeKeys(name, usualFrom, start) : [],
        single ? dayChanges(name, start, end) : [],
        single ? [] : changeKeys(name, start, end, CHANGES_COUNTED),
        signIns(name, start, end),
        takenBetween({ usernames: [name] }, start, end, { take: CHANGES_COUNTED }),
        workOf([name], from, to, clock),
        isToday ? tasksOf(name, now, viewer) : [],
        to === today ? nowRows([user], viewer, settings, clock, calendar).then((rows) => rows[0] ?? null) : null,
    ]);

    const busy = tookPlace(busyAll, now);
    const busyThen = busy.filter((one) => one.from >= start);
    const emails = emailsAll.filter((one) => one.at >= start);
    const followUps = followUpsAll.filter((at) => at >= start);
    const visits = visitsOf(spans);
    const time = timeByRecord(spans).slice(0, RECORDS_SHOWN);
    const open = single ? openOf(spans) : [];

    // What they did one by one: all of one day, the newest of several.
    const changeTimes = (single ? changesOfDay : changesOfDays).map((row) => row.createdAt);
    const times = [...changeTimes, ...visits.map((one) => one.from), ...busyThen.map((one) => one.from), ...emails.map((one) => one.at), ...logins.map((one) => one.createdAt), ...taken.map((one) => one.at)].sort((a, b) => b.getTime() - a.getTime());
    const tellFrom = single ? start : (times[MOMENTS_TOLD - 1] ?? start);
    const told = {
        changes: single ? changesOfDay : await changesById(changesOfDays.filter((row) => row.createdAt >= tellFrom).map((row) => row.id)),
        visits: visits.filter((one) => one.from >= tellFrom),
        busy: busyThen.filter((one) => one.from >= tellFrom),
        emails: emails.filter((one) => one.at >= tellFrom),
        logins: logins.filter((one) => one.createdAt >= tellFrom),
        taken: taken.filter((one) => one.at >= tellFrom),
    };
    const [names, changes, takenOut] = await Promise.all([
        recordNames(
            [
                ...busyThen.map((one) => ({ module: 'activities', id: one.activityId })),
                ...told.emails.flatMap(({ record }) => (record ? [record] : [])),
                ...told.visits,
                ...time,
                ...open.flatMap(({ module, id }) => (id ? [{ module, id }] : [])),
            ],
            viewer,
        ),
        presentEvents(told.changes, viewer),
        presentTaken(told.taken, viewer),
    ]);

    // Usual: the same count on the working days before, for today only up to this time of day.
    const until = isToday ? instantToZonedWallClock(now, timeZone).slice(11, 16) : null;
    const counted = (moments: readonly Date[], upTo: string | null) => countByDay(moments, timeZone, upTo);
    const isCall = (one: Busy) => one.kind === 'call';
    const began = (which: readonly Busy[]) => which.map((one) => one.from);
    const was = {
        calls: counted(began(busy.filter(isCall)), until),
        meetings: counted(began(busy.filter((one) => !isCall(one))), until),
        followUps: counted(followUpsAll, until),
        emails: counted(emailsAll.map((one) => one.at), until),
        changes: counted(changesBefore.map((row) => row.createdAt), until),
    };
    const did = {
        calls: counted(began(busyThen.filter(isCall)), null),
        meetings: counted(began(busyThen.filter((one) => !isCall(one))), null),
        followUps: counted(followUps, null),
        emails: counted(emails.map((one) => one.at), null),
        changes: counted(changeTimes, null),
    };
    const sum = (counts: ReadonlyMap<string, number>) => [...counts.values()].reduce((all, count) => all + count, 0);

    const totalsOn = new Map(totals.map((row) => [row.day, row]));
    // A day nothing is known of is a day off.
    const known = before.filter((one) => totalsOn.has(one) || Object.values(was).some((counts) => counts.has(one)));
    const figure = (key: keyof typeof did): PulseFigure => ({ value: sum(did[key]), usual: usualOf(known.map((one) => was[key].get(one) ?? 0)) });
    const activeOn = (one: string) => totalsOn.get(one)?.activeSeconds ?? 0;
    const days = daysOf(period);
    const asked = days.map((day) => goals(user, day, activeOn(day) > 0));
    const withGoal = (key: PulseGoalKey): PulseGoalFigure => ({ ...figure(key), goal: asked.reduce((all, day) => all + (day.get(key) ?? 0), 0) || null });
    const theirs = days.flatMap((day) => totalsOn.get(day) ?? []);
    const theirWork = work.get(name.trim().toLowerCase());

    const spansOn = Map.groupBy(spans, (span) => span.day);
    const busyOn = Map.groupBy(busyThen, (one) => zonedDayOf(one.from, timeZone));
    const didOn = (day: string) => Object.values(did).some((counts) => counts.has(day));
    const endOf = (one: Busy) => (one.to < now ? one.to : now).toISOString();
    const rows = days
        .filter((day) => single || isBusinessDay(calendar, day) || totalsOn.has(day) || didOn(day))
        .reverse()
        .map((day): PulseDayRow => {
            const stretches = [
                ...stretchesOf(spansOn.get(day) ?? []),
                ...(busyOn.get(day) ?? []).map((one) => ({ from: one.from.toISOString(), to: endOf(one), kind: 'busy' as const, label: names('activities', one.activityId).name })),
            ];
            // The graph of one day has a place for everything that happened on it, the newest first; a line of several only for the stretches.
            const at = single ? times : [];
            return {
                day,
                workday: isBusinessDay(calendar, day),
                hours: hoursOf(calendar, day, [...stretches, ...(at.length ? [{ from: at.at(-1)!.toISOString(), to: at[0].toISOString() }] : [])]),
                stretches,
                activeSeconds: activeOn(day),
                calls: withBusy ? (did.calls.get(day) ?? 0) : null,
                meetings: withBusy ? (did.meetings.get(day) ?? 0) : null,
                followUps: did.followUps.get(day) ?? 0,
                emails: did.emails.get(day) ?? 0,
                changes: did.changes.get(day) ?? 0,
            };
        });

    const moments: PulseMoment[] = [
        ...changes.map(({ id, at, action, summary, record }) => moment('change', id, new Date(at), { action, text: summary, record })),
        ...told.visits.map((visit) => moment('open', `${visit.id}@${visit.from.getTime()}`, visit.from, { to: visit.to.toISOString(), record: names(visit.module, visit.id) })),
        ...told.busy.map(busyMoment(names, now)),
        ...told.emails.map(({ id, at, subject, fromCrm, record }) => {
            const shown = record && names(record.module, record.id);
            return moment('email', id, at, { text: fromCrm && shown?.id ? subject : null, record: shown });
        }),
        // Where it was taken from is told even without a record: a list, a report.
        ...takenOut.map(({ kind, id, at, name: what, module, record }) => moment(kind, id, new Date(at), { text: what, record: record ?? names(module, null) })),
        ...told.logins.map((row) => moment('signin', String(row.id), row.createdAt)),
    ].sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));

    const modules = new Map<string, number>();
    for (const day of theirs) for (const [module, seconds] of Object.entries(day.modules)) modules.set(module, (modules.get(module) ?? 0) + seconds);
    return {
        asOf: now.toISOString(),
        today,
        period,
        person: user.person,
        detailsFrom: addDays(today, -settings.keep.detailDays),
        firstDay,
        now: nowRow,
        rows: single ? rows : alongSameHours(rows, timeZone),
        open: open.map(({ module, id, from: opened, to: left }) => ({ from: opened.toISOString(), to: left.toISOString(), module, record: id === null ? null : names(module, id) })),
        moments,
        momentsTotal: times.length,
        calls: withBusy ? withGoal('calls') : null,
        meetings: withBusy ? withGoal('meetings') : null,
        followUps: withGoal('followUps'),
        emails: figure('emails'),
        changes: figure('changes'),
        activeSeconds: {
            value: theirs.reduce((all, day) => all + day.activeSeconds, 0),
            usual: usualOf(before.flatMap((one) => (totalsOn.has(one) ? [until ? activeUntil(totalsOn.get(one)!.hours, until) : activeOn(one)] : []))),
        },
        recordsOpened: theirs.reduce((all, day) => all + day.recordsOpened, 0),
        due: isToday ? { ...dueOver(theirWork, days, today), late: theirWork?.late ?? 0 } : dueOver(theirWork, days, today),
        tasks,
        modules: [...modules].map(([module, value]) => ({ module, value })).sort((a, b) => b.value - a.value || a.module.localeCompare(b.module)),
        records: time.map(({ module, id, seconds }) => ({ record: names(module, id), seconds })),
        days: single ? [...before.slice(-(CHART_DAYS - 1)), from].map((day) => ({ day, activeSeconds: activeOn(day) })) : [],
    };
}

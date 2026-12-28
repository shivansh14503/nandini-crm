import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { addDays, instantToZonedWallClock, zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import type { AuditRowLike } from '../audit/auditAdmin.present.js';
import { isBusinessDay } from '../business-hours/businessTime.js';
import { daySchema } from '../dashboards/dashboard.filters.js';
import { clockAt } from '../dashboards/screens/screen.context.js';
import { assertSeesDayOf, sameName } from './pulse.access.js';
import { busyBetween, tookPlace, type Busy } from './pulse.busy.js';
import { emailsBetween } from './pulse.emails.js';
import { onePerRequest, ownChanges, presentEvents } from './pulse.events.js';
import { loadGoalBook } from './pulse.goals.js';
import { totalsBetween } from './pulse.history.js';
import { calendarBack, hoursOf, nowRows, stretchesOf, workdaysBefore } from './pulse.now.js';
import { oneself, peopleOf } from './pulse.people.js';
import { spansOf } from './pulse.record.js';
import { recordNames, type RecordNames } from './pulse.records.js';
import { recordReminders } from './pulse.remind.js';
import { loadPulse, TOTALS_KEPT_DAYS } from './pulse.setting.js';
import { GAP_MS, secondsOf, type Span } from './pulse.spans.js';
import { noteView } from './pulse.views.js';
import type { PulseFigure, PulseGoalFigure, PulseGoalKey, PulseMoment, PulsePersonDay, PulseTask } from './pulse.types.js';
import { followUpMoments, openWorkOf, workOf } from './pulse.work.js';

/**
 * One person's day (Pulse, CRM-689): when they were active, what they opened and changed, their calls, meetings and emails,
 * what is still to do, and how that compares with their other days.
 */

export const dayQuerySchema = z.object({ date: daySchema.optional() });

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

// ── Reading ──────────────────────────────────────────────────────────────────

const CHANGE_KEYS = { id: true, createdAt: true, requestId: true, module: true, route: true } as const;

/** When the person changed something, one moment a request. */
async function changeMoments(username: string, from: Date, to: Date): Promise<Date[]> {
    const rows = await prisma.auditLog.findMany({ where: ownChanges([username], from, to), select: CHANGE_KEYS, orderBy: { id: 'desc' }, take: CHANGES_READ });
    return onePerRequest(rows).map((row) => row.createdAt);
}

async function dayChanges(username: string, from: Date, to: Date): Promise<AuditRowLike[]> {
    return onePerRequest(await prisma.auditLog.findMany({ where: ownChanges([username], from, to), orderBy: { id: 'desc' }, take: CHANGES_READ }));
}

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
    const { date } = dayQuerySchema.parse(query ?? {});
    const settings = await loadPulse();
    if (!settings.enabled) throw HttpError.badRequest('Pulse is off.');
    assertSeesDayOf(viewer, username, settings.access);
    const clock = clockAt(now);
    const { day: today, timeZone } = clock;
    const day = date ?? today;
    const firstDay = addDays(today, -Math.max(TOTALS_KEPT_DAYS, settings.keep.detailDays));
    if (day > today || day < firstDay) throw HttpError.badRequest(day > today ? 'This day is still to come.' : 'Nothing is kept from that day.');
    const [user] = await peopleOf(oneself({ username }), username);
    if (!user) throw HttpError.notFound('This person is no longer active in the CRM.');
    const name = user.person.username;
    if (!sameName(name, viewer.username)) await noteView(viewer, { screen: 'day', person: user.person, day });

    const back = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000) + USUAL_DAYS * 3;
    const calendar = await calendarBack(now, back);
    const before = workdaysBefore(calendar, day, USUAL_DAYS);
    const since = before[0] ?? day;
    const start = zonedStartOfDay(day, timeZone);
    const end = zonedStartOfDay(addDays(day, 1), timeZone);
    const usualFrom = zonedStartOfDay(since, timeZone);

    const isToday = day === today;
    const withBusy = settings.record.meetings;
    const [spans, totals, busyAll, followUpsAll, emailsAll, goals, changesBefore, changeRows, logins, work, tasks, nowRow] = await Promise.all([
        spansOf([user.id], day),
        totalsBetween([user.id], since, day, now),
        withBusy ? busyBetween([name], usualFrom, end) : [],
        followUpMoments(name, usualFrom, end),
        emailsBetween([name], usualFrom, end),
        loadGoalBook(settings, calendar, day, user.id),
        changeMoments(name, usualFrom, start),
        dayChanges(name, start, end),
        signIns(name, start, end),
        workOf([name], day, day, clock),
        isToday ? tasksOf(name, now, viewer) : [],
        isToday ? nowRows([user], viewer, settings, clock, calendar).then((rows) => rows[0] ?? null) : null,
    ]);

    const busy = tookPlace(busyAll, now);
    const busyToday = busy.filter((one) => one.from >= start);
    const emails = emailsAll.filter((one) => one.at >= start);
    const visits = visitsOf(spans);
    const time = timeByRecord(spans).slice(0, RECORDS_SHOWN);
    const [names, changes] = await Promise.all([
        recordNames([...busyToday.map((one) => ({ module: 'activities', id: one.activityId })), ...emails.flatMap(({ record }) => (record ? [record] : [])), ...visits, ...time], viewer),
        presentEvents(changeRows, viewer),
    ]);

    // Usual: the same count on the working days before, for today only up to this time of day.
    const until = isToday ? instantToZonedWallClock(now, timeZone).slice(11, 16) : null;
    const counted = (moments: readonly Date[]) => countByDay(moments, timeZone, until);
    const was = {
        calls: counted(busy.filter((one) => one.kind === 'call').map((one) => one.from)),
        meetings: counted(busy.filter((one) => one.kind !== 'call').map((one) => one.from)),
        followUps: counted(followUpsAll),
        emails: counted(emailsAll.map((one) => one.at)),
        changes: counted(changesBefore),
    };
    const totalsOn = new Map(totals.map((row) => [row.day, row]));
    // A day nothing is known of is a day off.
    const known = before.filter((one) => totalsOn.has(one) || Object.values(was).some((counts) => counts.has(one)));
    const figure = (value: number, counts: Map<string, number>): PulseFigure => ({ value, usual: usualOf(known.map((one) => counts.get(one) ?? 0)) });
    const activeOn = (one: string) => totalsOn.get(one)?.activeSeconds ?? 0;
    const asked = goals(user, day, activeOn(day) > 0);
    const withGoal = (key: PulseGoalKey, value: number): PulseGoalFigure => ({ ...figure(value, was[key]), goal: asked.get(key) ?? null });
    const theirs = totalsOn.get(day);
    const due = work.get(name.trim().toLowerCase());
    const on = due?.days.get(day);

    const moments: PulseMoment[] = [
        ...changes.map(({ id, at, action, summary, record }) => moment('change', id, new Date(at), { action, text: summary, record })),
        ...visits.map((visit) => moment('open', `${visit.id}@${visit.from.getTime()}`, visit.from, { to: visit.to.toISOString(), record: names(visit.module, visit.id) })),
        ...busyToday.map(busyMoment(names, now)),
        ...emails.map(({ id, at, subject, fromCrm, record }) => {
            const shown = record && names(record.module, record.id);
            return moment('email', id, at, { text: fromCrm && shown?.id ? subject : null, record: shown });
        }),
        ...logins.map((row) => moment('signin', String(row.id), row.createdAt)),
    ].sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));

    const stretches = [
        ...stretchesOf(spans),
        ...busyToday.map((one) => ({ from: one.from.toISOString(), to: (one.to < now ? one.to : now).toISOString(), kind: 'busy' as const, label: names('activities', one.activityId).name })),
    ];
    return {
        asOf: now.toISOString(),
        today,
        day,
        workday: isBusinessDay(calendar, day),
        hours: hoursOf(calendar, day, [...stretches, ...moments.map(({ at, to }) => ({ from: at, to: to ?? at }))]),
        person: user.person,
        recorded: nowRow?.recorded ?? true,
        detailsFrom: addDays(today, -settings.keep.detailDays),
        firstDay,
        now: nowRow,
        stretches,
        moments,
        calls: withBusy ? withGoal('calls', busyToday.filter((one) => one.kind === 'call').length) : null,
        meetings: withBusy ? withGoal('meetings', busyToday.filter((one) => one.kind !== 'call').length) : null,
        followUps: withGoal('followUps', followUpsAll.filter((at) => at >= start).length),
        emails: figure(emails.length, was.emails),
        changes: figure(changes.length, was.changes),
        activeSeconds: {
            value: activeOn(day),
            usual: usualOf(before.flatMap((one) => (totalsOn.has(one) ? [until ? activeUntil(totalsOn.get(one)!.hours, until) : activeOn(one)] : []))),
        },
        recordsOpened: theirs?.recordsOpened ?? 0,
        due: isToday ? { total: on?.total ?? 0, done: on?.done ?? 0, late: due?.late ?? 0 } : { total: on?.total ?? 0, done: on?.onTime ?? 0, late: (on?.total ?? 0) - (on?.onTime ?? 0) },
        tasks,
        modules: Object.entries(theirs?.modules ?? {})
            .map(([module, value]) => ({ module, value }))
            .sort((a, b) => b.value - a.value || a.module.localeCompare(b.module)),
        records: time.map(({ module, id, seconds }) => ({ record: names(module, id), seconds })),
        days: [...before.slice(-(CHART_DAYS - 1)), day].map((one) => ({ day: one, activeSeconds: activeOn(one) })),
    };
}

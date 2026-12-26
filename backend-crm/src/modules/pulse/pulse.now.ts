import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { sharedRead } from '../../utils/sharedRead.js';
import { addDays, instantToZonedWallClock, zonedDayOf, zonedStartOfDay, zonedWallClockToInstant } from '../../utils/zonedTime.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { isBusinessDay, openIntervalsOn, type BusinessCalendar } from '../business-hours/businessTime.js';
import { clockAt, type Clock } from '../dashboards/screens/screen.context.js';
import { assertSeesPeople, sightOf } from './pulse.access.js';
import { busyBetween, runningAt, tookPlace, type Busy } from './pulse.busy.js';
import { latestChanges } from './pulse.events.js';
import { loadGoalBook, reachedOn, type DayGoals } from './pulse.goals.js';
import { acceptances } from './pulse.notice.js';
import { inTeam, peopleOf, teamsOf, type PulseUser } from './pulse.people.js';
import { spansOf } from './pulse.record.js';
import { recordNames, type RecordNames } from './pulse.records.js';
import { lastReminders } from './pulse.remind.js';
import { noteView } from './pulse.views.js';
import { loadPulse, type PulseSettings } from './pulse.setting.js';
import { GAP_MS, secondsOf, type Span } from './pulse.spans.js';
import type { PulseFlag, PulseHours, PulseNow, PulseNowRow, PulseShare, PulseState, PulseStretch } from './pulse.types.js';
import { followUpCounts, onTimeShare, workOf, type PersonWork } from './pulse.work.js';

/**
 * Pulse › Right now (CRM-688): one row per person with what they have open, their day so far, what is due and whether they
 * need attention. Who that is and why is worked out by `nowRow`, a pure function of what was read.
 */

export const nowQuerySchema = z.object({ team: z.string().trim().min(1).max(100).optional() });

/** Working days before today that are looked at for work that often isn't done on time, and on how many of them it takes. */
export const SLIPPING_DAYS = 3;
const SLIPPING_ON = 2;
const LATEST = 7;
/** How far back those working days are looked for. */
const LOOK_BACK = 30;
/** Hours the day strip shows when the business is closed. */
const DEFAULT_HOURS = { from: '09:00', to: '19:00' } as const;
const HOUR_MS = 3_600_000;

// ── One row ──────────────────────────────────────────────────────────────────

/** What a row is made of. */
export interface NowFacts {
    user: PulseUser;
    /** They accepted the notice. */
    recorded: boolean;
    /** Today's stretches, in order. */
    spans: readonly Span[];
    /** When they were last seen before today; null when that isn't known. */
    seenBefore: Date | null;
    /** Today's calls, meetings and visits, in order. */
    busy: readonly Busy[];
    work: PersonWork | undefined;
    /** Follow-ups made today. */
    followUps: number;
    /** Today's goals. */
    goals: DayGoals;
    remindedAt: Date | null;
}

export interface NowContext {
    clock: Clock;
    workday: boolean;
    /** The last working days before today. */
    workdays: readonly string[];
    settings: Pick<PulseSettings, 'attention'>;
    names: RecordNames;
}

/** Stretches of the same kind that follow each other, as one: the strip shows when somebody was active, not on what. Pure. */
export function stretchesOf(spans: readonly Span[]): PulseStretch[] {
    const stretches: PulseStretch[] = [];
    for (const { startedAt, endedAt, state } of spans) {
        const last = stretches.at(-1);
        const from = startedAt.toISOString();
        const to = endedAt.toISOString();
        if (last && last.kind === state && last.to >= from) last.to = to > last.to ? to : last.to;
        else stretches.push({ from, to, kind: state, label: null });
    }
    return stretches.filter((stretch) => stretch.to > stretch.from);
}

/** Since when the last stretches are idle without a break. */
function idleSince(spans: readonly Span[]): Date | null {
    let since: Date | null = null;
    for (const span of [...spans].reverse()) {
        if (span.state !== 'idle' || (since && since.getTime() - span.endedAt.getTime() > GAP_MS)) break;
        since = span.startedAt;
    }
    return since;
}

/** Whether little was done on time on most of the last working days; the share over all of them, else null. Pure. */
export function slippingShare(work: PersonWork | undefined, workdays: readonly string[], below: number | null): number | null {
    if (below === null || !work) return null;
    const days = workdays.map((day) => work.days.get(day));
    const poor = days.filter((day) => (onTimeShare([day]) ?? 100) < below).length;
    return poor >= SLIPPING_ON ? onTimeShare(days) : null;
}

/** One person's row. Pure. */
export function nowRow(facts: NowFacts, { clock, workday, workdays, settings: { attention }, names }: NowContext): PulseNowRow {
    const { user, spans, busy, work } = facts;
    const { now, day: today, timeZone } = clock;
    const last = spans.at(-1);
    const online = last !== undefined && now.getTime() - last.endedAt.getTime() <= GAP_MS;
    const away = user.awayOn(today);
    const state: PulseState = online ? last.state : away ? 'leave' : 'offline';
    const running = runningAt(busy, now);
    const since = state === 'active' ? last!.startedAt : state === 'idle' ? idleSince(spans) : (last?.endedAt ?? facts.seenBefore);
    const due = work?.days.get(today);
    const late = work?.late ?? 0;
    const onTime = slippingShare(work, workdays, attention.onTimeBelow);

    const flags: PulseFlag[] = [];
    if (!away) {
        const expected = attention.notSignedInBy !== null && instantToZonedWallClock(now, timeZone).slice(11, 16) >= attention.notSignedInBy;
        if (workday && expected && facts.recorded && !last && !busy.some((one) => one.from <= now)) flags.push('missing');
        if (state === 'idle' && !running && attention.idleMinutes !== null && since && now.getTime() - since.getTime() >= attention.idleMinutes * 60_000) flags.push('idle');
        if (attention.lateItems !== null && late >= attention.lateItems) flags.push('late');
        if (onTime !== null) flags.push('slipping');
    }

    const happened = tookPlace(busy, now);
    const begun = happened.filter(({ from }) => zonedDayOf(from, timeZone) === today);
    const took = happened.map(({ from, to, title, activityId }): PulseStretch => ({
        from: from.toISOString(),
        to: (to < now ? to : now).toISOString(),
        kind: 'busy',
        label: names('activities', activityId).id ? title : null,
    }));
    return {
        person: user.person,
        state,
        flags,
        recorded: facts.recorded,
        place: online ? { module: last.module, record: last.recordId ? names(last.module, last.recordId) : null } : null,
        since: since?.toISOString() ?? null,
        busy: running && { kind: running.kind, title: names('activities', running.activityId).id ? running.title : null, until: running.to.toISOString() },
        back: state === 'leave' && user.outUntil && user.outUntil >= today ? addDays(user.outUntil, 1) : null,
        day: [...stretchesOf(spans), ...took],
        activeSeconds: spans.reduce((sum, span) => sum + (span.state === 'active' ? secondsOf(span) : 0), 0),
        due: { total: due?.total ?? 0, done: due?.done ?? 0, late },
        goals: reachedOn(facts.goals, (key) => (key === 'followUps' ? facts.followUps : begun.filter(({ kind }) => (kind === 'call') === (key === 'calls')).length)),
        onTime,
        remindedAt: facts.remindedAt?.toISOString() ?? null,
    };
}

const FLAG_ORDER: readonly PulseFlag[] = ['missing', 'late', 'slipping', 'idle'];
const STATE_ORDER: readonly PulseState[] = ['active', 'idle', 'offline', 'leave'];

/** Those who need attention first, the most pressing reason before the others, then who is there, then by name. Pure. */
export function byNeed(a: PulseNowRow, b: PulseNowRow): number {
    const need = ({ flags }: PulseNowRow) => (flags.length ? Math.min(...flags.map((flag) => FLAG_ORDER.indexOf(flag))) : FLAG_ORDER.length);
    return need(a) - need(b) || STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || a.person.name.localeCompare(b.person.name);
}

/** How many active people have each module open, the most used first. Pure. */
export function modulesInUse(rows: readonly PulseNowRow[]): PulseShare[] {
    const use = new Map<string, number>();
    for (const { state, place } of rows) if (state === 'active' && place) use.set(place.module, (use.get(place.module) ?? 0) + 1);
    return [...use].map(([module, value]) => ({ module, value })).sort((a, b) => b.value - a.value || a.module.localeCompare(b.module));
}

// ── The hours of a day ───────────────────────────────────────────────────────

/** The whole hours a day's strip shows: the business hours, and whatever was recorded outside them. Pure. */
export function hoursOf(calendar: BusinessCalendar, day: string, recorded: readonly { from: string; to: string }[]): PulseHours {
    const open = openIntervalsOn(calendar, day);
    const wall = (time: string) => zonedWallClockToInstant(`${day}T${time}`, calendar.timeZone);
    const from = Math.min((open[0]?.start ?? wall(DEFAULT_HOURS.from)).getTime(), ...recorded.map((one) => Date.parse(one.from)));
    const to = Math.max((open.at(-1)?.end ?? wall(DEFAULT_HOURS.to)).getTime(), ...recorded.map((one) => Date.parse(one.to)));
    const start = zonedStartOfDay(day, calendar.timeZone).getTime();
    const end = zonedStartOfDay(addDays(day, 1), calendar.timeZone).getTime();
    const whole = (at: number, round: (value: number) => number) => start + round((at - start) / HOUR_MS) * HOUR_MS;
    return { from: new Date(Math.max(start, whole(from, Math.floor))).toISOString(), to: new Date(Math.min(end, whole(to, Math.ceil))).toISOString() };
}

/** The last `count` working days before `day`, the oldest first. Pure. */
export function workdaysBefore(calendar: BusinessCalendar, day: string, count: number): string[] {
    const days: string[] = [];
    for (let back = 1; back <= LOOK_BACK && days.length < count; back += 1) {
        const before = addDays(day, -back);
        if (isBusinessDay(calendar, before)) days.unshift(before);
    }
    return days;
}

/** The calendar of the days up to today: the business calendar holds the holidays from its start on. */
export const calendarBack = (now: Date, days: number): Promise<BusinessCalendar> => businessCalendar(new Date(now.getTime() - days * 86_400_000));

// ── Reading ──────────────────────────────────────────────────────────────────

/** When each of `userIds` was last seen before `day`: one step into the index a person, however much is stored of them. */
async function seenBefore(userIds: readonly number[], day: string): Promise<Map<number, Date>> {
    if (userIds.length === 0) return new Map();
    const rows = await prisma.$queryRaw<{ userId: number; endedAt: Date }[]>`
        SELECT u.[userId], x.[endedAt]
        FROM OPENJSON(${JSON.stringify(userIds)}) WITH ([userId] INT '$') u
        CROSS APPLY (SELECT TOP 1 s.[endedAt] FROM [dbo].[PulseSpan] s WHERE s.[userId] = u.[userId] AND s.[day] < ${day} ORDER BY s.[day] DESC, s.[startedAt] DESC) x`;
    return new Map(rows.map((row) => [row.userId, row.endedAt]));
}

/** What the rows of some people are made of, whoever looks at them. */
interface NowReading {
    clock: Clock;
    workdays: readonly string[];
    spans: Map<number, Span[]>;
    busy: Map<string, Busy[]>;
    work: Map<string, PersonWork>;
    /** Follow-ups made today, by username in lower case. */
    followUps: Map<string, number>;
    accepted: Map<number, Date>;
    seenBefore: Map<number, Date>;
}

async function readNow(users: readonly PulseUser[], settings: PulseSettings, clock: Clock, calendar: BusinessCalendar): Promise<NowReading> {
    const { day, timeZone } = clock;
    const ids = users.map((user) => user.id);
    const usernames = users.map(({ person }) => person.username);
    const workdays = workdaysBefore(calendar, day, SLIPPING_DAYS);
    const [start, end] = [zonedStartOfDay(day, timeZone), zonedStartOfDay(addDays(day, 1), timeZone)];
    const [spans, busy, work, followUps, accepted] = await Promise.all([
        spansOf(ids, day),
        settings.record.meetings ? busyBetween(usernames, start, end) : [],
        workOf(usernames, workdays[0] ?? day, day, clock),
        followUpCounts(start, end, timeZone),
        acceptances(settings.notice.text),
    ]);
    const spansBy = Map.groupBy(spans, (span) => span.userId);
    const absent = ids.filter((id) => !spansBy.has(id));
    return { clock, workdays, spans: spansBy, busy: Map.groupBy(busy, (one) => one.username), work, followUps: new Map(followUps.map(({ username, count }) => [username.trim().toLowerCase(), count])), accepted, seenBefore: await seenBefore(absent, day) };
}

/** The rows of `users` as `viewer` may see them: the names of records are theirs, the rest is the same for everybody. */
export async function nowRows(users: readonly PulseUser[], viewer: AuthUser, settings: PulseSettings, clock: Clock, calendar: BusinessCalendar, reading = readNow(users, settings, clock, calendar)): Promise<PulseNowRow[]> {
    const { spans, busy, work, followUps, accepted, seenBefore: before, workdays, clock: readAt } = await reading;
    const open = [...spans.values()].flatMap((theirs) => {
        const last = theirs.at(-1);
        return last?.recordId ? [{ module: last.module, id: last.recordId }] : [];
    });
    const [names, goals, reminders] = await Promise.all([
        recordNames([...open, ...[...busy.values()].flat().map((one) => ({ module: 'activities', id: one.activityId }))], viewer),
        loadGoalBook(settings, calendar, readAt.day),
        lastReminders(
            users.map(({ person }) => person.username),
            clock.now,
        ),
    ]);
    const context: NowContext = { clock: readAt, workday: isBusinessDay(calendar, readAt.day), workdays, settings, names };
    return users.map((user) =>
        nowRow(
            {
                user,
                recorded: accepted.has(user.id),
                spans: spans.get(user.id) ?? [],
                seenBefore: before.get(user.id) ?? null,
                busy: busy.get(user.person.username) ?? [],
                work: work.get(user.person.username.trim().toLowerCase()),
                followUps: followUps.get(user.person.username.trim().toLowerCase()) ?? 0,
                goals: goals(user, readAt.day, spans.has(user.id)),
                remindedAt: reminders.get(user.person.username.trim().toLowerCase()) ?? null,
            },
            context,
        ),
    );
}

/** Every open Right now asks again each 30 seconds: those who see the same people share one reading of them for this long. */
const SHARED_MS = 15_000;
const shared = sharedRead<NowReading>(SHARED_MS);

/** GET /api/pulse/now. 403 for somebody who sees nobody's activity. */
export async function pulseNow(query: unknown, viewer: AuthUser, now = new Date()): Promise<PulseNow> {
    const { team } = nowQuerySchema.parse(query ?? {});
    const settings = await loadPulse();
    const sight = sightOf(viewer);
    assertSeesPeople(sight);
    const clock = clockAt(now);
    const [everyone, calendar] = await Promise.all([peopleOf(sight), calendarBack(now, LOOK_BACK)]);
    const users = settings.enabled ? inTeam(everyone, team ?? null) : [];
    await noteView(viewer, { screen: 'now', team: team ?? null, people: users.length });
    const reading = shared(JSON.stringify([users.map(({ id }) => id), clock.day, settings.record.meetings, settings.notice.text]), () => readNow(users, settings, clock, calendar));
    const [{ clock: readAt }, rows, latest] = await Promise.all([
        reading,
        nowRows(users, viewer, settings, clock, calendar, reading),
        latestChanges(
            users.map(({ person }) => person.username),
            zonedStartOfDay(clock.day, ENV.BUSINESS_TIMEZONE),
            now,
            LATEST,
            viewer,
        ),
    ]);
    const people = new Map(users.map(({ person }) => [person.username.toLowerCase(), person]));
    return {
        asOf: readAt.now.toISOString(),
        day: clock.day,
        workday: isBusinessDay(calendar, clock.day),
        hours: hoursOf(
            calendar,
            clock.day,
            rows.flatMap((row) => row.day.filter((stretch) => stretch.kind !== 'busy')),
        ),
        people: rows.sort(byNeed),
        inUse: modulesInUse(rows),
        latest: latest.flatMap(({ username, ...event }) => {
            const person = people.get(username.toLowerCase());
            return person ? [{ ...event, person }] : [];
        }),
        teams: teamsOf(everyone),
    };
}

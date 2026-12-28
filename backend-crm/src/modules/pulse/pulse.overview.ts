import type { AuthUser } from '../../types/user.types.js';
import { sharedRead } from '../../utils/sharedRead.js';
import { addDays, daysBetween, zonedStartOfDay } from '../../utils/zonedTime.js';
import { isBusinessDay, type BusinessCalendar } from '../business-hours/businessTime.js';
import type { Clock } from '../dashboards/screens/screen.context.js';
import { asked, daysQuerySchema } from './pulse.asked.js';
import { busyCounts } from './pulse.busy.js';
import { emailsBetween } from './pulse.emails.js';
import { takenBy } from './pulse.exports.js';
import { calendarBack } from './pulse.now.js';
import { teamsOf, type PulseUser } from './pulse.people.js';
import { countKinds } from './pulse.taken.js';
import type { PulseOverview, PulseUsageLevel, PulseUsageRow, PulseWorkKind } from './pulse.types.js';
import { countedSince, usageFacts, usageRow, type UsageFacts } from './pulse.usage.js';
import { noteView } from './pulse.views.js';
import { followUpCounts } from './pulse.work.js';

/**
 * Pulse › Overview (CRM-730): everybody the viewer sees on one page. How many of them used the CRM and how much, their active
 * time day by day, what was done, and what left the CRM. Who used it how much is what CRM usage tells (pulse.usage.ts), what
 * left it what Exports and prints does (pulse.exports.ts).
 */

const overviewQuerySchema = daysQuerySchema('last_30_days');

const lower = (name: string) => name.trim().toLowerCase();

/** How often somebody did something. */
export interface Done {
    kind: PulseWorkKind;
    username: string;
    count: number;
}

// ── Pure ─────────────────────────────────────────────────────────────────────

/** How many people are at each level; whom it can't be told of is in none. */
export function levelsOf(rows: readonly Pick<PulseUsageRow, 'level'>[]): Record<PulseUsageLevel, number> {
    const at = (level: PulseUsageLevel) => rows.filter((row) => row.level === level).length;
    return { high: at('high'), medium: at('medium'), low: at('low'), inactive: at('inactive') };
}

/** Everybody's active time on each working day, and on a day off somebody was active on. */
export function activeByDay({ days, totals }: Pick<UsageFacts, 'days' | 'totals'>, calendar: BusinessCalendar): PulseOverview['days'] {
    return days.flatMap((day) => {
        const active = [...totals.values()].map((theirs) => theirs.get(day)?.activeSeconds ?? 0).filter((seconds) => seconds > 0);
        const workday = isBusinessDay(calendar, day);
        return workday || active.length ? [{ day, workday, activeSeconds: active.reduce((sum, seconds) => sum + seconds, 0), people: active.length }] : [];
    });
}

/** What `users` did, the most first. */
export function workDone(done: readonly Done[], users: readonly PulseUser[]): PulseOverview['work'] {
    const shown = new Set(users.map(({ person }) => lower(person.username)));
    const theirs = done.filter(({ username, count }) => count > 0 && shown.has(lower(username)));
    return [...Map.groupBy(theirs, ({ kind }) => kind)]
        .map(([kind, rows]) => ({ kind, count: rows.reduce((sum, { count }) => sum + count, 0), people: new Set(rows.map(({ username }) => lower(username))).size }))
        .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));
}

/** The records people created, changed and imported. */
const recordsDone = ({ traces }: Pick<UsageFacts, 'traces'>): Done[] =>
    [...traces.values()].flat().flatMap(({ day, username, created, changed, imported }): Done[] =>
        day === null
            ? []
            : [
                  { kind: 'created', username, count: created },
                  { kind: 'changed', username, count: changed },
                  { kind: 'imported', username, count: imported },
              ],
    );

// ── Reading ──────────────────────────────────────────────────────────────────

/** The follow-ups, calls, meetings and emails of some days; calls and meetings only `withBusy`. */
async function contactsDone(users: readonly PulseUser[], days: readonly string[], clock: Clock, withBusy: boolean): Promise<Done[]> {
    if (!days.length) return [];
    const [start, end] = [zonedStartOfDay(days[0], clock.timeZone), zonedStartOfDay(addDays(days.at(-1)!, 1), clock.timeZone)];
    const [followUps, busy, emails] = await Promise.all([
        followUpCounts(start, end, clock.timeZone),
        withBusy ? busyCounts(start, end, clock.now, clock.timeZone) : [],
        emailsBetween(
            users.map(({ person }) => person.username),
            start,
            end,
        ),
    ]);
    return [
        ...followUps.map(({ username, count }) => ({ kind: 'followUps' as const, username, count })),
        ...busy.map(({ kind, username, count }) => ({ kind: kind === 'call' ? ('calls' as const) : ('meetings' as const), username, count })),
        ...emails.map(({ username }) => ({ kind: 'emails' as const, username, count: 1 })),
    ];
}

/** Those who see the same people share one reading for this long. */
const SHARED_MS = 60_000;
const shared = sharedRead<{ facts: UsageFacts; at: Date; contacts: Done[] }>(SHARED_MS);

/** GET /api/pulse/overview. */
export async function pulseOverview(query: unknown, viewer: AuthUser, now = new Date()): Promise<PulseOverview> {
    const asks = await asked(overviewQuerySchema.parse(query ?? {}), viewer, now);
    const { settings, clock, period, team, everyone, users } = asks;
    await noteView(viewer, { screen: 'overview', team, people: users.length, ...period });
    const { meetings } = settings.record;
    const key = JSON.stringify([users.map(({ id }) => id), period, clock.day, meetings]);
    const [calendar, taken, { facts, at, contacts }] = await Promise.all([
        calendarBack(now, daysBetween(period.from, clock.day) + 1),
        takenBy(asks),
        shared(key, async () => {
            const usage = await usageFacts(users, period, clock);
            return { ...usage, contacts: await contactsDone(users, usage.facts.days, clock, meetings) };
        }),
    ]);
    const rows = users.map((user) => usageRow(user, facts, calendar, settings.levels, clock.day));
    const judged = rows.filter(({ level }) => level !== null);
    const days = activeByDay(facts, calendar);
    return {
        asOf: at.toISOString(),
        today: clock.day,
        period,
        since: countedSince(facts, period, calendar),
        limits: settings.levels,
        people: { total: rows.length, used: rows.filter((row) => row.days > 0).length, onLeave: rows.filter((row) => row.onLeave).length },
        activeSeconds: days.reduce((sum, day) => sum + day.activeSeconds, 0),
        averageSeconds: judged.length ? Math.round(judged.reduce((sum, row) => sum + row.activeSeconds, 0) / judged.length) : 0,
        levels: levelsOf(rows),
        days,
        work: workDone([...recordsDone(facts), ...contacts], users),
        taken: countKinds(taken.counts),
        teams: teamsOf(everyone),
    };
}

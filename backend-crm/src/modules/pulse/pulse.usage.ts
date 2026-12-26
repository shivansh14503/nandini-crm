import { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { fromDateOnly, toDateOnly } from '../../utils/mappers.js';
import { sharedRead } from '../../utils/sharedRead.js';
import { addDays, daysBetween, zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { isBusinessDay, type BusinessCalendar } from '../business-hours/businessTime.js';
import { clockAt, type Clock } from '../dashboards/screens/screen.context.js';
import { PERMISSION_MODULE_KEYS, type PermissionModule } from '../roles/permissions.js';
import { resolveRole } from '../roles/roleRegistry.js';
import { assertSeesPeople, sightOf } from './pulse.access.js';
import { totalsBetween } from './pulse.history.js';
import { acceptances } from './pulse.notice.js';
import { calendarBack } from './pulse.now.js';
import { inTeam, peopleOf, teamsOf, type PulseUser } from './pulse.people.js';
import { loadPulse, type PulseSettings } from './pulse.setting.js';
import type { DayTotals } from './pulse.spans.js';
import { daysOf, daysQuerySchema, firstDayKept, teamPeriod } from './pulse.team.js';
import type { PulseDays, PulseUsage, PulseUsageLevel, PulseUsageRow } from './pulse.types.js';
import { noteView } from './pulse.views.js';
import { businessDaySql, dayText } from './pulse.work.js';

/**
 * Pulse › CRM usage (CRM-714): who hardly uses the CRM, and which modules nobody opens. A day counts as used when the person
 * was active in the CRM, signed in or changed something on it; the last two are in the audit log, whether or not Pulse
 * recorded them (outside business hours, before they accepted the notice).
 */

const usageQuerySchema = daysQuerySchema('last_30_days');

/** Below these shares of the days somebody hardly or only sometimes uses the CRM. */
const HARDLY_BELOW = 0.25;
const SOMETIMES_BELOW = 0.6;

const lower = (name: string) => name.trim().toLowerCase();

// ── Modules ──────────────────────────────────────────────────────────────────

/** The parts of the CRM the screen counts, as `pulse.places.ts` names them, with the module whose list a role has to open for it; null = everybody has it. */
const USAGE_MODULES: readonly { key: string; needs: PermissionModule | null }[] = [...PERMISSION_MODULE_KEYS.map((key) => ({ key, needs: key })), { key: 'calendar', needs: 'activities' }, { key: 'reports', needs: null }];

/** The modules a role opens. */
const modulesOf = (role: string): string[] => {
    const { permissions } = resolveRole(role);
    return USAGE_MODULES.filter(({ needs }) => needs === null || (permissions[needs].view ?? 'none') !== 'none').map(({ key }) => key);
};

// ── What was counted ─────────────────────────────────────────────────────────

/** What the audit log knows of a person: a day they signed in or changed something on, or a module they changed something in. */
export interface Trace {
    username: string;
    day: string | null;
    module: string | null;
    /** Changes; 0 for a sign-in. */
    count: number;
    at: Date;
}

export interface Account {
    /** The day the account was made. */
    since: string;
    lastLoginAt: Date | null;
    invited: boolean;
}

export interface UsageFacts {
    /** The days that can be judged (`daysCounted`); the traces are theirs too. */
    days: readonly string[];
    totals: Map<number, Map<string, DayTotals>>;
    /** By username in lower case. */
    traces: Map<string, Trace[]>;
    /** The days Pulse recorded anybody's activity on. */
    recordedDays: ReadonlySet<string>;
    /** Who accepted the notice. */
    accepted: { has: (userId: number) => boolean };
    accounts: Map<number, Account>;
    seen: Map<number, Date>;
}

// ── Pure ─────────────────────────────────────────────────────────────────────

export const levelOf = (days: number, of: number): PulseUsageLevel => (days === 0 ? 'never' : days / of < HARDLY_BELOW ? 'hardly' : days / of < SOMETIMES_BELOW ? 'sometimes' : 'regularly');

/** The days that can be judged: from the first one something was recorded on. */
export function daysCounted(period: PulseDays, recordedDays: ReadonlySet<string>, today: string): string[] {
    const days = daysOf(period);
    const first = days.findIndex((day) => recordedDays.has(day) || day === today);
    return first === -1 ? [] : days.slice(first);
}

/** How somebody used the CRM. */
export function usageRow(user: PulseUser, facts: UsageFacts, calendar: BusinessCalendar, today: string): PulseUsageRow {
    const { days } = facts;
    const totals = facts.totals.get(user.id);
    const account = facts.accounts.get(user.id);
    const traces = facts.traces.get(lower(user.person.username)) ?? [];
    const active = days.flatMap((day) => (totals?.get(day)?.activeSeconds ? [{ ...totals.get(day)!, day }] : []));
    const used = new Set([...active, ...traces].flatMap(({ day }) => day ?? []));
    // Today isn't over, and nobody is missed on a day off, a day of leave, before they had an account or while Pulse was off.
    const there = days.filter((day) => day < today && facts.recordedDays.has(day) && isBusinessDay(calendar, day) && !user.awayOn(day) && account !== undefined && day >= account.since);
    const of = new Set([...used, ...there]).size;
    const recorded = facts.accepted.has(user.id);
    // Somebody whose pages aren't recorded may read a lot without a trace of it.
    const known = recorded || active.length > 0 || used.size === 0;
    const judged = !user.onLeave && known && of > 0;
    const opened = new Set([...active.flatMap((day) => Object.keys(day.modules).filter((module) => day.modules[module] > 0)), ...traces.map(({ module }) => module)]);
    const seen = [account?.lastLoginAt, facts.seen.get(user.id), ...traces.map(({ at }) => at)].filter((at): at is Date => Boolean(at)).map((at) => at.getTime());
    return {
        person: user.person,
        level: judged ? levelOf(used.size, of) : null,
        days: used.size,
        of,
        activeSeconds: active.length ? Math.round(active.reduce((sum, day) => sum + day.activeSeconds, 0) / active.length) : 0,
        changes: traces.reduce((sum, { day, count }) => sum + (day ? count : 0), 0),
        lastSeen: seen.length ? new Date(Math.max(...seen)).toISOString() : null,
        onLeave: user.onLeave,
        recorded,
        invited: account?.invited ?? false,
        modules: USAGE_MODULES.filter(({ key }) => opened.has(key)).map(({ key }) => key),
        unused: judged ? modulesOf(user.person.role).filter((key) => !opened.has(key)) : [],
    };
}

/** Who uses the CRM least first; whom it can't be told of last. */
export function leastFirst(a: PulseUsageRow, b: PulseUsageRow): number {
    const share = ({ level, days, of }: PulseUsageRow) => (level === null ? 2 : days / of);
    return share(a) - share(b) || (a.lastSeen ?? '').localeCompare(b.lastSeen ?? '') || a.person.name.localeCompare(b.person.name);
}

/** How many of the people who can open each module did; those nobody can open are left out. */
export function moduleUse(rows: readonly PulseUsageRow[]): NonNullable<PulseUsage['modules']> {
    return USAGE_MODULES.map(({ key }) => {
        const people = rows.filter((row) => row.modules.includes(key)).length;
        return { module: key, people, of: people + rows.filter((row) => row.unused.includes(key)).length };
    })
        .filter(({ of }) => of > 0)
        .sort((a, b) => a.people / a.of - b.people / b.of || b.of - a.of);
}

// ── Reading ──────────────────────────────────────────────────────────────────

/**
 * Sign-ins and changes between two moments. A save writes an entry for its record and more for what goes with it (a lead's
 * follow-up activity): only the first is a change of theirs, in that module. An import changes each record it fills.
 */
async function tracesBetween(from: Date, to: Date, timeZone: string): Promise<Trace[]> {
    const day = businessDaySql(Prisma.sql`[a].[createdAt]`, timeZone);
    const own = Prisma.sql`[a].[createdAt] >= ${from} AND [a].[createdAt] < ${to} AND [a].[impersonatorId] IS NULL`;
    const [changes, signIns] = await Promise.all([
        prisma.$queryRaw<Trace[]>(Prisma.sql`
            SELECT [m].[username], ${dayText('m')} AS [day], [m].[module], SUM([m].[count]) AS [count], MAX([m].[at]) AS [at]
            FROM (
                SELECT [r].[username], [r].[day], [r].[at], CASE WHEN [r].[main] = 1 THEN [r].[module] END AS [module], CASE WHEN [r].[main] = 1 THEN [r].[entries] ELSE 0 END AS [count]
                FROM (
                    SELECT [g].*, CASE WHEN [g].[route] LIKE '/api/' + [g].[module] + '%' OR [g].[route] LIKE '/api/import%' THEN 1 ELSE 0 END AS [main]
                    FROM (
                        SELECT [a].[changedBy] AS [username], ${day} AS [day], CASE [a].[entityType] WHEN 'SubOpportunity' THEN 'sub-opportunities' ELSE [a].[module] END AS [module], [a].[route],
                            COUNT(*) AS [entries], MAX([a].[createdAt]) AS [at]
                        FROM [dbo].[AuditLog] AS [a]
                        WHERE [a].[category] = 'DATA' AND ${own} AND ([a].[source] IS NULL OR [a].[source] <> 'JOB')
                        GROUP BY [a].[changedBy], ${day}, [a].[module], [a].[entityType], [a].[route]
                    ) AS [g]
                ) AS [r]
            ) AS [m]
            GROUP BY GROUPING SETS (([m].[username], [m].[day]), ([m].[username], [m].[module]))`),
        prisma.$queryRaw<Pick<Trace, 'username' | 'day' | 'at'>[]>(Prisma.sql`
            SELECT [s].[username], ${dayText('s')} AS [day], MAX([s].[at]) AS [at]
            FROM (SELECT [a].[changedBy] AS [username], ${day} AS [day], [a].[createdAt] AS [at] FROM [dbo].[AuditLog] AS [a] WHERE [a].[action] = 'LOGIN' AND ${own}) AS [s]
            GROUP BY [s].[username], [s].[day]`),
    ]);
    return [...changes, ...signIns.map((row) => ({ ...row, module: null, count: 0 }))];
}

/** When each of `userIds` last had the CRM open: one step into two indexes a person, however much is stored of them. */
async function lastSeen(userIds: readonly number[]): Promise<Map<number, Date>> {
    const rows = await prisma.$queryRaw<{ userId: number; at: Date | null }[]>`
        SELECT u.[userId], (SELECT MAX(x.[at]) FROM (VALUES
            ((SELECT TOP 1 s.[endedAt] FROM [dbo].[PulseSpan] s WHERE s.[userId] = u.[userId] ORDER BY s.[day] DESC, s.[startedAt] DESC)),
            ((SELECT TOP 1 d.[lastAt] FROM [dbo].[PulseDay] d WHERE d.[userId] = u.[userId] ORDER BY d.[day] DESC))
        ) x([at])) AS [at]
        FROM OPENJSON(${JSON.stringify(userIds)}) WITH ([userId] INT '$') u`;
    return new Map(rows.flatMap(({ userId, at }) => (at ? [[userId, at] as const] : [])));
}

async function factsOf(users: readonly PulseUser[], period: PulseDays, clock: Clock, notice: string): Promise<UsageFacts> {
    const ids = users.map(({ id }) => id);
    const between = { gte: fromDateOnly(period.from), lte: fromDateOnly(period.to) };
    // Writes the totals of days that have none yet: what was recorded is asked for after it.
    const totals = await totalsBetween(ids, period.from, period.to, clock.now);
    const recordedDays = new Set((await prisma.pulseDay.groupBy({ by: ['day'], where: { day: between } })).map(({ day }) => toDateOnly(day)));
    const days = daysCounted(period, recordedDays, clock.day);
    const [traces, accepted, accounts, seen] = await Promise.all([
        days.length ? tracesBetween(zonedStartOfDay(days[0], clock.timeZone), zonedStartOfDay(addDays(period.to, 1), clock.timeZone), clock.timeZone) : [],
        acceptances(notice),
        prisma.user.findMany({ where: { isActive: true, isGroupUser: false }, select: { id: true, createdAt: true, lastLoginAt: true, invitePending: true } }),
        lastSeen(ids),
    ]);
    return {
        days,
        totals: new Map([...Map.groupBy(totals, (row) => row.userId)].map(([id, rows]) => [id, new Map(rows.map((row) => [row.day, row]))])),
        traces: Map.groupBy(traces, ({ username }) => lower(username)),
        recordedDays,
        accepted,
        accounts: new Map(accounts.map(({ id, createdAt, lastLoginAt, invitePending }) => [id, { since: zonedDayOf(createdAt, clock.timeZone), lastLoginAt, invited: invitePending }])),
        seen,
    };
}

/** Weeks of use don't change by the minute: those who see the same people share one reading for this long. */
const SHARED_MS = 60_000;
const shared = sharedRead<{ facts: UsageFacts; at: Date }>(SHARED_MS);

/** GET /api/pulse/usage. 403 for somebody who sees nobody's activity. */
export async function crmUsage(query: unknown, viewer: AuthUser, now = new Date()): Promise<PulseUsage> {
    const { team, ...days } = usageQuerySchema.parse(query ?? {});
    const settings: PulseSettings = await loadPulse();
    const sight = sightOf(viewer);
    assertSeesPeople(sight);
    if (!settings.enabled) throw HttpError.badRequest('Pulse is off.');
    const clock = clockAt(now);
    const { period } = teamPeriod(days, clock.day, firstDayKept(settings, clock.day));
    const [everyone, calendar] = await Promise.all([peopleOf(sight), calendarBack(now, daysBetween(period.from, clock.day) + 1)]);
    const users = inTeam(everyone, team ?? null);
    await noteView(viewer, { screen: 'usage', team: team ?? null, people: users.length, ...period });
    const { facts, at } = await shared(JSON.stringify([users.map(({ id }) => id), period, clock.day, settings.notice.text]), async () => ({ facts: await factsOf(users, period, clock, settings.notice.text), at: clock.now }));
    const people = users.map((user) => usageRow(user, facts, calendar, clock.day)).sort(leastFirst);
    const [first] = facts.days;
    const missed = daysOf(period).filter((day) => first && day < first && isBusinessDay(calendar, day));
    return {
        asOf: at.toISOString(),
        today: clock.day,
        period,
        since: missed.length ? first : null,
        people: settings.record.pages ? people : people.map((row) => ({ ...row, modules: [], unused: [] })),
        modules: settings.record.pages ? moduleUse(people) : null,
        teams: teamsOf(everyone),
    };
}

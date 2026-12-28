import { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { fromDateOnly, toDateOnly } from '../../utils/mappers.js';
import { sharedRead } from '../../utils/sharedRead.js';
import { addDays, daysBetween, zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { isBusinessDay, type BusinessCalendar } from '../business-hours/businessTime.js';
import type { Clock } from '../dashboards/screens/screen.context.js';
import { PERMISSION_MODULE_KEYS, type PermissionModule } from '../roles/permissions.js';
import { resolveRole } from '../roles/roleRegistry.js';
import { asked, daysQuerySchema } from './pulse.asked.js';
import { daysOf } from './pulse.days.js';
import { totalsBetween } from './pulse.history.js';
import { calendarBack } from './pulse.now.js';
import { teamsOf, type PulseUser } from './pulse.people.js';
import type { DayTotals } from './pulse.spans.js';
import type { PulseDays, PulseLevelLimits, PulseUsage, PulseUsageLevel, PulseUsageRow } from './pulse.types.js';
import { noteView } from './pulse.views.js';
import { businessDaySql, dayText } from './pulse.work.js';

/**
 * Pulse › CRM usage (CRM-714): who hardly uses the CRM, and which modules nobody opens. How much somebody uses it goes by
 * the time they were active on an average working day (CRM-729). A day counts as used when they were active in the CRM,
 * signed in or changed something on it; the last two are in the audit log, whether or not Pulse recorded them (outside
 * business hours). The Overview (pulse.overview.ts) reads the same.
 */

const usageQuerySchema = daysQuerySchema('last_30_days');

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
    /** Records they created, changes to others, and records an import of theirs filled; 0 for a sign-in or a PDF. */
    created: number;
    changed: number;
    imported: number;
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
    accounts: Map<number, Account>;
    seen: Map<number, Date>;
}

// ── Pure ─────────────────────────────────────────────────────────────────────

/** How much somebody used the CRM: by the days they did, and the seconds they were active on an average working day. */
export function levelOf(days: number, average: number, { highMinutes, mediumMinutes }: PulseLevelLimits): PulseUsageLevel {
    if (days === 0) return 'inactive';
    return average >= highMinutes * 60 ? 'high' : average >= mediumMinutes * 60 ? 'medium' : 'low';
}

/** The days that can be judged: from the first one something was recorded on. */
export function daysCounted(period: PulseDays, recordedDays: ReadonlySet<string>, today: string): string[] {
    const days = daysOf(period);
    const first = days.findIndex((day) => recordedDays.has(day) || day === today);
    return first === -1 ? [] : days.slice(first);
}

/** How many changes traces are. */
const changesOf = (traces: readonly Trace[]) => traces.reduce((sum, { day, created, changed, imported }) => sum + (day ? created + changed + imported : 0), 0);

/** How somebody used the CRM. */
export function usageRow(user: PulseUser, facts: UsageFacts, calendar: BusinessCalendar, limits: PulseLevelLimits, today: string): PulseUsageRow {
    const { days } = facts;
    const totals = facts.totals.get(user.id);
    const account = facts.accounts.get(user.id);
    const traces = facts.traces.get(lower(user.person.username)) ?? [];
    const active = days.flatMap((day) => (totals?.get(day)?.activeSeconds ? [{ ...totals.get(day)!, day }] : []));
    const used = new Set([...active, ...traces].flatMap(({ day }) => day ?? []));
    // Today isn't over, so it is held against nobody unless it is the only day. Nobody is missed on a day off, a day of leave, before they had an account or while Pulse was off.
    const counts = (day: string) => (day === today ? days.length === 1 : facts.recordedDays.has(day));
    const there = days.filter((day) => counts(day) && isBusinessDay(calendar, day) && !user.awayOn(day) && account !== undefined && day >= account.since);
    const of = new Set([...used, ...there]).size;
    const judged = !user.onLeave && of > 0;
    const seconds = active.reduce((sum, day) => sum + day.activeSeconds, 0);
    const soFar = totals?.get(today)?.activeSeconds ?? 0;
    // A day that has only begun would pull the average of the others down.
    const average = Math.max(of ? seconds / of : 0, of > 1 && used.has(today) ? (seconds - soFar) / (of - 1) : 0);
    const opened = new Set([...active.flatMap((day) => Object.keys(day.modules).filter((module) => day.modules[module] > 0)), ...traces.map(({ module }) => module)]);
    const seen = [account?.lastLoginAt, facts.seen.get(user.id), ...traces.map(({ at }) => at)].filter((at): at is Date => Boolean(at)).map((at) => at.getTime());
    return {
        person: user.person,
        level: judged ? levelOf(used.size, average, limits) : null,
        days: used.size,
        of,
        activeSeconds: Math.round(average),
        changes: changesOf(traces),
        lastSeen: seen.length ? new Date(Math.max(...seen)).toISOString() : null,
        onLeave: user.onLeave,
        invited: account?.invited ?? false,
        modules: USAGE_MODULES.filter(({ key }) => opened.has(key)).map(({ key }) => key),
        unused: judged ? modulesOf(user.person.role).filter((key) => !opened.has(key)) : [],
    };
}

/** Who uses the CRM least first; whom it can't be told of last. */
export function leastFirst(a: PulseUsageRow, b: PulseUsageRow): number {
    const share = ({ days, of }: PulseUsageRow) => (of ? days / of : 0);
    return Number(a.level === null) - Number(b.level === null) || a.activeSeconds - b.activeSeconds || share(a) - share(b) || (a.lastSeen ?? '').localeCompare(b.lastSeen ?? '') || a.person.name.localeCompare(b.person.name);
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
 * follow-up activity): only the first is a change of theirs, in that module. An import says itself how many records it filled.
 */
async function tracesBetween(from: Date, to: Date, timeZone: string): Promise<Trace[]> {
    const day = businessDaySql(Prisma.sql`[a].[createdAt]`, timeZone);
    const filled = (key: 'created' | 'updated') => Prisma.sql`ISNULL(TRY_CAST(JSON_VALUE([a].[changesJson], ${Prisma.raw(`'$.${key}'`)}) AS INT), 0)`;
    const own = Prisma.sql`[a].[createdAt] >= ${from} AND [a].[createdAt] < ${to} AND [a].[impersonatorId] IS NULL`;
    const [changes, signIns] = await Promise.all([
        prisma.$queryRaw<Trace[]>(Prisma.sql`
            SELECT [m].[username], ${dayText('m')} AS [day], [m].[module], SUM([m].[created]) AS [created], SUM([m].[changed]) AS [changed], SUM([m].[imported]) AS [imported], MAX([m].[at]) AS [at]
            FROM (
                SELECT [r].[username], [r].[day], [r].[at], CASE WHEN [r].[main] = 1 OR [r].[import] = 1 THEN [r].[module] END AS [module],
                    CASE WHEN [r].[main] = 1 THEN [r].[created] ELSE 0 END AS [created], CASE WHEN [r].[main] = 1 THEN [r].[changed] ELSE 0 END AS [changed], [r].[imported]
                FROM (
                    SELECT [g].*, CASE WHEN [g].[route] LIKE '/api/' + [g].[module] + '%' THEN 1 ELSE 0 END AS [main], CASE WHEN [g].[route] LIKE '/api/import%' THEN 1 ELSE 0 END AS [import]
                    FROM (
                        SELECT [a].[changedBy] AS [username], ${day} AS [day], CASE [a].[entityType] WHEN 'SubOpportunity' THEN 'sub-opportunities' ELSE [a].[module] END AS [module], [a].[route],
                            SUM(CASE WHEN [a].[action] = 'CREATE' THEN 1 ELSE 0 END) AS [created],
                            SUM(CASE WHEN [a].[action] IN ('CREATE', 'IMPORT', 'PDF_GENERATED') THEN 0 ELSE 1 END) AS [changed],
                            SUM(CASE WHEN [a].[action] = 'IMPORT' AND ISJSON([a].[changesJson]) = 1 THEN ${filled('created')} + ${filled('updated')} ELSE 0 END) AS [imported], MAX([a].[createdAt]) AS [at]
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
    return [...changes, ...signIns.map((row) => ({ ...row, module: null, created: 0, changed: 0, imported: 0 }))];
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

async function factsOf(users: readonly PulseUser[], period: PulseDays, clock: Clock): Promise<UsageFacts> {
    const ids = users.map(({ id }) => id);
    const between = { gte: fromDateOnly(period.from), lte: fromDateOnly(period.to) };
    // Writes the totals of days that have none yet: what was recorded is asked for after it.
    const totals = await totalsBetween(ids, period.from, period.to, clock.now);
    const recordedDays = new Set((await prisma.pulseDay.groupBy({ by: ['day'], where: { day: between } })).map(({ day }) => toDateOnly(day)));
    const days = daysCounted(period, recordedDays, clock.day);
    const [traces, accounts, seen] = await Promise.all([
        days.length ? tracesBetween(zonedStartOfDay(days[0], clock.timeZone), zonedStartOfDay(addDays(period.to, 1), clock.timeZone), clock.timeZone) : [],
        prisma.user.findMany({ where: { isActive: true, isGroupUser: false }, select: { id: true, createdAt: true, lastLoginAt: true, invitePending: true } }),
        lastSeen(ids),
    ]);
    return {
        days,
        totals: new Map([...Map.groupBy(totals, (row) => row.userId)].map(([id, rows]) => [id, new Map(rows.map((row) => [row.day, row]))])),
        traces: Map.groupBy(traces, ({ username }) => lower(username)),
        recordedDays,
        accounts: new Map(accounts.map(({ id, createdAt, lastLoginAt, invitePending }) => [id, { since: zonedDayOf(createdAt, clock.timeZone), lastLoginAt, invited: invitePending }])),
        seen,
    };
}

/** Weeks of use don't change by the minute: those who see the same people share one reading for this long. */
const SHARED_MS = 60_000;
const shared = sharedRead<{ facts: UsageFacts; at: Date }>(SHARED_MS);

/** What is known of how `users` used the CRM, and when it was read. */
export const usageFacts = (users: readonly PulseUser[], period: PulseDays, clock: Clock): Promise<{ facts: UsageFacts; at: Date }> =>
    shared(JSON.stringify([users.map(({ id }) => id), period, clock.day]), async () => ({ facts: await factsOf(users, period, clock), at: clock.now }));

/** The first day that can be judged, when working days of the period come before it. Pure. */
export function countedSince({ days: [first] }: Pick<UsageFacts, 'days'>, period: PulseDays, calendar: BusinessCalendar): string | null {
    return first && daysOf(period).some((day) => day < first && isBusinessDay(calendar, day)) ? first : null;
}

/** GET /api/pulse/usage. */
export async function crmUsage(query: unknown, viewer: AuthUser, now = new Date()): Promise<PulseUsage> {
    const { settings, clock, period, team, everyone, users } = await asked(usageQuerySchema.parse(query ?? {}), viewer, now);
    await noteView(viewer, { screen: 'usage', team, people: users.length, ...period });
    const [calendar, { facts, at }] = await Promise.all([calendarBack(now, daysBetween(period.from, clock.day) + 1), usageFacts(users, period, clock)]);
    const people = users.map((user) => usageRow(user, facts, calendar, settings.levels, clock.day)).sort(leastFirst);
    return {
        asOf: at.toISOString(),
        today: clock.day,
        period,
        since: countedSince(facts, period, calendar),
        limits: settings.levels,
        people: settings.record.pages ? people : people.map((row) => ({ ...row, modules: [], unused: [] })),
        modules: settings.record.pages ? moduleUse(people) : null,
        teams: teamsOf(everyone),
    };
}

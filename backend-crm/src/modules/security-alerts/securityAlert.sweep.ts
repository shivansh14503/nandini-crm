import { randomUUID } from 'node:crypto';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { isRedisReady, redis } from '../../config/redis.js';
import { Prisma } from '../../generated/prisma/client.js';
import { moduleTitle } from '../../services/auditCatalog.js';
import { zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { loadAlertRules, type AlertRules } from './alertRules.setting.js';
import { farMoreThanUsual, opensByModuleSql, recordOpensSql, usualOpens, type OpensRow } from './recordOpens.js';
import { ALERT_SAMPLE_MAX, failedSignInsTitle, manyRecordsTitle, massDeletesTitle } from './rules.js';
import { securityAlertService, type RaiseAlertInput } from './securityAlert.service.js';

/**
 * The security alert sweep (SEC-12): every SWEEP_MS each API and worker process recounts the last `windowMinutes` of the
 * audit log for the counted rules and raises an alert for every subject at or over the threshold:
 *   - failed sign-ins: LOGIN_FAILED entries for a wrong password or a locked account (the attacks; deactivated, invited,
 *     expired and session-limit refusals are not), grouped by IP;
 *   - deletes: DELETE entries of CRM records (category DATA), grouped by who deleted them, leaving out the occurrences
 *     a recurring series' delete or edit removed in the same request (one click on "Delete all" of a daily series writes
 *     ~92 entries); the series' own entry still counts one;
 *   - records opened (CRM-712): not from the audit log but from the day's `RecordOpen` rows, against the person's usual day
 *     (recordOpens.ts). One alert a person and day.
 * A sliding `createdAt` window with no id watermark (import entries are back-dated, so a watermark would miss them).
 * Queued audit entries carry the time they were queued as their `createdAt` (audit.service.ts `enqueue`), so a backlog
 * flushed after an audit worker outage lands at the real times, not as one burst; an entry that arrives after its window
 * has passed is no longer counted here, but while Redis is up (the only time a queue backlog can build) the sign-in
 * counter in securityAlert.signals.ts already counted those failures as they happened: the sweep is the fallback for
 * when Redis is down. Each sweep re-counts the same window; the raise skips a subject whose alert of the rule is younger
 * than the cooldown or the window (whichever is longer), so the same events never alert twice, and the unique dedupe
 * key absorbs concurrent raises. With Redis up one process sweeps per minute (`secalert:sweep` lock); without it every
 * process sweeps.
 */

export const SWEEP_MS = 60 * 1000;
export const SWEEP_LOCK_KEY = 'secalert:sweep';
const SWEEP_LOCK_SECONDS = 55;

/** LOGIN_FAILED reasons that count as an attack (auth.service.ts loginUser). */
export const ATTACK_SIGN_IN_REASONS = ['Wrong password', 'Account locked'] as const;

/** A LOGIN_FAILED entry whose reason is one of the attacks (the count and its samples use the same predicate). */
const attackReasonSql = Prisma.sql`(CASE WHEN ISJSON(a.[changesJson]) = 1 THEN JSON_VALUE(a.[changesJson], '$.reason') END) IN (${Prisma.join([...ATTACK_SIGN_IN_REASONS])})`;

/**
 * Not an Activity occurrence removed by a recurring series' delete or edit: those share the request id of the series'
 * own DELETE / UPDATE entry (activity.series.ts `remove` / `editSeries`). An entry without a request id still counts.
 * The EXISTS reads `AuditLog` by `[requestId]`.
 */
const NOT_SERIES_OCCURRENCE_DELETE = Prisma.sql`NOT (a.[entityType] = ${'Activity'} AND a.[requestId] IS NOT NULL AND EXISTS (
            SELECT 1 FROM [dbo].[AuditLog] s
            WHERE s.[requestId] = a.[requestId] AND s.[entityType] = ${'ActivitySeries'} AND s.[action] IN (${'DELETE'}, ${'UPDATE'})))`;

/** The deletes one person made in [start, end) that the mass deletes rule counts. */
const countedDeletesSql = (start: Date, end: Date) =>
    Prisma.sql`a.[action] = ${'DELETE'} AND a.[category] = ${'DATA'} AND a.[createdAt] >= ${start} AND a.[createdAt] < ${end}
          AND ${NOT_SERIES_OCCURRENCE_DELETE}`;

interface SubjectRow {
    subject: string | null;
    count: number | bigint;
    first: Date;
    last: Date;
}

export interface SweepDeps {
    queryRaw<T>(query: Prisma.Sql): Promise<T[]>;
    loadRules(): Promise<AlertRules>;
    raise(input: RaiseAlertInput): Promise<unknown>;
    /** True when this process may sweep now (the Redis lock), else false. */
    claim(): Promise<boolean>;
    now(): Date;
}

const toCount = (value: number | bigint | string) => Number(value);
const moduleCounts = (rows: readonly { module: string; count: number | bigint }[]) => rows.map((m) => ({ module: m.module, label: moduleTitle(m.module) ?? m.module, count: toCount(m.count) }));
const windowStartOf = (now: Date, minutes: number) => new Date(now.getTime() - minutes * 60_000);

/** IPs with at least `threshold` attack sign-in failures in [start, end). */
export function failedSignInsSql(start: Date, end: Date, threshold: number): Prisma.Sql {
    return Prisma.sql`
        SELECT a.[ipAddress] AS [subject], COUNT(*) AS [count], MIN(a.[createdAt]) AS [first], MAX(a.[createdAt]) AS [last]
        FROM [dbo].[AuditLog] a
        WHERE a.[action] = ${'LOGIN_FAILED'} AND a.[createdAt] >= ${start} AND a.[createdAt] < ${end}
          AND a.[ipAddress] IS NOT NULL
          AND ${attackReasonSql}
        GROUP BY a.[ipAddress]
        HAVING COUNT(*) >= ${threshold}`;
}

/** The newest attack sign-in failures from one IP in [start, end): the alert's accounts tried and sample entries. */
export function failedSignInSamplesSql(ip: string, start: Date, end: Date): Prisma.Sql {
    return Prisma.sql`
            SELECT TOP (${ALERT_SAMPLE_MAX}) a.[id], a.[changedBy]
            FROM [dbo].[AuditLog] a
            WHERE a.[action] = ${'LOGIN_FAILED'} AND a.[ipAddress] = ${ip} AND a.[createdAt] >= ${start} AND a.[createdAt] < ${end}
              AND ${attackReasonSql}
            ORDER BY a.[id] DESC`;
}

/** People who deleted at least `threshold` CRM records in [start, end) (series occurrences left out, see above). */
export function massDeletesSql(start: Date, end: Date, threshold: number): Prisma.Sql {
    return Prisma.sql`
        SELECT a.[changedBy] AS [subject], COUNT(*) AS [count], MIN(a.[createdAt]) AS [first], MAX(a.[createdAt]) AS [last]
        FROM [dbo].[AuditLog] a
        WHERE ${countedDeletesSql(start, end)}
        GROUP BY a.[changedBy]
        HAVING COUNT(*) >= ${threshold}`;
}

async function failedSignIns(deps: SweepDeps, rules: AlertRules, now: Date): Promise<number> {
    const { threshold, windowMinutes } = rules.failedSignIns;
    const start = windowStartOf(now, windowMinutes);
    const subjects = await deps.queryRaw<SubjectRow>(failedSignInsSql(start, now, threshold));
    let raised = 0;
    for (const row of subjects) {
        if (!row.subject) continue;
        const samples = await deps.queryRaw<{ id: bigint | string; changedBy: string }>(failedSignInSamplesSql(row.subject, start, now));
        const count = toCount(row.count);
        await deps.raise({
            rule: 'failed_sign_ins',
            subjectKey: row.subject,
            title: failedSignInsTitle(count, row.subject, windowMinutes),
            details: {
                ip: row.subject,
                windowMinutes,
                threshold,
                usernames: [...new Set(samples.map((s) => s.changedBy))],
                sampleAuditIds: samples.map((s) => String(s.id)),
            },
            eventCount: count,
            windowStart: start,
            windowEnd: now,
        });
        raised++;
    }
    return raised;
}

async function massDeletes(deps: SweepDeps, rules: AlertRules, now: Date): Promise<number> {
    const { threshold, windowMinutes } = rules.deletes;
    const start = windowStartOf(now, windowMinutes);
    const subjects = await deps.queryRaw<SubjectRow>(massDeletesSql(start, now, threshold));
    let raised = 0;
    for (const row of subjects) {
        if (!row.subject) continue;
        const where = Prisma.sql`a.[changedBy] = ${row.subject} AND ${countedDeletesSql(start, now)}`;
        const [modules, samples] = await Promise.all([
            deps.queryRaw<{ module: string; count: number | bigint }>(Prisma.sql`
                SELECT a.[module], COUNT(*) AS [count] FROM [dbo].[AuditLog] a WHERE ${where} GROUP BY a.[module] ORDER BY COUNT(*) DESC`),
            deps.queryRaw<{ id: bigint | string }>(Prisma.sql`SELECT TOP (${ALERT_SAMPLE_MAX}) a.[id] FROM [dbo].[AuditLog] a WHERE ${where} ORDER BY a.[id] DESC`),
        ]);
        const count = toCount(row.count);
        await deps.raise({
            rule: 'mass_deletes',
            subjectKey: row.subject,
            title: massDeletesTitle(count, row.subject, windowMinutes),
            details: {
                username: row.subject,
                windowMinutes,
                threshold,
                modules: moduleCounts(modules),
                sampleAuditIds: samples.map((s) => String(s.id)),
            },
            eventCount: count,
            windowStart: start,
            windowEnd: now,
            actor: row.subject,
        });
        raised++;
    }
    return raised;
}

async function manyRecords(deps: SweepDeps, rules: AlertRules, now: Date): Promise<number> {
    const rule = rules.recordsOpened;
    const day = zonedDayOf(now, ENV.BUSINESS_TIMEZONE);
    let raised = 0;
    for (const row of await deps.queryRaw<OpensRow>(recordOpensSql(day, rule.records))) {
        const count = toCount(row.count);
        const usual = usualOpens(toCount(row.pastCount), toCount(row.pastDays));
        if (!farMoreThanUsual(count, usual, rule)) continue;
        const modules = await deps.queryRaw<{ module: string; count: number | bigint }>(opensByModuleSql(day, row.userId));
        await deps.raise({
            rule: 'many_records',
            subjectKey: row.username,
            onceSince: zonedStartOfDay(day, ENV.BUSINESS_TIMEZONE),
            title: manyRecordsTitle(count, row.username, usual),
            details: {
                username: row.username,
                threshold: rule.records,
                timesUsual: rule.timesUsual,
                usual: usual === null ? null : Math.round(usual),
                day,
                modules: moduleCounts(modules),
            },
            eventCount: count,
            windowStart: row.first,
            windowEnd: row.last,
            actor: row.username,
        });
        raised++;
    }
    return raised;
}

/** One sweep: the counted rules that are on. Never throws (logs); returns how many subjects were over a threshold. */
export async function sweepOnce(deps: SweepDeps): Promise<number> {
    try {
        if (!(await deps.claim())) return 0;
        const rules = await deps.loadRules();
        const now = deps.now();
        let found = 0;
        if (rules.failedSignIns.enabled) found += await failedSignIns(deps, rules, now);
        if (rules.deletes.enabled) found += await massDeletes(deps, rules, now);
        if (rules.recordsOpened.enabled) found += await manyRecords(deps, rules, now);
        return found;
    } catch (err) {
        logger.error({ err: (err as Error).message }, 'Security alert sweep failed');
        return 0;
    }
}

/** The Redis lock: one process sweeps per minute. Without Redis every process sweeps (the dedupe key absorbs it). */
async function claimSweep(): Promise<boolean> {
    if (!isRedisReady()) return true;
    try {
        return (await redis.set(SWEEP_LOCK_KEY, randomUUID(), 'EX', SWEEP_LOCK_SECONDS, 'NX')) === 'OK';
    } catch {
        return true;
    }
}

const liveDeps: SweepDeps = {
    queryRaw: <T>(query: Prisma.Sql) => prisma.$queryRaw<T[]>(query),
    loadRules: loadAlertRules,
    raise: (input) => securityAlertService.raise(input),
    claim: claimSweep,
    now: () => new Date(),
};

let sweepTimer: NodeJS.Timeout | undefined;
let sweeping = false;

async function tick(): Promise<void> {
    if (sweeping) return;
    sweeping = true;
    try {
        await sweepOnce(liveDeps);
    } finally {
        sweeping = false;
    }
}

/** In the API and the standalone worker, from start-up: a sweep now and every SWEEP_MS. */
export function startSecurityAlertSweep(): void {
    void tick();
    if (sweepTimer) return;
    sweepTimer = setInterval(() => void tick(), SWEEP_MS);
    sweepTimer.unref();
}

/** At shutdown, before the workers stop. */
export function stopSecurityAlertSweep(): void {
    clearInterval(sweepTimer);
    sweepTimer = undefined;
}

import { randomUUID } from 'node:crypto';
import { prisma } from '../../config/prisma.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import { runWithAuditOrigin } from '../../services/auditContext.js';
import { isValidE164, normalizePhone } from '../../validators/common.js';

/**
 * Phone backfill (DAT-01 PR B, `npm run phones:normalize`): rewrites the stored phone numbers that aren't in E.164 form
 * yet (`9811234567`, `+91 98112 34567`, `09811234567` → `+919811234567`), so the duplicate rules' phone groups
 * (`scanDuplicateGroups`, DAT-02) compare like with like. An operator runs it by hand; it is never a start-up job.
 *
 *  • Only values `normalizePhone` turns into a valid E.164 number different from the stored one are rewritten.
 *    Unparseable values are listed and never touched; blank and already-E.164 values are left alone.
 *  • `--dry-run` (the default) only counts and lists; `--apply` writes. Rows are read in batches of 500 (by id), and
 *    each row is updated only while it still holds the phone values and the `updatedAt` that were read, so any save in
 *    between wins (the row is counted as changed meanwhile and picked up by the next run). A rewritten row keeps its
 *    `updatedAt` (the number is the same, only its format changes). A row whose update fails (a lock or request
 *    timeout, a deadlock) is counted as failed and the run goes on.
 *  • Each run with `--apply` writes one audit entry per table (MassAction / MASS_ACTION, source JOB, by `system`):
 *    the counts and a sample of the changed record ids. It is written also when the run stops partway through the
 *    table (outcome `failed`, with the error and what was rewritten until then). A dry run writes none.
 */

export interface PhoneTable {
    /** The Prisma model. */
    model: 'lead' | 'contact' | 'referral';
    /** The SQL table, for messages. */
    table: 'Lead' | 'Contact' | 'Referral';
    /** The CRM module, the audit entry's `entity`. */
    module: 'leads' | 'contacts' | 'referrals';
    columns: readonly string[];
}

/** The phone columns the duplicate rules compare (and contacts' extra numbers). */
export const PHONE_TABLES: readonly PhoneTable[] = [
    { model: 'lead', table: 'Lead', module: 'leads', columns: ['mobile', 'otherPhone'] },
    { model: 'contact', table: 'Contact', module: 'contacts', columns: ['mobile', 'officePhone', 'phone3', 'phone4', 'phone5'] },
    { model: 'referral', table: 'Referral', module: 'referrals', columns: ['mobile'] },
];

export const PHONE_BACKFILL_BATCH = 500;
/** Changed record ids kept on the audit entry (and unparseable values listed per table in the report). */
export const SAMPLE_SIZE = 50;
export const PHONE_BACKFILL_ROUTE = 'job:phones-normalize';

/** What happens to one stored value. */
export type PhoneVerdict = { kind: 'blank' } | { kind: 'unchanged' } | { kind: 'rewrite'; to: string } | { kind: 'unparseable' };

/** The verdict on one stored phone value. Pure. */
export function phoneVerdict(stored: unknown): PhoneVerdict {
    if (typeof stored !== 'string' || !stored.trim()) return { kind: 'blank' };
    const normalized = normalizePhone(stored);
    if (typeof normalized !== 'string' || !isValidE164(normalized)) return { kind: 'unparseable' };
    return normalized === stored ? { kind: 'unchanged' } : { kind: 'rewrite', to: normalized };
}

export interface RowPlan {
    id: string;
    /** The values to write, by column. */
    data: Record<string, string>;
    /** The values read, by rewritten column (the update applies only while they still hold). */
    expected: Record<string, string>;
}

export interface UnparseableValue {
    id: string;
    column: string;
    value: string;
}

/** The rewrites and unparseable values of a batch of rows. Pure. */
export function planPhoneBatch(rows: readonly Record<string, unknown>[], columns: readonly string[]): { rewrites: RowPlan[]; unparseable: UnparseableValue[] } {
    const rewrites: RowPlan[] = [];
    const unparseable: UnparseableValue[] = [];
    for (const row of rows) {
        const id = String(row.id);
        const plan: RowPlan = { id, data: {}, expected: {} };
        for (const column of columns) {
            const stored = row[column];
            const verdict = phoneVerdict(stored);
            if (verdict.kind === 'rewrite') {
                plan.data[column] = verdict.to;
                plan.expected[column] = stored as string;
            } else if (verdict.kind === 'unparseable') {
                unparseable.push({ id, column, value: String(stored) });
            }
        }
        if (Object.keys(plan.data).length > 0) rewrites.push(plan);
    }
    return { rewrites, unparseable };
}

export interface TableReport {
    table: PhoneTable['table'];
    module: PhoneTable['module'];
    /** Rows read. */
    checked: number;
    /** Rows with at least one value to rewrite, and the values. */
    rowsToRewrite: number;
    valuesToRewrite: number;
    /** Rows rewritten (apply), and rows skipped because a user changed them meanwhile. */
    rewritten: number;
    /** Values written (apply): every planned value of each rewritten row. */
    valuesRewritten: number;
    changedMeanwhile: number;
    /** Rows whose update failed (apply); the first SAMPLE_SIZE ids are listed. */
    failed: number;
    failedIds: string[];
    /** Unparseable values (never touched); the first SAMPLE_SIZE are listed. */
    unparseableCount: number;
    unparseable: UnparseableValue[];
    /** The first SAMPLE_SIZE record ids rewritten (apply) or to rewrite (dry run). */
    sample: string[];
}

export const emptyReport = (t: PhoneTable): TableReport => ({
    table: t.table,
    module: t.module,
    checked: 0,
    rowsToRewrite: 0,
    valuesToRewrite: 0,
    rewritten: 0,
    valuesRewritten: 0,
    changedMeanwhile: 0,
    failed: 0,
    failedIds: [],
    unparseableCount: 0,
    unparseable: [],
    sample: [],
});

/** Adds a batch's plan to a table's report (before it is applied). Pure. */
export function addBatch(report: TableReport, rowsRead: number, plan: ReturnType<typeof planPhoneBatch>, dryRun: boolean): void {
    report.checked += rowsRead;
    report.rowsToRewrite += plan.rewrites.length;
    report.valuesToRewrite += plan.rewrites.reduce((n, r) => n + Object.keys(r.data).length, 0);
    report.unparseableCount += plan.unparseable.length;
    report.unparseable.push(...plan.unparseable.slice(0, Math.max(0, SAMPLE_SIZE - report.unparseable.length)));
    if (dryRun) report.sample.push(...plan.rewrites.slice(0, Math.max(0, SAMPLE_SIZE - report.sample.length)).map((r) => r.id));
}

/** The run's audit entry for one table (apply only); with `failure`, the run stopped partway through it. Pure. */
export function summaryEntry(runId: string, report: TableReport, failure?: unknown): AuditEntry {
    return {
        entityType: 'MassAction',
        entityId: runId,
        action: 'MASS_ACTION',
        changedBy: 'system',
        changes: {
            entity: report.module,
            action: 'phones:normalize',
            summary: `Phone numbers rewritten in E.164 format (${report.table})`,
            outcome: failure === undefined ? 'completed' : 'failed',
            ...(failure === undefined ? {} : { error: failure instanceof Error ? failure.message : String(failure) }),
            checked: report.checked,
            rewritten: report.rewritten,
            values: report.valuesRewritten,
            valuesPlanned: report.valuesToRewrite,
            changedMeanwhile: report.changedMeanwhile,
            failed: report.failed,
            ...(report.failedIds.length > 0 ? { failedIds: report.failedIds } : {}),
            unparseable: report.unparseableCount,
            sample: report.sample,
        },
    };
}

/** `--apply` writes; anything else (or `--dry-run`) only reports. */
export function parsePhoneBackfillArgs(argv: readonly string[]): { dryRun: boolean } {
    if (argv.includes('--apply') && argv.includes('--dry-run')) throw new Error('Pass either --dry-run or --apply, not both.');
    return { dryRun: !argv.includes('--apply') };
}

type Row = Record<string, unknown> & { id: string; updatedAt: Date };
export interface PhoneDelegate {
    findMany(args: object): Promise<Row[]>;
    updateMany(args: object): Promise<{ count: number }>;
}

/** Tests: in-memory tables and audit writes instead of Prisma and the audit log. */
export interface PhoneBackfillDeps {
    delegate?: (model: PhoneTable['model']) => PhoneDelegate;
    writeAudit?: (entry: AuditEntry) => Promise<void>;
}

/**
 * Runs the backfill over every table (see the module comment). Never run inside a transaction. `runId` (the audit
 * entries' `entityId`) is the caller's, so it can name the run even when it fails.
 */
export async function normalizeStoredPhones(
    { dryRun, runId = randomUUID() }: { dryRun: boolean; runId?: string },
    deps: PhoneBackfillDeps = {},
): Promise<{ runId: string; dryRun: boolean; tables: TableReport[] }> {
    const delegate = deps.delegate ?? ((model) => (prisma as unknown as Record<string, PhoneDelegate>)[model]);
    // A direct write: the CLI may exit before a queued entry would be written.
    const writeAudit = deps.writeAudit ?? ((entry) => auditService.write(entry));
    return runWithAuditOrigin({ source: 'JOB', route: PHONE_BACKFILL_ROUTE, requestId: runId }, async () => {
        const tables: TableReport[] = [];
        for (const table of PHONE_TABLES) {
            const db = delegate(table.model);
            const report = emptyReport(table);
            let failure: unknown;
            try {
                let after: string | undefined;
                for (;;) {
                    const rows = await db.findMany({
                        where: after ? { id: { gt: after } } : {},
                        select: { id: true, updatedAt: true, ...Object.fromEntries(table.columns.map((c) => [c, true])) },
                        orderBy: { id: 'asc' },
                        take: PHONE_BACKFILL_BATCH,
                    });
                    if (rows.length === 0) break;
                    after = rows[rows.length - 1].id;
                    const plan = planPhoneBatch(rows, table.columns);
                    addBatch(report, rows.length, plan, dryRun);
                    if (!dryRun) await applyBatch(db, rows, plan.rewrites, report);
                    if (rows.length < PHONE_BACKFILL_BATCH) break;
                }
            } catch (err) {
                failure = err;
                throw err;
            } finally {
                // Also when the run stops partway: what was rewritten until then is on record. A failed audit write
                // never hides the run's own error.
                if (!dryRun) {
                    const written = writeAudit(summaryEntry(runId, report, failure));
                    if (failure === undefined) await written;
                    else await written.catch(() => undefined);
                }
            }
            tables.push(report);
        }
        return { runId, dryRun, tables };
    });
}

/**
 * Applies a batch's rewrites one row at a time: only while the row still holds the phone values and the `updatedAt`
 * read (any save in between wins), keeping that `updatedAt`. A row whose update throws is counted as failed.
 */
async function applyBatch(db: PhoneDelegate, rows: readonly Row[], rewrites: readonly RowPlan[], report: TableReport): Promise<void> {
    const readAt = new Map(rows.map((r) => [r.id, r.updatedAt]));
    for (const rewrite of rewrites) {
        const updatedAt = readAt.get(rewrite.id);
        let count: number;
        try {
            ({ count } = await db.updateMany({
                where: { id: rewrite.id, updatedAt, ...rewrite.expected },
                data: { ...rewrite.data, updatedAt },
            }));
        } catch {
            report.failed++;
            if (report.failedIds.length < SAMPLE_SIZE) report.failedIds.push(rewrite.id);
            continue;
        }
        if (count === 0) {
            report.changedMeanwhile++;
            continue;
        }
        report.rewritten++;
        // Each row's update is atomic: it wrote every planned column.
        report.valuesRewritten += Object.keys(rewrite.data).length;
        if (report.sample.length < SAMPLE_SIZE) report.sample.push(rewrite.id);
    }
}

import { randomUUID } from 'node:crypto';
import { prisma } from '../../config/prisma.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import { runWithAuditOrigin } from '../../services/auditContext.js';
import { organizationNameKeys } from './organizationNameKey.js';

/**
 * Organization name key backfill (DAT-02, `npm run orgs:namekeys`): fills `Organization.nameKey` / `tradeNameKey` for
 * rows saved before the keys existed, and rewrites keys gone stale after a change of `canonicalizeOrgName`. Every save
 * writes them already (`toOrganizationData`); only the duplicate finder's "Same company name" groups read them. An
 * operator runs it by hand (like `npm run phones:normalize`); it is never a start-up job.
 *
 *  • `--dry-run` (the default) only counts; `--apply` writes. Rows (deleted ones too, so a restored organization keeps
 *    its keys) are read in batches of 500 by id. A row is updated only while it still holds the names and `updatedAt`
 *    that were read (a save in between wins: it wrote the keys itself) and keeps its `updatedAt`. A row whose update
 *    fails is counted as failed and the run goes on. Running it again changes nothing.
 *  • Each `--apply` run writes one audit entry (MassAction / MASS_ACTION, source JOB, by `system`) with the counts and
 *    up to 50 changed ids, also when it stops partway (outcome `failed`). A dry run writes none.
 */

export const NAME_KEY_BATCH = 500;
export const NAME_KEY_SAMPLE = 50;
export const NAME_KEY_ROUTE = 'job:orgs-namekeys';

export interface NameKeyRow {
    id: string;
    organizationName: string;
    tradeName: string | null;
    nameKey: string | null;
    tradeNameKey: string | null;
    updatedAt: Date;
}

export interface NameKeyRewrite {
    id: string;
    data: { nameKey: string | null; tradeNameKey: string | null };
}

/** The rows of a batch whose stored keys differ from the ones their names give. Pure. */
export function planNameKeyBatch(rows: readonly NameKeyRow[]): NameKeyRewrite[] {
    const out: NameKeyRewrite[] = [];
    for (const row of rows) {
        const keys = organizationNameKeys(row.organizationName, row.tradeName);
        if (keys.nameKey !== row.nameKey || keys.tradeNameKey !== row.tradeNameKey) out.push({ id: row.id, data: keys });
    }
    return out;
}

export interface NameKeyReport {
    runId: string;
    dryRun: boolean;
    checked: number;
    toRewrite: number;
    rewritten: number;
    changedMeanwhile: number;
    failed: number;
    failedIds: string[];
    /** The first 50 ids rewritten (apply) or to rewrite (dry run). */
    sample: string[];
}

/** The run's audit entry (apply only); with `failure`, the run stopped partway. Pure. */
export function nameKeySummaryEntry(report: NameKeyReport, failure?: unknown): AuditEntry {
    return {
        entityType: 'MassAction',
        entityId: report.runId,
        action: 'MASS_ACTION',
        changedBy: 'system',
        changes: {
            entity: 'organizations',
            action: 'orgs:namekeys',
            summary: 'Organization name keys filled for the duplicate finder',
            outcome: failure === undefined ? 'completed' : 'failed',
            ...(failure === undefined ? {} : { error: failure instanceof Error ? failure.message : String(failure) }),
            checked: report.checked,
            rewritten: report.rewritten,
            planned: report.toRewrite,
            changedMeanwhile: report.changedMeanwhile,
            failed: report.failed,
            ...(report.failedIds.length > 0 ? { failedIds: report.failedIds } : {}),
            sample: report.sample,
        },
    };
}

/** `--apply` writes; anything else (or `--dry-run`) only reports. */
export function parseNameKeyArgs(argv: readonly string[]): { dryRun: boolean } {
    if (argv.includes('--apply') && argv.includes('--dry-run')) throw new Error('Pass either --dry-run or --apply, not both.');
    return { dryRun: !argv.includes('--apply') };
}

export interface NameKeyDelegate {
    findMany(args: object): Promise<NameKeyRow[]>;
    updateMany(args: object): Promise<{ count: number }>;
}

/** Tests: an in-memory table and audit writer instead of Prisma and the audit log. */
export interface NameKeyDeps {
    delegate?: NameKeyDelegate;
    writeAudit?: (entry: AuditEntry) => Promise<void>;
}

/** Runs the backfill (see the module comment). Never inside a transaction. */
export async function backfillOrganizationNameKeys({ dryRun, runId = randomUUID() }: { dryRun: boolean; runId?: string }, deps: NameKeyDeps = {}): Promise<NameKeyReport> {
    const db = deps.delegate ?? (prisma.organization as unknown as NameKeyDelegate);
    // A direct write: the CLI may exit before a queued entry would be written.
    const writeAudit = deps.writeAudit ?? ((entry) => auditService.write(entry));
    const report: NameKeyReport = { runId, dryRun, checked: 0, toRewrite: 0, rewritten: 0, changedMeanwhile: 0, failed: 0, failedIds: [], sample: [] };
    return runWithAuditOrigin({ source: 'JOB', route: NAME_KEY_ROUTE, requestId: runId }, async () => {
        let failure: unknown;
        try {
            let after: string | undefined;
            for (;;) {
                const rows = await db.findMany({
                    where: after ? { id: { gt: after } } : {},
                    select: { id: true, organizationName: true, tradeName: true, nameKey: true, tradeNameKey: true, updatedAt: true },
                    orderBy: { id: 'asc' },
                    take: NAME_KEY_BATCH,
                });
                if (rows.length === 0) break;
                after = rows[rows.length - 1].id;
                report.checked += rows.length;
                const plan = planNameKeyBatch(rows);
                report.toRewrite += plan.length;
                if (dryRun) report.sample.push(...plan.slice(0, Math.max(0, NAME_KEY_SAMPLE - report.sample.length)).map((r) => r.id));
                else await applyBatch(db, rows, plan, report);
                if (rows.length < NAME_KEY_BATCH) break;
            }
        } catch (err) {
            failure = err;
            throw err;
        } finally {
            if (!dryRun) {
                const written = writeAudit(nameKeySummaryEntry(report, failure));
                if (failure === undefined) await written;
                else await written.catch(() => undefined);
            }
        }
        return report;
    });
}

/** One row at a time, only while it still holds the names and `updatedAt` read; its `updatedAt` is kept. */
async function applyBatch(db: NameKeyDelegate, rows: readonly NameKeyRow[], plan: readonly NameKeyRewrite[], report: NameKeyReport): Promise<void> {
    const read = new Map(rows.map((r) => [r.id, r]));
    for (const rewrite of plan) {
        const row = read.get(rewrite.id)!;
        let count: number;
        try {
            ({ count } = await db.updateMany({
                where: { id: row.id, organizationName: row.organizationName, tradeName: row.tradeName, updatedAt: row.updatedAt },
                data: { ...rewrite.data, updatedAt: row.updatedAt },
            }));
        } catch {
            report.failed++;
            if (report.failedIds.length < NAME_KEY_SAMPLE) report.failedIds.push(rewrite.id);
            continue;
        }
        if (count === 0) {
            report.changedMeanwhile++;
            continue;
        }
        report.rewritten++;
        if (report.sample.length < NAME_KEY_SAMPLE) report.sample.push(rewrite.id);
    }
}

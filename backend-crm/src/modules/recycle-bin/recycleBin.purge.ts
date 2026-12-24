import { randomUUID } from 'node:crypto';
import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { isRedisReady, redis } from '../../config/redis.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import { cacheService, type CachedEntity } from '../../services/cache.service.js';
import { isOpenedRecordModule } from '../../services/recentViews.service.js';
import { runInTransaction } from '../shared/transactions.js';
import { BIN_MODULES, binSelect, inBinWhere, type BinModule } from './recycleBin.modules.js';
import { loadRecycleBinSettings, type RecycleBinSettings } from './recycleBin.setting.js';
import { toBinItem } from './recycleBin.service.js';

/**
 * The recycle bin purge (DAT-06, Jira CRM-263): every PURGE_MS (first FIRST_PURGE_DELAY_MS after start-up, one
 * process at a time with Redis), when the setting keeps deleted records N days, the records deleted more than N days
 * ago (not merged away) are deleted for good, oldest first, each in its own transaction with a PURGE audit entry
 * (`{ recycleBin: true, purgeAfterDays, code, name, deletedAt, deletedBy }`, entity = the record). Rows the record owns
 * go with it (database cascades: emails, line items, attendees; its recent views, CRM-496); a record another record still points at (a deleted
 * quotation's opportunity, say) can't be removed and stays in the bin (skipped, counted). A record that survived a
 * merge (DAT-02) stays too, so the merge can still be undone. Never throws (logs).
 */

export const PURGE_MS = 6 * 60 * 60 * 1000;
export const FIRST_PURGE_DELAY_MS = 5 * 60 * 1000;
const PURGE_LOCK_KEY = 'recyclebin:purge';
const PURGE_LOCK_SECONDS = 60 * 60;
/** Records read per batch, and the most a run tries per module (the rest wait for the next run). */
const BATCH = 200;
export const MAX_PER_MODULE_RUN = 2000;
const DAY_MS = 24 * 60 * 60 * 1000;

type Db = Pick<TransactionClient, 'lead' | 'contact' | 'organization' | 'opportunity' | 'subOpportunity' | 'quotation' | 'product' | 'ticket' | 'contract' | 'developmentProject' | 'activity' | 'referral' | 'recordMerge'>;

export interface PurgeDeps {
    db: Db;
    loadSettings(): Promise<RecycleBinSettings>;
    /** Deletes one record and writes its audit entry, in one transaction. */
    purgeOne(module: BinModule, id: string, entry: AuditEntry): Promise<void>;
    invalidate(entity: CachedEntity): Promise<void>;
    claim(): Promise<boolean>;
    now(): Date;
}

export interface PurgeResult {
    claimed: boolean;
    purged: number;
    /** Still linked to another record, or the survivor of a merge: left in the bin. */
    skipped: number;
}

/** Ids that survived a merge that can still be undone (not purged). */
async function mergeSurvivors(db: Db, module: BinModule, ids: string[]): Promise<Set<string>> {
    if (!module.mergeable || ids.length === 0) return new Set();
    const rows = await db.recordMerge.findMany({ where: { module: module.key, survivorId: { in: ids }, status: { notIn: ['undone'] } }, select: { survivorId: true } });
    return new Set(rows.map((r) => r.survivorId));
}

/** One purge run. Never throws (logs). */
export async function purgeOnce(deps: PurgeDeps): Promise<PurgeResult> {
    const result: PurgeResult = { claimed: false, purged: 0, skipped: 0 };
    try {
        const settings = await deps.loadSettings();
        if (!settings.purgeAfterDays) return result;
        if (!(await deps.claim())) return result;
        result.claimed = true;
        const cutoff = new Date(deps.now().getTime() - settings.purgeAfterDays * DAY_MS);
        for (const module of BIN_MODULES) {
            let tried = 0;
            let purgedHere = 0;
            const delegate = module.delegate(deps.db);
            // Skipped rows are passed with `skip`, so a run reaches the rows behind them.
            let skip = 0;
            while (tried < MAX_PER_MODULE_RUN) {
                const rows = await delegate.findMany({
                    where: { ...inBinWhere(module), deletedAt: { lt: cutoff } },
                    select: binSelect(module),
                    orderBy: [{ deletedAt: 'asc' }, { id: 'asc' }],
                    take: BATCH,
                    skip,
                });
                if (rows.length === 0) break;
                const survivors = await mergeSurvivors(deps.db, module, rows.map((r) => String(r.id)));
                for (const row of rows) {
                    tried += 1;
                    const id = String(row.id);
                    if (survivors.has(id)) {
                        result.skipped += 1;
                        skip += 1;
                        continue;
                    }
                    const item = toBinItem(module, row, settings.purgeAfterDays);
                    try {
                        await deps.purgeOne(module, id, {
                            entityType: module.entityType,
                            entityId: id,
                            action: 'PURGE',
                            changedBy: 'system',
                            changes: { recycleBin: true, purgeAfterDays: settings.purgeAfterDays, code: item.code, name: item.name, deletedAt: item.deletedAt, deletedBy: item.deletedBy },
                        });
                        result.purged += 1;
                        purgedHere += 1;
                    } catch (err) {
                        // Another record still points at it (foreign key): it stays in the bin.
                        result.skipped += 1;
                        skip += 1;
                        logger.debug({ err: (err as Error).message, module: module.key, id }, 'Recycle bin: record not purged');
                    }
                }
                if (rows.length < BATCH) break;
            }
            if (purgedHere > 0) await deps.invalidate(module.cache).catch(() => undefined);
        }
        if (result.purged || result.skipped) logger.info({ purged: result.purged, skipped: result.skipped }, 'Recycle bin purge ran');
    } catch (err) {
        logger.error({ err: (err as Error).message }, 'Recycle bin purge failed');
    }
    return result;
}

async function claimPurge(): Promise<boolean> {
    if (!isRedisReady()) return true;
    try {
        return (await redis.set(PURGE_LOCK_KEY, randomUUID(), 'EX', PURGE_LOCK_SECONDS, 'NX')) === 'OK';
    } catch {
        return true;
    }
}

const liveDeps: PurgeDeps = {
    db: prisma,
    loadSettings: loadRecycleBinSettings,
    purgeOne: (module, id, entry) =>
        runInTransaction(async (tx) => {
            await module.delegate(tx).delete({ where: { id } });
            if (isOpenedRecordModule(module.key)) await tx.recentView.deleteMany({ where: { module: module.key, recordId: id } });
            await auditService.record(tx, entry);
        }),
    invalidate: (entity) => cacheService.invalidateEntityCaches(entity),
    claim: claimPurge,
    now: () => new Date(),
};

let firstTimer: NodeJS.Timeout | undefined;
let purgeTimer: NodeJS.Timeout | undefined;
let running = false;

async function tick(): Promise<void> {
    if (running) return;
    running = true;
    try {
        await purgeOnce(liveDeps);
    } finally {
        running = false;
    }
}

/** In the API and the standalone worker: a run FIRST_PURGE_DELAY_MS after start-up, then every PURGE_MS. */
export function startRecycleBinPurge(): void {
    if (firstTimer || purgeTimer) return;
    firstTimer = setTimeout(() => {
        firstTimer = undefined;
        void tick();
        purgeTimer = setInterval(() => void tick(), PURGE_MS);
        purgeTimer.unref();
    }, FIRST_PURGE_DELAY_MS);
    firstTimer.unref();
}

export function stopRecycleBinPurge(): void {
    if (firstTimer) clearTimeout(firstTimer);
    if (purgeTimer) clearInterval(purgeTimer);
    firstTimer = undefined;
    purgeTimer = undefined;
}

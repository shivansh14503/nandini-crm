import { z } from 'zod';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { recordServiceFor } from '../audit/auditActions.service.js';
import { BIN_MODULE_KEYS, BIN_MODULES, binModule, binSelect, inBinWhere, liveDb, type BinModule } from './recycleBin.modules.js';
import { loadRecycleBinSettings } from './recycleBin.setting.js';

/**
 * Admin › Data › Recycle bin (admin plan DAT-06, Jira CRM-263): the deleted records of every CRM module (not those
 * merged away, DAT-02), with who deleted them and when, and Restore through the module's own `restore` (the same path
 * as Admin › Audit Log's Restore: uniqueness and duplicate rules re-checked, a RESTORE entry written). Records are
 * deleted for good after the recycle bin setting's days (recycleBin.purge.ts).
 */

export const MAX_BIN_PAGE = 100;
export const MAX_BIN_RESTORE = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

export const binListQuerySchema = z.object({
    module: z.enum(BIN_MODULE_KEYS),
    search: z.string().trim().max(200).optional().catch(undefined),
    /** Who deleted it (username). */
    deletedBy: z.string().trim().max(50).optional().catch(undefined),
    page: z.coerce.number().int().min(1).catch(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_BIN_PAGE).catch(25).default(25),
});

export const binRestoreBodySchema = z.object({
    module: z.enum(BIN_MODULE_KEYS),
    ids: z.array(z.string().trim().min(1).max(64)).min(1, { message: 'Pick at least one record.' }).max(MAX_BIN_RESTORE, { message: `Restore at most ${MAX_BIN_RESTORE} records at a time.` }),
});

export interface RecycleBinItem {
    id: string;
    module: string;
    code: string | null;
    name: string;
    secondary: string | null;
    owner: string | null;
    deletedAt: string | null;
    /** Who deleted it: the record's last editor, which the delete sets. */
    deletedBy: string | null;
    /** When it will be deleted for good (null: never). */
    purgeAt: string | null;
}

export interface RecycleBinPage {
    items: RecycleBinItem[];
    total: number;
    page: number;
    limit: number;
    purgeAfterDays: number | null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** One bin row as the screen shows it. Pure. */
export function toBinItem(module: BinModule, row: Record<string, unknown>, purgeAfterDays: number | null): RecycleBinItem {
    const deletedAt = row.deletedAt instanceof Date ? row.deletedAt : null;
    const code = module.code ? str(row[module.code]) : null;
    return {
        id: String(row.id),
        module: module.key,
        code,
        name: str(row[module.name]) ?? code ?? '(no name)',
        secondary: module.secondary ? str(row[module.secondary]) : null,
        owner: module.owner ? str(row[module.owner]) : null,
        deletedAt: deletedAt ? deletedAt.toISOString() : null,
        deletedBy: str(row.updatedBy),
        purgeAt: deletedAt && purgeAfterDays ? new Date(deletedAt.getTime() + purgeAfterDays * DAY_MS).toISOString() : null,
    };
}

/** The search box: name, record number or second line contains the text. Pure. */
export function binWhere(module: BinModule, search?: string, deletedBy?: string): Record<string, unknown> {
    const where: Record<string, unknown> = { ...inBinWhere(module) };
    if (deletedBy) where.updatedBy = deletedBy;
    if (search) {
        const cols = [module.name, module.code, module.secondary].filter((c, i, all): c is string => Boolean(c) && all.indexOf(c) === i);
        where.OR = cols.map((c) => ({ [c]: { contains: search } }));
    }
    return where;
}

export interface RestoreOutcome {
    restored: string[];
    failed: { id: string; message: string; code: string | null }[];
}

export const recycleBinService = {
    /** One page of a module's bin, newest delete first. */
    async list(query: unknown): Promise<RecycleBinPage> {
        const q = binListQuerySchema.parse(query ?? {});
        const module = binModule(q.module) as BinModule;
        const delegate = module.delegate(liveDb);
        const where = binWhere(module, q.search, q.deletedBy);
        const [rows, total, settings] = await Promise.all([
            delegate.findMany({ where, select: binSelect(module), orderBy: [{ deletedAt: 'desc' }, { id: 'asc' }], take: q.limit, skip: (q.page - 1) * q.limit }),
            delegate.count({ where }),
            loadRecycleBinSettings(),
        ]);
        return { items: rows.map((row) => toBinItem(module, row, settings.purgeAfterDays)), total, page: q.page, limit: q.limit, purgeAfterDays: settings.purgeAfterDays };
    },

    /** How many records each module has in the bin (the module tabs). */
    async counts(): Promise<Record<string, number>> {
        const counts = await Promise.all(BIN_MODULES.map((m) => m.delegate(liveDb).count({ where: inBinWhere(m) })));
        return Object.fromEntries(BIN_MODULES.map((m, i) => [m.key, counts[i]]));
    },

    /**
     * Brings records back through their module's `restore`, one by one: each succeeds or fails on its own (a merged
     * record answers RECORD_MERGED_USE_UNDO, a duplicate the duplicate rules' answer, one already back 409).
     */
    async restore(body: unknown, user: AuthUser): Promise<RestoreOutcome> {
        const input = binRestoreBodySchema.parse(body ?? {});
        const module = binModule(input.module) as BinModule;
        const service = recordServiceFor(module.entityType);
        if (!service) throw new HttpError('This module has no restore.', 409, { code: 'NOT_RESTORABLE' });
        const outcome: RestoreOutcome = { restored: [], failed: [] };
        for (const id of [...new Set(input.ids)]) {
            try {
                await service.restore(id, user);
                outcome.restored.push(id);
            } catch (err) {
                const e = err as Error & { code?: unknown };
                outcome.failed.push({ id, message: e.message || 'Could not restore the record.', code: typeof e.code === 'string' ? e.code : null });
            }
        }
        return outcome;
    },
};

import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { moduleTitle } from '../../services/auditCatalog.js';
import { HttpError } from '../../utils/httpError.js';
import { addDays, zonedStartOfDay } from '../../utils/zonedTime.js';

/**
 * Admin › Data › Export history (DAT-05 PR A, Jira CRM-262): every list export, read from its audit entry (EXPORT on
 * `ListExport`, written since SEC-12), newest first. Nothing new is stored: the audit log is the record of exports.
 */

export const exportHistoryQuerySchema = z.object({
    /** The Audit Log module key (`leads`, `contacts` …). */
    module: z.string().trim().min(1).max(40).optional(),
    /** Username of who exported. */
    user: z.string().trim().min(1).max(50).optional(),
    from: z.iso.date({ error: 'from must be a date (YYYY-MM-DD).' }).optional(),
    to: z.iso.date({ error: 'to must be a date (YYYY-MM-DD).' }).optional(),
    /** Only exports cut short by a limit. */
    truncated: z.enum(['true', 'false']).optional(),
    cursor: z.string().regex(/^\d{1,19}$/, { message: 'Invalid cursor.' }).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type ExportHistoryQuery = z.infer<typeof exportHistoryQuerySchema>;

export interface ExportHistoryItem {
    id: string;
    at: string;
    user: string;
    role: string | null;
    /** "Sign in as": the admin who exported as `user`. */
    impersonatedBy: string | null;
    module: string;
    moduleLabel: string;
    rows: number;
    /** Records that matched (more than `rows` when the export was cut short). */
    total: number;
    truncated: boolean;
    /** Which limit cut it: the role's export limit or the system's (null: older entries, or nothing was cut). */
    limitedBy: 'role' | 'system' | null;
    /** `ids`: selected records; `view`: everything the list's filters kept. */
    selection: 'ids' | 'view' | null;
    /** The file: `csv` / `xlsx` when the server built it (DAT-05 PR B), `pdf` for a report's PDF (CRM-336); null for the browser-built CSV of older entries. */
    format: 'csv' | 'xlsx' | 'pdf' | 'zip' | null;
    /** The admin's export field set it used (null: every field, or older entries). */
    fieldSet: string | null;
    ipAddress: string | null;
}

interface AuditRow {
    id: bigint;
    createdAt: Date;
    changedBy: string;
    actorRole: string | null;
    impersonatedBy: string | null;
    module: string;
    changesJson: string | null;
    ipAddress: string | null;
}

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** One audit entry as a history row. Pure. */
export function toExportHistoryItem(row: AuditRow): ExportHistoryItem {
    let c: Record<string, unknown> = {};
    try {
        const parsed: unknown = row.changesJson ? JSON.parse(row.changesJson) : {};
        if (parsed && typeof parsed === 'object') c = parsed as Record<string, unknown>;
    } catch {
        c = {};
    }
    const rows = num(c.rows);
    const limitedBy = c.limitedBy === 'role' || c.limitedBy === 'system' ? c.limitedBy : null;
    return {
        id: row.id.toString(),
        at: row.createdAt.toISOString(),
        user: row.changedBy,
        role: row.actorRole,
        impersonatedBy: row.impersonatedBy,
        module: row.module,
        moduleLabel: moduleTitle(row.module) ?? row.module,
        rows,
        total: Math.max(num(c.total), rows),
        truncated: c.truncated === true,
        limitedBy,
        selection: c.selection === 'ids' || c.selection === 'view' ? c.selection : null,
        format: c.format === 'csv' || c.format === 'xlsx' || c.format === 'pdf' || c.format === 'zip' ? c.format : null,
        fieldSet: typeof c.fieldSet === 'string' && c.fieldSet ? c.fieldSet : null,
        ipAddress: row.ipAddress,
    };
}

/** When the business day `date` (YYYY-MM-DD) starts. */
const dayStart = (date: string) => zonedStartOfDay(date, ENV.BUSINESS_TIMEZONE);

export const exportHistoryService = {
    /** GET /api/admin/exports → { items, nextCursor }, newest first. */
    async list(query: unknown): Promise<{ items: ExportHistoryItem[]; nextCursor: string | null }> {
        const q = exportHistoryQuerySchema.parse(query ?? {});
        if (q.from && q.to && q.from > q.to) throw HttpError.badRequest('The start date must be on or before the end date.');
        const createdAt = {
            ...(q.from ? { gte: dayStart(q.from) } : {}),
            ...(q.to ? { lt: dayStart(addDays(q.to, 1)) } : {}),
        };
        const rows = await prisma.auditLog.findMany({
            where: {
                action: 'EXPORT',
                entityType: 'ListExport',
                ...(q.module ? { module: q.module } : {}),
                ...(q.user ? { changedBy: q.user } : {}),
                ...(q.truncated ? { changesJson: { contains: `"truncated":${q.truncated}` } } : {}),
                ...(q.from || q.to ? { createdAt } : {}),
                ...(q.cursor ? { id: { lt: BigInt(q.cursor) } } : {}),
            },
            orderBy: { id: 'desc' },
            take: q.limit + 1,
            select: { id: true, createdAt: true, changedBy: true, actorRole: true, impersonatedBy: true, module: true, changesJson: true, ipAddress: true },
        });
        const page = rows.slice(0, q.limit);
        return { items: page.map(toExportHistoryItem), nextCursor: rows.length > q.limit ? page[page.length - 1].id.toString() : null };
    },
};

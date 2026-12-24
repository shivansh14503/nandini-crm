import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { loadModuleFieldConfig, type ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import { importFormModule, type ImportEntity, type ImportMatchOptions, type ImportRow } from './import.processor.js';
import { newMatchFileState, resolveMatches, type MatchedRecord, type RowMatch } from './importMatch.js';
import { buildUpdatePatch, updateServiceFor, type UpdatePatch } from './updateRow.js';

/**
 * Import preview (DAT-04 PR C, `POST /api/import/:entity/preview`): what an update import would do with each row,
 * without writing anything. Rows are matched exactly as the import matches them (`resolveMatches`, the same in-file
 * rules); the first PREVIEW_CHANGE_ROWS update rows also list their changes, read against the record as the importer
 * sees it. Duplicate rules are not run here (no locks in a read): the import checks them as it writes. The changes are
 * indicative: the service may store a value in another form, and the import counts "unchanged" from the saved record.
 */

export type PreviewAction = 'create' | 'update' | 'unchanged' | 'skip' | 'fail';

export interface PreviewChange {
    key: string;
    label: string;
    from: string;
    to: string;
}

export interface PreviewRow {
    rowNumber: number;
    action: PreviewAction;
    match?: { id: string; code: string | null; name: string };
    reasons?: string[];
    /** Update rows among the first PREVIEW_CHANGE_ROWS: what the row would change. */
    changes?: PreviewChange[];
}

export interface ImportPreview {
    counts: Record<PreviewAction, number>;
    rows: PreviewRow[];
    /** Update rows past PREVIEW_CHANGE_ROWS are counted as updates without their changes being read. */
    changesListed: number;
}

/** Update rows whose record is read to list the changes (each is one read through the module's service). */
export const PREVIEW_CHANGE_ROWS = 200;
const WINDOW = 25;
const READ_CONCURRENCY = 8;

/** A value as the preview shows it: lists joined, emails by address, objects as JSON, blanks as ''. */
export function previewText(value: unknown): string {
    if (value === null || value === undefined) return '';
    if (Array.isArray(value)) {
        return value
            .map((item) => (item && typeof item === 'object' && 'email' in item ? String((item as { email: unknown }).email) : previewText(item)))
            .filter(Boolean)
            .join(', ');
    }
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value).trim();
}

/** Equal for the preview: same text in any case, or the same date written with or without a time. */
function sameValue(from: string, to: string): boolean {
    if (from.toLowerCase() === to.toLowerCase()) return true;
    const day = /^(\d{4}-\d{2}-\d{2})(?:T00:00(?::00(?:\.000)?Z?)?)?$/;
    const a = day.exec(from);
    const b = day.exec(to);
    return Boolean(a && b && a[1] === b[1]);
}

/** The changes `built` would make to `record` (built-in fields, then custom fields), labelled from the Form Builder. Pure. */
export function previewChanges(record: Record<string, unknown>, built: UpdatePatch, config: Pick<ModuleFieldConfig, 'fields'>): PreviewChange[] {
    const label = (key: string, system: boolean) => config.fields.find((f) => f.fieldKey === key && f.isSystem === system)?.label ?? key;
    const out: PreviewChange[] = [];
    for (const [key, value] of Object.entries(built.patch)) {
        const from = previewText(record[key]);
        const to = previewText(value);
        if (!sameValue(from, to)) out.push({ key, label: label(key, true), from, to });
    }
    const custom = (record.customFields && typeof record.customFields === 'object' ? record.customFields : {}) as Record<string, unknown>;
    for (const [key, value] of Object.entries(built.customFields)) {
        const from = previewText(custom[key]);
        const to = previewText(value);
        if (!sameValue(from, to)) out.push({ key: `customFields.${key}`, label: label(key, false), from, to });
    }
    return out;
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (next < items.length) {
                const i = next++;
                out[i] = await fn(items[i]);
            }
        }),
    );
    return out;
}

export interface PreviewDeps {
    db?: Parameters<typeof resolveMatches>[0];
    loadConfig?: (entity: ImportEntity) => Promise<ModuleFieldConfig>;
    getById?: (entity: ImportEntity, id: string, user: AuthUser) => Promise<unknown>;
}

/** The preview of an update import (`match` given). */
export async function previewImport(entity: ImportEntity, rows: readonly ImportRow[], match: ImportMatchOptions, user: AuthUser, deps: PreviewDeps = {}): Promise<ImportPreview> {
    const db = deps.db ?? prisma;
    const config = await (deps.loadConfig ?? ((e: ImportEntity) => loadModuleFieldConfig(importFormModule(e))))(entity);
    const getById = deps.getById ?? ((e: ImportEntity, id: string, u: AuthUser) => updateServiceFor(e).getById(id, u));
    const plural = entity.replace('-', ' ');
    const state = newMatchFileState();
    const out: PreviewRow[] = [];
    const toRead: { row: PreviewRow; record: MatchedRecord; built: UpdatePatch }[] = [];

    for (let i = 0; i < rows.length; i += WINDOW) {
        const window = rows.slice(i, i + WINDOW);
        const matches = await resolveMatches(db, window, { entity, by: match.by, user, plural }, state);
        for (const row of window) {
            const m: RowMatch = matches.get(row.rowNumber) ?? { kind: 'fail', reason: 'The row could not be matched.' };
            if (m.kind === 'one') {
                const preview: PreviewRow = { rowNumber: row.rowNumber, action: 'update', match: m.record };
                try {
                    const built = buildUpdatePatch(entity, config, row.values, match.by);
                    if (toRead.length < PREVIEW_CHANGE_ROWS) toRead.push({ row: preview, record: m.record, built });
                } catch (err) {
                    preview.action = 'fail';
                    preview.reasons = err instanceof HttpError ? [err.message] : ['This row could not be read.'];
                }
                out.push(preview);
            } else if (m.kind === 'none' || m.kind === 'blank') {
                out.push(match.addUnmatched ? { rowNumber: row.rowNumber, action: 'create' } : { rowNumber: row.rowNumber, action: 'skip', reasons: [m.reason] });
            } else {
                out.push({ rowNumber: row.rowNumber, action: 'fail', reasons: [m.reason] });
            }
        }
    }

    await mapLimit(toRead, READ_CONCURRENCY, async ({ row, record, built }) => {
        try {
            const current = (await getById(entity, record.id, user)) as Record<string, unknown>;
            row.changes = previewChanges(current, built, config);
            if (row.changes.length === 0) row.action = 'unchanged';
        } catch (err) {
            row.action = 'fail';
            row.reasons = [err instanceof HttpError && err.statusCode === 404 ? `${record.code ?? 'The record'} was deleted.` : err instanceof HttpError ? err.message : 'The record could not be read.'];
        }
    });

    const counts: Record<PreviewAction, number> = { create: 0, update: 0, unchanged: 0, skip: 0, fail: 0 };
    for (const row of out) counts[row.action]++;
    return { counts, rows: out, changesListed: toRead.length };
}

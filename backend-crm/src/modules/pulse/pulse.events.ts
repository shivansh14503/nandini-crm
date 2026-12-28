import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { parseChanges } from '../audit/audit.format.js';
import { buildLabeler, presentContext } from '../audit/auditAdmin.service.js';
import { cellValue, fieldRows, toListItem, type AuditRowLike } from '../audit/auditAdmin.present.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { isRecordModule } from './pulse.places.js';
import { recordNames } from './pulse.records.js';
import type { PulseChangedField, PulseEvent, PulseMoment } from './pulse.types.js';

/**
 * What people did in the CRM (Pulse, CRM-688), read from the audit log: changes to records, not sign-ins or settings, and
 * not what the CRM did by itself or an admin did signed in as them. What changed is told only for a record the viewer may
 * open; of any other they learn that "a lead" was updated.
 */

/** The changes a person made themselves. */
export const ownChanges = (usernames: readonly string[], from: Date, to: Date): Prisma.AuditLogWhereInput => ({
    changedBy: { in: [...usernames] },
    createdAt: { gte: from, lt: to },
    category: 'DATA',
    impersonatorId: null,
    OR: [{ source: null }, { source: { not: 'JOB' } }],
});

/**
 * One entry per thing done (pure): a save writes one for the record and more for what goes with it (its follow-up activity,
 * the contact it made), and an import one per row. Kept is the one of the module the request was sent to, else the first.
 */
export function onePerRequest<Row extends Pick<AuditRowLike, 'id' | 'requestId' | 'module' | 'route'>>(rows: readonly Row[]): Row[] {
    const isMain = (row: Row) => Boolean(row.route?.startsWith(`/api/${row.module}`));
    const kept = new Map<string, Row>();
    for (const row of rows) {
        const key = row.requestId ?? `#${row.id}`;
        const before = kept.get(key);
        if (!before || Number(isMain(row)) > Number(isMain(before)) || (isMain(row) === isMain(before) && row.id < before.id)) kept.set(key, row);
    }
    return [...kept.values()].sort((a, b) => (a.id < b.id ? 1 : -1));
}

/** Audit rows as the viewer may read them, with who did it. */
export async function presentEvents(rows: readonly AuditRowLike[], viewer: AuthUser): Promise<(PulseEvent & { username: string })[]> {
    if (rows.length === 0) return [];
    // A sub-opportunity's changes are filed under its opportunity's module, an opened record's under its own.
    const moduleOf = (row: AuditRowLike) => (row.entityType === 'SubOpportunity' ? 'sub-opportunities' : row.module);
    const [context, names] = await Promise.all([
        presentContext([...rows]),
        recordNames(
            rows.filter((row) => isRecordModule(moduleOf(row))).map((row) => ({ module: moduleOf(row), id: row.entityId })),
            viewer,
        ),
    ]);
    return rows.map((row) => {
        const item = toListItem(row, context);
        const record = names(moduleOf(row), row.entityId);
        return { id: item.id, at: item.createdAt, username: row.changedBy, action: item.actionLabel, summary: record.id ? item.summary : null, record };
    });
}

/** What each of `rows` changed in its record, field by field, by entry. A record that was made or deleted has none: all of it was. */
export async function changedFields(rows: readonly AuditRowLike[]): Promise<Map<string, PulseChangedField[]>> {
    if (rows.length === 0) return new Map();
    const labeler = await buildLabeler(await companyFormatsService.load());
    const empty = cellValue(null);
    const textOf = (value: string) => (value === empty ? null : value);
    return new Map(rows.map((row) => [String(row.id), fieldRows(row.action, row.module, parseChanges(row.changesJson), labeler).flatMap(({ label, before, after }) => (before === null || after === null ? [] : [{ label, before: textOf(before), after: textOf(after) }]))]));
}

/** One thing a person did. */
export const momentOf = (kind: PulseMoment['kind'], id: string, at: Date, over: Partial<PulseMoment> = {}): PulseMoment => ({ id: `${kind}:${id}`, kind, at: at.toISOString(), to: null, action: null, text: null, record: null, ...over });

/** What `presentEvents` tells, among the other things they did. */
export const changeMoment = ({ id, at, action, summary, record }: PulseEvent): PulseMoment => momentOf('change', id, new Date(at), { action, text: summary, record });

export const changesById = (ids: readonly bigint[]): Promise<AuditRowLike[]> => prisma.auditLog.findMany({ where: { id: { in: [...ids] } }, orderBy: { id: 'desc' } });

/** Entries read to find `count` things done. */
const SCAN = 12;

/** The last `count` things done by `usernames` between two moments, the newest first. */
export async function latestChanges(usernames: readonly string[], from: Date, to: Date, count: number, viewer: AuthUser): Promise<(PulseEvent & { username: string })[]> {
    if (usernames.length === 0) return [];
    const rows = await prisma.auditLog.findMany({ where: ownChanges(usernames, from, to), orderBy: { id: 'desc' }, take: count * SCAN });
    return presentEvents(onePerRequest(rows).slice(0, count), viewer);
}

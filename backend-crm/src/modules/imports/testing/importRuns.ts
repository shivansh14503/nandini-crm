import { Prisma } from '../../../generated/prisma/client.js';
import type { AuthUser } from '../../../types/user.types.js';
import type { DuplicateMatchDto } from '../../duplicates/duplicate.types.js';
import type { ImportJobData, ImportResult } from '../import.processor.js';
import { createImportRunStore, type ImportRunDb, type ImportRunRow } from '../importRun.store.js';

/**
 * DAT-04 test fixtures: an in-memory ImportRun table that understands the `where` / `orderBy` shapes the store sends,
 * the people and roles the access checks use, and a job / result / duplicate match to import.
 */

type Row = Record<string, unknown>;

function matches(row: Row, where: Record<string, unknown> = {}): boolean {
    return Object.entries(where).every(([key, cond]) => {
        if (key === 'OR') return (cond as Row[]).some((c) => matches(row, c));
        if (key === 'AND') return (cond as Row[]).every((c) => matches(row, c));
        const value = row[key];
        if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
            const c = cond as { in?: unknown[]; notIn?: unknown[]; lt?: Date | string; gt?: Date | string; gte?: Date | string; not?: unknown };
            if (c.in && !c.in.includes(value)) return false;
            if (c.notIn && c.notIn.includes(value)) return false;
            if (c.lt !== undefined && !(value !== null && value !== undefined && (value as Date | string) < c.lt)) return false;
            if (c.gt !== undefined && !(value !== null && value !== undefined && (value as Date | string) > c.gt)) return false;
            if (c.gte !== undefined && !(value !== null && value !== undefined && (value as Date | string) >= c.gte)) return false;
            if ('not' in c && value === c.not) return false;
            return true;
        }
        if (cond instanceof Date) return value instanceof Date && value.getTime() === cond.getTime();
        return value === cond;
    });
}

/** Sorts by Prisma's `orderBy` (`{ col: dir }` or a list of them); newest first when none is given. */
function sortRows(rows: Row[], orderBy: unknown): Row[] {
    const keys = (Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [{ createdAt: 'desc' }, { id: 'asc' }]) as Record<string, 'asc' | 'desc'>[];
    const cmp = (a: unknown, b: unknown) => {
        const x = a instanceof Date ? a.getTime() : (a as string | number);
        const y = b instanceof Date ? b.getTime() : (b as string | number);
        return x < y ? -1 : x > y ? 1 : 0;
    };
    return rows.sort((a, b) => {
        for (const key of keys) {
            const [col, dir] = Object.entries(key)[0];
            const c = cmp(a[col], b[col]);
            if (c) return dir === 'desc' ? -c : c;
        }
        return 0;
    });
}

const DEFAULTS: Row = {
    fileName: null, mode: 'add', onWarn: 'skip', matchBy: null, addUnmatched: false, mappingId: null, mappingName: null, mappingJson: null,
    headersKey: null, total: 0, processed: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0, warnedCreated: 0, detailsJson: null,
    message: null, originJson: null, startedAt: null, finishedAt: null, heartbeatAt: null, undoStatus: null, undoRequestId: null,
    undoOriginJson: null, undoOptionsJson: null, undoItemsJson: null, undoProcessed: 0, undoTotal: 0, undoCountsJson: null, undoDetailsJson: null,
    undoRequestedBy: null, undoRequestedAt: null, undoFinishedAt: null, undoClaimToken: null, undoHeartbeatAt: null,
};

export function memoryRuns(clock: { now: Date }) {
    const rows = new Map<string, Row>();
    const uniqueViolation = () => new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' });
    const db: ImportRunDb = {
        importRun: {
            async create({ data }) {
                if (rows.has(data.id as string)) throw uniqueViolation();
                rows.set(data.id as string, { ...DEFAULTS, createdAt: clock.now, ...data });
                return rows.get(data.id as string);
            },
            async updateMany({ where, data }) {
                let count = 0;
                for (const row of rows.values()) {
                    if (!matches(row, where)) continue;
                    for (const [key, value] of Object.entries(data)) {
                        row[key] = value && typeof value === 'object' && 'increment' in value ? (row[key] as number) + (value as { increment: number }).increment : value;
                    }
                    count++;
                }
                return { count };
            },
            async findUnique({ where }) {
                return (rows.get(where.id) as unknown as ImportRunRow) ?? null;
            },
            async findMany({ where, orderBy, take }) {
                const found = sortRows([...rows.values()].filter((r) => matches(r, where)), orderBy);
                return found.slice(0, take ?? found.length) as unknown as ImportRunRow[];
            },
        },
    };
    return { db, rows };
}

/** A store over the in-memory table, with a clock the test moves (`tick`). */
export function setup() {
    const clock = { now: new Date('2026-12-05T10:00:00.000Z') };
    const mem = memoryRuns(clock);
    const store = createImportRunStore(() => mem.db, () => clock.now);
    const tick = (ms: number) => (clock.now = new Date(clock.now.getTime() + ms));
    return { clock, store, tick, rows: mem.rows, row: (id: string) => mem.rows.get(id) as unknown as ImportRunRow };
}

export const ASHA = { id: 7, username: 'asha', role: 'Sales' } as AuthUser;
/** The Data area, but no Leads access at all. */
export const DATA_ADMIN = { id: 8, username: 'dev', role: 'Data Admin' } as AuthUser;
export const HR_DATA = { id: 9, username: 'hr', role: 'HR Data' } as AuthUser;
export const NOBODY = { id: 10, username: 'ravi', role: 'Sales' } as AuthUser;

export const ROLES = [
    { name: 'Sales', adminPanel: false, permissions: {} },
    { name: 'Data Admin', adminPanel: true, adminAreas: ['data'], permissions: {} },
    { name: 'HR Data', adminPanel: true, adminAreas: ['users', 'data'], permissions: {} },
];

export const job = (over: Partial<ImportJobData> = {}): ImportJobData => ({
    importId: 'imp-1',
    entity: 'leads',
    rows: [{ rowNumber: 2, values: {} }, { rowNumber: 3, values: {} }, { rowNumber: 4, values: {} }],
    user: ASHA,
    fileName: 'leads.xlsx',
    duplicates: { onWarn: 'create' },
    mapping: { name: 'Lead Name' },
    headersKey: 'k'.repeat(64),
    ...over,
});

/** A match on a lead the importer could open (so it carries its id, number and name). */
export const match = (code: string, action: 'warn' | 'block' = 'warn'): DuplicateMatchDto =>
    ({
        ref: 'r', ruleId: 'leads.mobile', ruleLabel: 'Same mobile', action, acknowledged: false, field: 'mobile', fieldLabel: 'Mobile', method: 'phone',
        value: '+91', module: 'leads', matchedField: 'mobile', matchKind: 'exact', visible: true, id: 'l1', code, name: 'Ravi', organizationName: 'Acme', ownerName: 'Asha Rao',
    }) as DuplicateMatchDto;

export const result = (over: Partial<ImportResult> = {}): ImportResult => ({
    importId: 'imp-1',
    entity: 'leads',
    total: 3,
    processed: 3,
    created: 1,
    failed: [{ rowNumber: 4, errors: ['Name is required.'] }],
    skipped: [{ rowNumber: 3, matches: [match('LD-9')] }],
    warnedCreated: 0,
    updated: 0,
    unchanged: 0,
    cancelled: false,
    ...over,
});

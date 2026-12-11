import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mock } from 'node:test';
import { prisma } from '../../../config/prisma.js';
import { auditService, type AuditEntry } from '../../../services/audit.service.js';
import type { AuthUser } from '../../../types/user.types.js';
import { HttpError } from '../../../utils/httpError.js';
import { blankDocument, createBlock, createSection, documentSchema, type PdfDocument } from '../document/index.js';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';

/**
 * A Prisma double for PDF template service tests: PdfTemplate, PdfTemplateVersion and PdfSavedItem rows in memory, a `$transaction`
 * that rolls them back when the callback throws, audit entries captured. Call `restoreDelegates()` and
 * `mock.restoreAll()` after each test.
 */

export const admin: AuthUser = { id: 1, username: 'asha', role: 'Admin' };

type Row = Record<string, unknown> & { id: string };

const realDelegates = new Map<string, unknown>();
function stubDelegate(name: string, fake: unknown): void {
    const client = prisma as unknown as Record<string, unknown>;
    if (!realDelegates.has(name)) realDelegates.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}
export function restoreDelegates(): void {
    for (const [name, real] of realDelegates) Object.defineProperty(prisma, name, { value: real, configurable: true, writable: true });
    realDelegates.clear();
}

/** Plain-value equality on the keys the service filters by (plus `NOT: { id }`). */
function matches(row: Row, where: Record<string, unknown> = {}): boolean {
    return Object.entries(where).every(([key, value]) => {
        if (key === 'NOT') return !matches(row, value as Record<string, unknown>);
        if (value && typeof value === 'object') return true;
        return row[key] === value;
    });
}

function apply(row: Row, data: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(data)) {
        if (value && typeof value === 'object' && 'increment' in (value as object)) row[key] = (row[key] as number) + (value as { increment: number }).increment;
        else if (value !== undefined) row[key] = value;
    }
    row.updatedAt = new Date();
}

function table(defaults: () => Record<string, unknown>) {
    const rows: Row[] = [];
    const copy = (row: Row | undefined) => (row ? { ...row } : null);
    return {
        rows,
        model: {
            findFirst: async (args: { where?: Record<string, unknown>; orderBy?: Record<string, 'asc' | 'desc'> } = {}) => {
                const found = rows.filter((r) => matches(r, args.where));
                const [[key, dir] = []] = Object.entries(args.orderBy ?? {});
                if (key) found.sort((a, b) => ((a[key] as number) - (b[key] as number)) * (dir === 'desc' ? -1 : 1));
                return copy(found[0]);
            },
            findMany: async (args: { where?: Record<string, unknown>; orderBy?: Record<string, 'asc' | 'desc'> } = {}) => {
                const found = rows.filter((r) => matches(r, args.where)).map((r) => ({ ...r }));
                const [[key, dir] = []] = Object.entries(args.orderBy ?? {});
                if (key) found.sort((a, b) => ((a[key] as number) - (b[key] as number)) * (dir === 'desc' ? -1 : 1));
                return found;
            },
            findUnique: async ({ where }: { where: Record<string, unknown> }) => {
                const key = Object.values(where)[0] as Record<string, unknown>;
                return copy(rows.find((r) => matches(r, typeof key === 'object' ? key : where)));
            },
            findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
                const row = rows.find((r) => r.id === where.id);
                if (!row) throw new Error('not found');
                return { ...row };
            },
            create: async ({ data }: { data: Record<string, unknown> }) => {
                const row = { id: randomUUID(), ...defaults(), ...data } as Row;
                rows.push(row);
                return { ...row };
            },
            update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
                const row = rows.find((r) => r.id === where.id);
                if (!row) throw new Error('not found');
                apply(row, data);
                return { ...row };
            },
            count: async (args: { where?: Record<string, unknown> } = {}) => rows.filter((r) => matches(r, args.where)).length,
            updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
                const hit = rows.filter((r) => matches(r, where));
                hit.forEach((r) => apply(r, data));
                return { count: hit.length };
            },
        },
    };
}

export function setup() {
    const templates = table(() => ({
        description: null,
        isSystem: false,
        isDefault: false,
        isActive: true,
        draftJson: null,
        draftSavedBy: null,
        draftSavedAt: null,
        publishedVersionNo: 1,
        version: 1,
        updatedBy: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        isDeleted: false,
        deletedAt: null,
    }));
    const versions = table(() => ({ note: null, createdAt: new Date() }));
    const savedItems = table(() => ({ isSynced: false, revision: 1, createdAt: new Date(), updatedBy: null, updatedAt: null, isDeleted: false, deletedAt: null }));
    const client = {
        pdfTemplate: templates.model,
        pdfTemplateVersion: versions.model,
        pdfSavedItem: savedItems.model,
        formFieldDefinition: { findMany: async () => [] },
    };
    stubDelegate('pdfTemplate', templates.model);
    stubDelegate('pdfTemplateVersion', versions.model);
    stubDelegate('pdfSavedItem', savedItems.model);
    stubDelegate('formFieldDefinition', client.formFieldDefinition);
    stubDelegate('$transaction', async (fn: (tx: unknown) => Promise<unknown>) => {
        const tables = [templates.rows, versions.rows, savedItems.rows];
        const snapshot = tables.map((rows) => rows.map((r) => ({ ...r })));
        try {
            return await fn(client);
        } catch (err) {
            tables.forEach((rows, i) => rows.splice(0, rows.length, ...snapshot[i]));
            throw err;
        }
    });
    const audits: AuditEntry[] = [];
    mock.method(auditService, 'record', async (_tx: unknown, entry: AuditEntry) => {
        audits.push(entry);
    });
    return { templates: templates.rows, versions: versions.rows, savedItems: savedItems.rows, audits };
}

export const baseDoc = (): PdfDocument => {
    const doc = blankDocument(QUOTATION_FACTORY);
    doc.body = [createSection([100], [[createBlock('title', QUOTATION_FACTORY)]])];
    return documentSchema.parse(doc);
};
export const changed = (doc: PdfDocument): PdfDocument => ({ ...doc, page: { ...doc.page, margins: { ...doc.page.margins, top: doc.page.margins.top + 5 } } });

export const httpError = (code: number, detail?: string) => (err: unknown) => {
    assert.ok(err instanceof HttpError, String(err));
    assert.equal(err.statusCode, code);
    if (detail) assert.equal(err.code, detail);
    return true;
};

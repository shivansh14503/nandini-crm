import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { blankDocument, createBlock, createSection, documentSchema, type PdfDocument } from './document/index.js';
import { QUOTATION_FACTORY } from './systemTemplates/types.js';
import { pdfTemplateService } from './pdfTemplate.service.js';

/**
 * Draft and Publish (CRM-366) against a Prisma double: PdfTemplate and PdfTemplateVersion rows in memory, a
 * `$transaction` that rolls them back when the callback throws, audit entries captured.
 */

const admin: AuthUser = { id: 1, username: 'asha', role: 'Admin' };

type Row = Record<string, unknown> & { id: string };

const realDelegates = new Map<string, unknown>();
function stubDelegate(name: string, fake: unknown): void {
    const client = prisma as unknown as Record<string, unknown>;
    if (!realDelegates.has(name)) realDelegates.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}
function restoreDelegates(): void {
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
            findMany: async (args: { where?: Record<string, unknown> } = {}) => rows.filter((r) => matches(r, args.where)).map((r) => ({ ...r })),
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
            updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
                const hit = rows.filter((r) => matches(r, where));
                hit.forEach((r) => apply(r, data));
                return { count: hit.length };
            },
        },
    };
}

function setup() {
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
    const client = {
        pdfTemplate: templates.model,
        pdfTemplateVersion: versions.model,
        formFieldDefinition: { findMany: async () => [] },
    };
    stubDelegate('pdfTemplate', templates.model);
    stubDelegate('pdfTemplateVersion', versions.model);
    stubDelegate('formFieldDefinition', client.formFieldDefinition);
    stubDelegate('$transaction', async (fn: (tx: unknown) => Promise<unknown>) => {
        const snapshot = [templates.rows.map((r) => ({ ...r })), versions.rows.map((r) => ({ ...r }))];
        try {
            return await fn(client);
        } catch (err) {
            templates.rows.splice(0, templates.rows.length, ...snapshot[0]);
            versions.rows.splice(0, versions.rows.length, ...snapshot[1]);
            throw err;
        }
    });
    const audits: AuditEntry[] = [];
    mock.method(auditService, 'record', async (_tx: unknown, entry: AuditEntry) => {
        audits.push(entry);
    });
    return { templates: templates.rows, versions: versions.rows, audits };
}

const baseDoc = (): PdfDocument => {
    const doc = blankDocument(QUOTATION_FACTORY);
    doc.body = [createSection([100], [[createBlock('title', QUOTATION_FACTORY)]])];
    return documentSchema.parse(doc);
};
const changed = (doc: PdfDocument): PdfDocument => ({ ...doc, page: { ...doc.page, margins: { ...doc.page.margins, top: doc.page.margins.top + 5 } } });

const httpError = (code: number, detail?: string) => (err: unknown) => {
    assert.ok(err instanceof HttpError, String(err));
    assert.equal(err.statusCode, code);
    if (detail) assert.equal(err.code, detail);
    return true;
};

describe('PDF template drafts and publishing (CRM-366)', () => {
    let db: ReturnType<typeof setup>;
    beforeEach(() => {
        db = setup();
    });
    afterEach(() => {
        restoreDelegates();
        mock.restoreAll();
    });

    const create = (document = baseDoc()) => pdfTemplateService.create({ name: 'Export quote', module: 'QUOTATION', description: '', document }, admin);

    it('creating a template publishes its version 1', async () => {
        const created = await create();
        assert.equal(created.publishedVersionNo, 1);
        assert.equal(created.hasDraft, false);
        assert.equal(created.draft, null);
        assert.deepEqual(
            db.versions.map((v) => [v.templateId, v.versionNo, v.schemaVersion, v.createdBy]),
            [[created.id, 1, 1, 'asha']],
        );
        assert.equal(db.versions[0].documentJson, db.templates[0].documentJson);
    });

    it('saving keeps the changes as a draft: what prints stays the published version', async () => {
        const created = await create();
        const published = db.templates[0].documentJson;
        const saved = await pdfTemplateService.update(created.id, { version: created.version, name: 'Export quote (EU)', document: changed(created.document) }, admin);
        assert.equal(saved.name, 'Export quote (EU)', 'the name applies at once');
        assert.equal(db.templates[0].documentJson, published);
        assert.equal(saved.hasDraft, true);
        assert.equal(saved.draftSavedBy, 'asha');
        assert.ok(saved.draftSavedAt);
        assert.deepEqual(saved.draft, changed(created.document));
        assert.deepEqual(saved.document, created.document);
        assert.equal(saved.publishedVersionNo, 1);
        assert.equal(db.versions.length, 1);
    });

    it('saving the published document again leaves no draft', async () => {
        const created = await create();
        const drafted = await pdfTemplateService.update(created.id, { version: created.version, document: changed(created.document) }, admin);
        const back = await pdfTemplateService.update(created.id, { version: drafted.version, document: created.document }, admin);
        assert.equal(back.hasDraft, false);
        assert.equal(back.draftSavedAt, null);
        assert.equal(db.templates[0].draftSavedBy, null);
    });

    it('publishing the saved draft makes it print as the next version, with its note', async () => {
        const created = await create();
        const drafted = await pdfTemplateService.update(created.id, { version: created.version, document: changed(created.document) }, admin);
        const published = await pdfTemplateService.publish(created.id, { version: drafted.version, note: 'Wider top margin' }, admin);
        assert.equal(published.publishedVersionNo, 2);
        assert.equal(published.hasDraft, false);
        assert.deepEqual(published.document, changed(created.document));
        assert.deepEqual(
            db.versions.map((v) => [v.versionNo, v.note]),
            [
                [1, null],
                [2, 'Wider top margin'],
            ],
        );
        assert.equal(db.versions[1].documentJson, db.templates[0].documentJson);
        const entry = db.audits.find((a) => a.action === 'PUBLISH');
        assert.ok(entry);
        assert.deepEqual((entry.changes as Record<string, unknown>).publishedVersionNo, { from: 1, to: 2 });
        assert.equal((entry.changes as Record<string, unknown>).note, 'Wider top margin');
    });

    it('publishing from the builder sends its document, unsaved changes included', async () => {
        const created = await create();
        const published = await pdfTemplateService.publish(created.id, { version: created.version, document: changed(created.document) }, admin);
        assert.equal(published.publishedVersionNo, 2);
        assert.deepEqual(published.document, changed(created.document));
        assert.equal(db.versions[1].note, null);
    });

    it('refuses to publish nothing new', async () => {
        const created = await create();
        await assert.rejects(pdfTemplateService.publish(created.id, { version: created.version }, admin), httpError(400, 'NOTHING_TO_PUBLISH'));
        await assert.rejects(pdfTemplateService.publish(created.id, { version: created.version, document: created.document }, admin), httpError(400, 'NOTHING_TO_PUBLISH'));
        assert.equal(db.versions.length, 1);
    });

    it('refuses a stale version and leaves no version row behind', async () => {
        const created = await create();
        await pdfTemplateService.update(created.id, { version: created.version, document: changed(created.document) }, admin);
        await assert.rejects(pdfTemplateService.publish(created.id, { version: created.version }, admin), httpError(409, 'VERSION_CONFLICT'));
        assert.equal(db.versions.length, 1);
        assert.equal(db.templates[0].publishedVersionNo, 1);
    });

    it('discarding the draft returns to the published version', async () => {
        const created = await create();
        const drafted = await pdfTemplateService.update(created.id, { version: created.version, document: changed(created.document) }, admin);
        const discarded = await pdfTemplateService.discardDraft(created.id, { version: drafted.version }, admin);
        assert.equal(discarded.hasDraft, false);
        assert.equal(discarded.draft, null);
        assert.equal(discarded.publishedVersionNo, 1);
        assert.ok(db.audits.some((a) => a.action === 'DISCARD_DRAFT'));
        // Nothing to discard: nothing changes, nothing is audited.
        const again = await pdfTemplateService.discardDraft(created.id, { version: discarded.version }, admin);
        assert.equal(again.version, discarded.version);
        assert.equal(db.audits.filter((a) => a.action === 'DISCARD_DRAFT').length, 1);
    });

    it('system templates cannot be published', async () => {
        const created = await create();
        db.templates[0].isSystem = true;
        await assert.rejects(pdfTemplateService.publish(created.id, { version: created.version, document: changed(created.document) }, admin), httpError(403));
    });

    it('a duplicate starts at version 1 from the published document, not the draft', async () => {
        const created = await create();
        await pdfTemplateService.update(created.id, { version: created.version, document: changed(created.document) }, admin);
        const copy = await pdfTemplateService.duplicate(created.id, {}, admin);
        assert.equal(copy.publishedVersionNo, 1);
        assert.equal(copy.hasDraft, false);
        assert.deepEqual(copy.document, created.document);
        const row = db.versions.find((v) => v.templateId === copy.id);
        assert.equal(row?.note, 'Copied from "Export quote" version 1');
    });
});

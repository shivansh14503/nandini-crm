import { StatusCodes } from 'http-status-codes';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { PdfTemplate, Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { hasAdminArea } from '../shared/accessControl.js';
import { runInTransaction } from '../shared/transactions.js';
import {
    DOCUMENT_VERSION,
    collectDocumentAssetKeys,
    registryRefsOf,
    renameDocumentAssetKeys,
    showRulesOf,
    validateDocumentRefs,
    type PdfDocument,
} from './document/index.js';
import { slugify } from './format.js';
import { showRuleIssues } from './showRules.js';
import { getFieldRegistry } from './fieldRegistry.js';
import { decodeBase64, pdfAssetService } from './pdfAsset.service.js';
import type { PdfFieldRegistry, PdfModule } from './pdf.types.js';
import {
    documentSummary,
    parseStoredDocument,
    toAuditSnapshot,
    toModule,
    toPdfTemplateDto,
    toPdfTemplateListItem,
    toPdfTemplateVersionItem,
    type PdfTemplateDto,
    type PdfTemplateFileExportDto,
    type PdfTemplateImportDto,
    type PdfTemplateListItemDto,
    type PdfTemplateVersionDto,
    type PdfTemplateVersionItemDto,
} from './pdfTemplate.mapper.js';
import {
    activeBodySchema,
    assetUploadSchema,
    discardDraftBodySchema,
    duplicateBodySchema,
    exportQuerySchema,
    listQuerySchema,
    publishBodySchema,
    restoreBodySchema,
    versionParamsSchema,
    templateCreateSchema,
    templateUpdateSchema,
    templateFileHeaderSchema,
    templateFileSchema,
    TEMPLATE_FILE_FORMAT,
    TEMPLATE_FILE_VERSION,
    type TemplateCreateInput,
    type TemplateFile,
    type TemplateUpdateInput,
} from './pdfTemplate.validator.js';

/**
 * Admin-managed PDF templates (block documents, see document/schema.ts). Every mutation is audited (entityType
 * PdfTemplate) and bumps `version`, the optimistic-concurrency token clients must send back on update
 * (409 VERSION_CONFLICT when stale). System templates are seeded from code: only isActive / isDefault may
 * change; admins duplicate them to edit.
 *
 * Draft and Publish (CRM-366): saving the builder writes `draftJson`; PDFs keep printing `documentJson` until Publish
 * copies the draft there as a new PdfTemplateVersion. Creating or duplicating a template publishes its version 1.
 */

/** Holders of the Customization admin area (Admin › PDF Templates) also list inactive templates (SEC-10). */
export const isPdfAdmin = (user: AuthUser): boolean => hasAdminArea(user, 'customization');

const notFound = () => HttpError.notFound('PDF template not found');

const CONTENT_KEYS = ['name', 'description', 'document'] as const;

/** Max stored document size (UTF-8 bytes). */
export const DOCUMENT_MAX_BYTES = 2 * 1024 * 1024;

async function findTemplate(client: TransactionClient | typeof prisma, id: string): Promise<PdfTemplate> {
    const row = await client.pdfTemplate.findFirst({ where: { id, isDeleted: false } });
    if (!row) throw notFound();
    return row;
}

async function assertUniqueName(client: TransactionClient | typeof prisma, module: string, name: string, exceptId?: string): Promise<void> {
    const clash = await client.pdfTemplate.findFirst({
        where: { module, name, isDeleted: false, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
        select: { id: true },
    });
    if (clash) throw HttpError.conflict(`A ${module.toLowerCase()} template named "${name}" already exists.`, [{ message: 'Name is already in use.', path: ['name'] }]);
}

/** The first of `name(1)`, `name(2)`, … (cut to 120 characters) that no other template of the module uses. */
async function firstFreeName(client: TransactionClient, module: string, name: (n: number) => string): Promise<string> {
    for (let n = 1; ; n++) {
        const candidate = name(n).slice(0, 120).trim();
        if (!(await client.pdfTemplate.findFirst({ where: { module, name: candidate, isDeleted: false }, select: { id: true } }))) return candidate;
    }
}

/** Registry lookups used to check a document's field paths and line-item columns. */
export const registryRefs = (registry: PdfFieldRegistry) => registryRefsOf(registry);

/** 400 listing every problem when the document references unknown fields / columns or breaks band rules. */
export function assertDocumentValid(document: PdfDocument, registry: PdfFieldRegistry): string {
    const issues = [...validateDocumentRefs(document, registryRefs(registry)), ...showRuleIssues(showRulesOf(document), registry.fields)];
    if (issues.length) {
        throw HttpError.badRequest(
            issues.length === 1 ? issues[0].message : `The template has ${issues.length} problems: ${issues[0].message}`,
            issues.map((i) => ({ message: i.message, path: ['document', ...i.path.map(String)] })),
        );
    }
    const json = JSON.stringify(document);
    if (Buffer.byteLength(json, 'utf8') > DOCUMENT_MAX_BYTES) throw HttpError.badRequest('The template is too large.');
    return json;
}

/** The row's document, or a 422 when it is unreadable (should only happen to a row the seed hasn't refreshed). */
export function documentOf(row: PdfTemplate): PdfDocument {
    const doc = parseStoredDocument(row.documentJson);
    if (!doc) {
        throw new HttpError(`Template "${row.name}" is damaged and can't be rendered. Restart the API to re-seed system templates, or recreate it.`, StatusCodes.UNPROCESSABLE_ENTITY, {
            code: 'PDF_TEMPLATE_INVALID',
        });
    }
    return doc;
}

const versionConflict = () =>
    new HttpError('This template was changed by someone else. Reload it to see their changes, or overwrite them.', StatusCodes.CONFLICT, {
        code: 'VERSION_CONFLICT',
    });

/** Clears isDefault on every other template of the module (bumping their versions). */
async function clearOtherDefaults(tx: TransactionClient, module: string, exceptId: string, user: AuthUser): Promise<void> {
    await tx.pdfTemplate.updateMany({
        where: { module, isDefault: true, isDeleted: false, NOT: { id: exceptId } },
        data: { isDefault: false, version: { increment: 1 }, updatedBy: user.username },
    });
}

type TemplateImage = TemplateFile['images'][number];

type TemplateAuditAction = 'CREATE' | 'UPDATE' | 'DELETE' | 'STATUS_CHANGE' | 'SET_DEFAULT' | 'DUPLICATE' | 'PUBLISH' | 'DISCARD_DRAFT' | 'EXPORT' | 'IMPORT';

async function audit(tx: TransactionClient, row: PdfTemplate, action: TemplateAuditAction, user: AuthUser, changes: unknown) {
    await auditService.record(tx, { entityType: 'PdfTemplate', entityId: row.id, action, changedBy: user.username, changes });
}

/** The number the template's next published version gets (1 for a new template). */
export async function nextVersionNo(tx: TransactionClient, templateId: string): Promise<number> {
    const last = await tx.pdfTemplateVersion.findFirst({ where: { templateId }, orderBy: { versionNo: 'desc' }, select: { versionNo: true } });
    return (last?.versionNo ?? 0) + 1;
}

/** Records a published document as version `versionNo` of the template (PdfTemplateVersion). */
export async function addVersion(tx: TransactionClient, templateId: string, versionNo: number, documentJson: string, createdBy: string, note: string | null): Promise<void> {
    await tx.pdfTemplateVersion.create({ data: { templateId, versionNo, documentJson, schemaVersion: DOCUMENT_VERSION, note: note || null, createdBy } });
}

/** The published document as it would be stored today (defaults filled in), to tell a draft that changes nothing. */
const publishedJson = (row: PdfTemplate): string => {
    const doc = parseStoredDocument(row.documentJson);
    return doc ? JSON.stringify(doc) : '';
};

const readOnlySystem = () => HttpError.forbidden('System templates are read-only. Duplicate the template to customize it.');

/** Publishes `document` as the template's next version (validated; the draft is cleared). Shared by Publish and Restore. */
async function publishDocument(current: PdfTemplate, version: number, document: PdfDocument, note: string | null, user: AuthUser): Promise<PdfTemplateDto> {
    const documentJson = assertDocumentValid(document, await getFieldRegistry(toModule(current.module)));
    if (documentJson === publishedJson(current)) throw nothingToPublish(current);
    const id = current.id;
    const row = await runInTransaction(async (tx) => {
        // The guarded update comes first: a second publish of the same version waits on the row, then finds it changed.
        const versionNo = await nextVersionNo(tx, id);
        const { count } = await tx.pdfTemplate.updateMany({
            where: { id, version, isDeleted: false },
            data: {
                documentJson,
                pageSize: document.page.size,
                orientation: document.page.orientation,
                draftJson: null,
                draftSavedBy: null,
                draftSavedAt: null,
                publishedVersionNo: versionNo,
                version: { increment: 1 },
                updatedBy: user.username,
            },
        });
        if (count === 0) throw versionConflict();
        await addVersion(tx, id, versionNo, documentJson, user.username, note);
        const updated = await tx.pdfTemplate.findUniqueOrThrow({ where: { id } });
        await audit(tx, updated, 'PUBLISH', user, {
            publishedVersionNo: { from: current.publishedVersionNo, to: versionNo },
            document: { from: documentSummary(current.documentJson), to: documentSummary(documentJson) },
            ...(note ? { note } : {}),
        });
        return updated;
    });
    return toPdfTemplateDto(row, documentOf(row));
}

/** A version's document as the current model reads it (older shapes upgraded); 422 when it no longer reads. */
function versionDocument(row: { versionNo: number; documentJson: string }, templateName: string): PdfDocument {
    const doc = parseStoredDocument(row.documentJson);
    if (!doc) {
        throw new HttpError(`Version ${row.versionNo} of "${templateName}" can't be read.`, StatusCodes.UNPROCESSABLE_ENTITY, { code: 'PDF_TEMPLATE_INVALID' });
    }
    return doc;
}

const nothingToPublish = (row: PdfTemplate) =>
    new HttpError(`There are no changes to publish: the template is the same as version ${row.publishedVersionNo}.`, StatusCodes.BAD_REQUEST, { code: 'NOTHING_TO_PUBLISH' });

function createData(input: TemplateCreateInput, documentJson: string, user: AuthUser, isSystem = false): Prisma.PdfTemplateUncheckedCreateInput {
    return {
        name: input.name,
        module: input.module,
        description: input.description || null,
        isSystem,
        isDefault: input.isDefault,
        isActive: input.isActive,
        pageSize: input.document.page.size,
        orientation: input.document.page.orientation,
        documentJson,
        createdBy: user.username,
        updatedBy: user.username,
    };
}

export const pdfTemplateService = {
    /** Lightweight list (no document). Inactive templates are listed for admins only. */
    async list(query: unknown, user: AuthUser): Promise<PdfTemplateListItemDto[]> {
        const { module, includeInactive } = listQuerySchema.parse(query ?? {});
        const showInactive = Boolean(includeInactive) && isPdfAdmin(user);
        const rows = await prisma.pdfTemplate.findMany({
            where: { isDeleted: false, ...(module ? { module } : {}), ...(showInactive ? {} : { isActive: true }) },
            orderBy: [{ isDefault: 'desc' }, { isSystem: 'desc' }, { name: 'asc' }],
        });
        return rows.map(toPdfTemplateListItem);
    },

    async get(id: string): Promise<PdfTemplateDto> {
        const row = await findTemplate(prisma, id);
        return toPdfTemplateDto(row, documentOf(row));
    },

    async create(body: unknown, user: AuthUser): Promise<PdfTemplateDto> {
        const input = templateCreateSchema.parse(body);
        if (input.isDefault && !input.isActive) throw HttpError.badRequest('The default template must be active.', [{ message: 'Activate the template to make it the default.', path: ['isDefault'] }]);
        const documentJson = assertDocumentValid(input.document, await getFieldRegistry(input.module));
        const row = await runInTransaction(async (tx) => {
            await assertUniqueName(tx, input.module, input.name);
            const created = await tx.pdfTemplate.create({ data: createData(input, documentJson, user) });
            await addVersion(tx, created.id, 1, documentJson, user.username, null);
            if (created.isDefault) await clearOtherDefaults(tx, created.module, created.id, user);
            await audit(tx, created, 'CREATE', user, toAuditSnapshot(created));
            return created;
        });
        return toPdfTemplateDto(row, input.document);
    },

    async update(id: string, body: unknown, user: AuthUser): Promise<PdfTemplateDto> {
        const input: TemplateUpdateInput = templateUpdateSchema.parse(body);
        const current = await findTemplate(prisma, id);
        if (input.version !== current.version) throw versionConflict();

        if (current.isSystem && CONTENT_KEYS.some((key) => input[key] !== undefined)) throw readOnlySystem();
        const isActive = input.isActive ?? current.isActive;
        const isDefault = input.isDefault ?? current.isDefault;
        if (current.isDefault && input.isDefault === false) {
            throw HttpError.badRequest('A module always needs a default template. Set another template as the default instead.');
        }
        if (isDefault && !isActive) throw HttpError.badRequest('The default template cannot be deactivated.');

        const documentJson = input.document ? assertDocumentValid(input.document, await getFieldRegistry(toModule(current.module))) : null;
        // The document is saved as the draft; one that matches the published version simply has no draft.
        const draftJson = documentJson === null ? undefined : documentJson === publishedJson(current) ? null : documentJson;

        const data: Prisma.PdfTemplateUpdateManyMutationInput = {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.description !== undefined ? { description: input.description || null } : {}),
            ...(draftJson !== undefined ? { draftJson, draftSavedBy: draftJson ? user.username : null, draftSavedAt: draftJson ? new Date() : null } : {}),
            isActive,
            isDefault,
            version: { increment: 1 },
            updatedBy: user.username,
        };

        const row = await runInTransaction(async (tx) => {
            if (input.name !== undefined && input.name !== current.name) await assertUniqueName(tx, current.module, input.name, id);
            const { count } = await tx.pdfTemplate.updateMany({ where: { id, version: input.version, isDeleted: false }, data });
            if (count === 0) throw versionConflict();
            if (isDefault && !current.isDefault) await clearOtherDefaults(tx, current.module, id, user);
            const updated = await tx.pdfTemplate.findUniqueOrThrow({ where: { id } });
            const changes = diffRecords(toAuditSnapshot(current), toAuditSnapshot(updated));
            delete changes.version;
            if (Object.keys(changes).length) await audit(tx, updated, 'UPDATE', user, changes);
            return updated;
        });
        return toPdfTemplateDto(row, documentOf(row));
    },

    async duplicate(id: string, body: unknown, user: AuthUser): Promise<PdfTemplateDto> {
        const { name: requestedName } = duplicateBodySchema.parse(body ?? {});
        const source = await findTemplate(prisma, id);
        documentOf(source);
        const row = await runInTransaction(async (tx) => {
            if (requestedName) await assertUniqueName(tx, source.module, requestedName);
            const name = requestedName ?? (await firstFreeName(tx, source.module, (n) => `${source.name} (Copy${n > 1 ? ` ${n}` : ''})`));
            const created = await tx.pdfTemplate.create({
                data: {
                    name,
                    module: source.module,
                    description: source.description,
                    isSystem: false,
                    isDefault: false,
                    isActive: true,
                    pageSize: source.pageSize,
                    orientation: source.orientation,
                    documentJson: source.documentJson,
                    createdBy: user.username,
                    updatedBy: user.username,
                },
            });
            await addVersion(tx, created.id, 1, source.documentJson, user.username, `Copied from "${source.name}" version ${source.publishedVersionNo}`);
            await audit(tx, created, 'DUPLICATE', user, { sourceId: source.id, sourceName: source.name, sourceVersionNo: source.publishedVersionNo, ...toAuditSnapshot(created) });
            return created;
        });
        return toPdfTemplateDto(row, documentOf(row));
    },

    /**
     * The template as a file another CRM can import (CRM-429): the published design (or with `which=draft` the saved,
     * unpublished changes when there are any) and the uploaded images it uses, inline as base64. Images the store no
     * longer has are left out. Issuing companies (Quotation) are this CRM's own and aren't carried.
     */
    async exportFile(id: string, query: unknown, user: AuthUser): Promise<PdfTemplateFileExportDto> {
        const { which } = exportQuerySchema.parse(query ?? {});
        const row = await findTemplate(prisma, id);
        const draft = which === 'draft' ? parseStoredDocument(row.draftJson) : null;
        const document = draft ?? documentOf(row);
        const images: TemplateImage[] = [];
        for (const key of collectDocumentAssetKeys(document)) {
            const image = await pdfAssetService.find(key);
            if (image) images.push({ key, fileName: image.fileName, mimeType: image.mimeType as TemplateImage['mimeType'], data: image.data.toString('base64') });
        }
        await runInTransaction((tx) => audit(tx, row, 'EXPORT', user, { exported: draft ? 'draft' : `version ${row.publishedVersionNo}`, images: images.length }));
        return {
            fileName: `${slugify(row.name, 60) || 'template'}.pdf-template.json`,
            file: {
                format: TEMPLATE_FILE_FORMAT,
                formatVersion: TEMPLATE_FILE_VERSION,
                exportedAt: new Date().toISOString(),
                template: { name: row.name, module: toModule(row.module), description: row.description ?? '' },
                document,
                images,
            },
        };
    },

    /**
     * A new template from an exported file (CRM-429), inactive until an admin looks at it, for the file's module. The
     * design is checked like any save (fields this CRM doesn't have are refused) before any image is stored. Images:
     * the same picture already here is reused; a key that is free is kept; a key taken by another picture (or not
     * valid for uploads) gets a new key and the design is rewritten to it. A clashing name gets " (Imported)".
     */
    async importFile(body: unknown, user: AuthUser): Promise<PdfTemplateImportDto> {
        const header = templateFileHeaderSchema.safeParse(body);
        if (!header.success) throw HttpError.badRequest('This is not a PDF template file.');
        if (header.data.formatVersion > TEMPLATE_FILE_VERSION) {
            throw HttpError.badRequest('This template file comes from a newer version of the CRM. Update this CRM, then import it again.');
        }
        const file = templateFileSchema.parse(body);
        const { module } = file.template;
        const registry = await getFieldRegistry(module);
        assertDocumentValid(file.document, registry);

        const used = new Set(collectDocumentAssetKeys(file.document));
        const rename: Record<string, string> = {};
        let imagesAdded = 0;
        let imagesReused = 0;
        for (const image of file.images) {
            if (!used.has(image.key) || Object.hasOwn(rename, image.key)) continue;
            const existing = await pdfAssetService.find(image.key);
            if (existing?.data.equals(decodeBase64(image.data))) {
                imagesReused++;
                continue;
            }
            const keepKey = !existing && assetUploadSchema.shape.key.safeParse(image.key).success;
            const stored = await pdfAssetService.upload({ fileName: image.fileName, mimeType: image.mimeType, data: image.data, key: keepKey ? image.key : undefined }, user);
            if (stored.key !== image.key) rename[image.key] = stored.key;
            imagesAdded++;
        }
        const carried = new Set(file.images.map((image) => image.key));
        const imagesMissing: string[] = [];
        for (const key of used) {
            if (!carried.has(key) && !(await pdfAssetService.find(key))) imagesMissing.push(key);
        }

        const document = Object.keys(rename).length ? renameDocumentAssetKeys(file.document, rename) : file.document;
        const documentJson = assertDocumentValid(document, registry);
        const row = await runInTransaction(async (tx) => {
            const base = file.template.name;
            const name = await firstFreeName(tx, module, (n) => (n === 1 ? base : `${base} (Imported${n > 2 ? ` ${n - 1}` : ''})`));
            const input = { name, module, description: file.template.description, isActive: false, isDefault: false, document };
            const created = await tx.pdfTemplate.create({ data: createData(input, documentJson, user) });
            await addVersion(tx, created.id, 1, documentJson, user.username, 'Imported from a template file');
            await audit(tx, created, 'IMPORT', user, { ...toAuditSnapshot(created), imagesAdded, imagesReused, ...(imagesMissing.length ? { imagesMissing } : {}) });
            return created;
        });
        return { template: toPdfTemplateDto(row, document), imagesAdded, imagesReused, imagesMissing };
    },

    /**
     * Publishes the sent document (the builder's, unsaved changes included) or the saved draft as the next version:
     * from then on PDFs print it. Clears the draft. 400 NOTHING_TO_PUBLISH when it matches the published version.
     */
    async publish(id: string, body: unknown, user: AuthUser): Promise<PdfTemplateDto> {
        const input = publishBodySchema.parse(body);
        const current = await findTemplate(prisma, id);
        if (input.version !== current.version) throw versionConflict();
        if (current.isSystem) throw readOnlySystem();
        const draft = input.document ?? parseStoredDocument(current.draftJson);
        if (!draft) throw nothingToPublish(current);
        return publishDocument(current, input.version, draft, input.note || null, user);
    },

    /** Drops the unpublished changes: the builder opens the published version again. No-op without a draft. */
    async discardDraft(id: string, body: unknown, user: AuthUser): Promise<PdfTemplateDto> {
        const { version } = discardDraftBodySchema.parse(body);
        const current = await findTemplate(prisma, id);
        if (version !== current.version) throw versionConflict();
        if (current.draftJson === null) return toPdfTemplateDto(current, documentOf(current));
        const row = await runInTransaction(async (tx) => {
            const { count } = await tx.pdfTemplate.updateMany({
                where: { id, version, isDeleted: false },
                data: { draftJson: null, draftSavedBy: null, draftSavedAt: null, version: { increment: 1 }, updatedBy: user.username },
            });
            if (count === 0) throw versionConflict();
            const updated = await tx.pdfTemplate.findUniqueOrThrow({ where: { id } });
            await audit(tx, updated, 'DISCARD_DRAFT', user, { draft: { from: documentSummary(current.draftJson as string), to: null } });
            return updated;
        });
        return toPdfTemplateDto(row, documentOf(row));
    },

    /** Every published version, newest first, without documents (CRM-367). */
    async listVersions(id: string): Promise<PdfTemplateVersionItemDto[]> {
        const template = await findTemplate(prisma, id);
        const rows = await prisma.pdfTemplateVersion.findMany({
            where: { templateId: id },
            orderBy: { versionNo: 'desc' },
            select: { id: true, templateId: true, versionNo: true, schemaVersion: true, note: true, createdBy: true, createdAt: true },
        });
        return rows.map((row) => toPdfTemplateVersionItem(row, template.publishedVersionNo));
    },

    async getVersion(params: unknown): Promise<PdfTemplateVersionDto> {
        const { id, versionNo } = versionParamsSchema.parse(params);
        const template = await findTemplate(prisma, id);
        const row = await prisma.pdfTemplateVersion.findUnique({ where: { templateId_versionNo: { templateId: id, versionNo } } });
        if (!row) throw HttpError.notFound(`Version ${versionNo} of this template doesn't exist.`);
        return { ...toPdfTemplateVersionItem(row, template.publishedVersionNo), document: versionDocument(row, template.name) };
    },

    /**
     * Restores an older version: into the draft (the builder opens it; Publish prints it), or with `publish` straight
     * away as the next version ("Restored version N"), e.g. to take back a change that printed wrong.
     */
    async restoreVersion(params: unknown, body: unknown, user: AuthUser): Promise<PdfTemplateDto> {
        const { id, versionNo } = versionParamsSchema.parse(params);
        const { version, publish } = restoreBodySchema.parse(body);
        const current = await findTemplate(prisma, id);
        if (version !== current.version) throw versionConflict();
        if (current.isSystem) throw readOnlySystem();
        const row = await prisma.pdfTemplateVersion.findUnique({ where: { templateId_versionNo: { templateId: id, versionNo } } });
        if (!row) throw HttpError.notFound(`Version ${versionNo} of this template doesn't exist.`);
        const document = versionDocument(row, current.name);
        if (publish) return publishDocument(current, version, document, `Restored version ${versionNo}`, user);

        const documentJson = assertDocumentValid(document, await getFieldRegistry(toModule(current.module)));
        // Restoring the version that prints simply drops the draft.
        const draftJson = documentJson === publishedJson(current) ? null : documentJson;
        const updated = await runInTransaction(async (tx) => {
            const { count } = await tx.pdfTemplate.updateMany({
                where: { id, version, isDeleted: false },
                data: { draftJson, draftSavedBy: draftJson ? user.username : null, draftSavedAt: draftJson ? new Date() : null, version: { increment: 1 }, updatedBy: user.username },
            });
            if (count === 0) throw versionConflict();
            const saved = await tx.pdfTemplate.findUniqueOrThrow({ where: { id } });
            const changes = diffRecords(toAuditSnapshot(current), toAuditSnapshot(saved));
            delete changes.version;
            await audit(tx, saved, 'UPDATE', user, { ...changes, reason: `Restored version ${versionNo} as the draft` });
            return saved;
        });
        return toPdfTemplateDto(updated, documentOf(updated));
    },

    async setDefault(id: string, user: AuthUser): Promise<PdfTemplateListItemDto> {
        const row = await runInTransaction(async (tx) => {
            const current = await findTemplate(tx, id);
            if (!current.isActive) throw HttpError.badRequest('Activate the template before making it the default.');
            if (current.isDefault) return current;
            const previous = await tx.pdfTemplate.findFirst({ where: { module: current.module, isDefault: true, isDeleted: false }, select: { id: true, name: true } });
            await clearOtherDefaults(tx, current.module, id, user);
            const updated = await tx.pdfTemplate.update({ where: { id }, data: { isDefault: true, version: { increment: 1 }, updatedBy: user.username } });
            await audit(tx, updated, 'SET_DEFAULT', user, { isDefault: { from: false, to: true }, previousDefault: previous?.name ?? null });
            return updated;
        });
        return toPdfTemplateListItem(row);
    },

    async setActive(id: string, body: unknown, user: AuthUser): Promise<PdfTemplateListItemDto> {
        const { isActive } = activeBodySchema.parse(body);
        const row = await runInTransaction(async (tx) => {
            const current = await findTemplate(tx, id);
            if (current.isActive === isActive) return current;
            if (!isActive && current.isDefault) throw HttpError.badRequest('The default template cannot be deactivated. Set another template as the default first.');
            const updated = await tx.pdfTemplate.update({ where: { id }, data: { isActive, version: { increment: 1 }, updatedBy: user.username } });
            await audit(tx, updated, 'STATUS_CHANGE', user, { isActive: { from: current.isActive, to: isActive } });
            return updated;
        });
        return toPdfTemplateListItem(row);
    },

    async remove(id: string, user: AuthUser): Promise<{ id: string }> {
        await runInTransaction(async (tx) => {
            const current = await findTemplate(tx, id);
            if (current.isSystem) throw HttpError.forbidden('System templates cannot be deleted. Deactivate it instead.');
            if (current.isDefault) throw HttpError.badRequest('The default template cannot be deleted. Set another template as the default first.');
            const deleted = await tx.pdfTemplate.update({
                where: { id },
                data: { isDeleted: true, deletedAt: new Date(), isActive: false, version: { increment: 1 }, updatedBy: user.username },
            });
            await audit(tx, deleted, 'DELETE', user, toAuditSnapshot(current));
        });
        return { id };
    },

    /**
     * The template to render: the explicit (active) one, else one of the record's preferred ones (the issuing
     * company's quotation templates: the module default when it is one of them, else the first active by name), else
     * the module default, else the first active system template, else any active template. 404 when the module has none.
     */
    async resolveTemplate(module: PdfModule, templateId?: string, preferredTemplateIds: readonly string[] = []): Promise<PdfTemplate> {
        const base = { module, isDeleted: false, isActive: true } as const;
        if (templateId) {
            const row = await prisma.pdfTemplate.findFirst({ where: { ...base, id: templateId } });
            if (!row) throw HttpError.notFound('PDF template not found or inactive');
            return row;
        }
        const preferred = preferredTemplateIds.length
            ? await prisma.pdfTemplate.findFirst({ where: { ...base, id: { in: [...preferredTemplateIds] } }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] })
            : null;
        if (preferred) return preferred;
        const row =
            (await prisma.pdfTemplate.findFirst({ where: { ...base, isDefault: true } })) ??
            (await prisma.pdfTemplate.findFirst({ where: { ...base, isSystem: true }, orderBy: { name: 'asc' } })) ??
            (await prisma.pdfTemplate.findFirst({ where: base, orderBy: { name: 'asc' } }));
        if (!row) throw HttpError.notFound('No active PDF template is available. Ask an administrator to activate one.');
        return row;
    },
};

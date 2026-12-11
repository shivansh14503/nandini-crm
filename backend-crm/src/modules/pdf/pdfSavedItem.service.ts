import { StatusCodes } from 'http-status-codes';
import { prisma } from '../../config/prisma.js';
import type { PdfSavedItem, Prisma } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { toIso } from '../../utils/mappers.js';
import { runInTransaction } from '../shared/transactions.js';
import {
    applySyncedItem,
    savedItemContentSchema,
    showRulesInBlock,
    showRulesInSection,
    validateBlockRefs,
    validateSectionRefs,
    withoutSyncLinks,
    type SavedItemContent,
} from './document/index.js';
import { showRuleIssues } from './showRules.js';
import { getFieldRegistry } from './fieldRegistry.js';
import type { PdfModule } from './pdf.types.js';
import { documentSummary, parseStoredDocument, toModule } from './pdfTemplate.mapper.js';
import { addVersion, assertDocumentValid, nextVersionNo, registryRefs } from './pdfTemplate.service.js';
import { savedItemCreateSchema, savedItemListQuerySchema, savedItemSyncSchema } from './pdfTemplate.validator.js';

/**
 * The builder's "Saved" library: sections / blocks an admin saved, shared by every template of the module.
 * Inserting one places a copy (with fresh ids) in the template, so later edits or deletes never change templates,
 * unless the item is synced (CRM-431): its copies stay linked, and "Update everywhere" (`sync`) changes them all.
 */

export interface PdfSavedItemDto {
    id: string;
    module: PdfModule;
    name: string;
    kind: 'section' | 'block';
    content: SavedItemContent;
    /** Copies stay linked to it (CRM-431). */
    synced: boolean;
    /** Bumped by every update of a synced item. */
    revision: number;
    createdBy: string;
    createdAt: string;
    updatedBy: string;
    updatedAt: string | null;
}

/** "Update everywhere": the item now, and the other templates that took the update. */
export interface PdfSavedItemSyncDto {
    item: PdfSavedItemDto;
    templates: { id: string; name: string }[];
}

const MAX_ITEMS_PER_MODULE = 200;

function toDto(row: PdfSavedItem): PdfSavedItemDto | null {
    try {
        const parsed = savedItemContentSchema.safeParse(JSON.parse(row.contentJson));
        if (!parsed.success) return null;
        return {
            id: row.id,
            module: toModule(row.module),
            name: row.name,
            kind: parsed.data.kind,
            content: parsed.data,
            synced: row.isSynced,
            revision: row.revision,
            createdBy: row.createdBy,
            createdAt: toIso(row.createdAt),
            updatedBy: row.updatedBy ?? '',
            updatedAt: row.updatedAt ? toIso(row.updatedAt) : null,
        };
    } catch {
        return null;
    }
}

/** 400 listing the content's problems against the module's fields (unknown fields, bad show / hide rules). */
async function assertContentValid(module: PdfModule, content: SavedItemContent): Promise<void> {
    const registry = await getFieldRegistry(module);
    const refs = registryRefs(registry);
    const issues =
        content.kind === 'section'
            ? [...validateSectionRefs(content.section, null, refs), ...showRuleIssues(showRulesInSection(content.section), registry.fields)]
            : [...validateBlockRefs(content.block, null, refs, [], true), ...showRuleIssues(showRulesInBlock(content.block), registry.fields)];
    if (issues.length) throw HttpError.badRequest(issues[0].message, issues.map((i) => ({ message: i.message, path: ['content', ...i.path.map(String)] })));
}

const syncConflict = (name: string) =>
    new HttpError(`Someone updated "${name}" from another template after this copy was brought up to date. Use Get latest, then make your change again.`, StatusCodes.CONFLICT, {
        code: 'SYNC_CONFLICT',
    });

export const pdfSavedItemService = {
    async list(query: unknown): Promise<PdfSavedItemDto[]> {
        const { module } = savedItemListQuerySchema.parse(query ?? {});
        const rows = await prisma.pdfSavedItem.findMany({ where: { module, isDeleted: false }, orderBy: [{ createdAt: 'desc' }] });
        return rows.map(toDto).filter((d): d is PdfSavedItemDto => d !== null);
    },

    async create(body: unknown, user: AuthUser): Promise<PdfSavedItemDto> {
        const input = savedItemCreateSchema.parse(body);
        // A library item holds no links of its own (the part it was saved from may be a synced copy).
        const content = withoutSyncLinks(input.content);
        await assertContentValid(input.module, content);
        const row = await runInTransaction(async (tx) => {
            const count = await tx.pdfSavedItem.count({ where: { module: input.module, isDeleted: false } });
            if (count >= MAX_ITEMS_PER_MODULE) throw HttpError.badRequest(`The library is full (${MAX_ITEMS_PER_MODULE} items). Delete some saved items first.`);
            const created = await tx.pdfSavedItem.create({
                data: { module: input.module, name: input.name, kind: content.kind, contentJson: JSON.stringify(content), isSynced: input.synced, createdBy: user.username },
            });
            await auditService.record(tx, {
                entityType: 'PdfSavedItem',
                entityId: created.id,
                action: 'CREATE',
                changedBy: user.username,
                changes: { name: input.name, kind: content.kind, ...(input.synced ? { synced: true } : {}) },
            });
            return created;
        });
        const dto = toDto(row);
        if (!dto) throw HttpError.badRequest('The saved item could not be read back.');
        return dto;
    },

    /**
     * "Update everywhere" for a synced item (CRM-431): the content becomes the item's next revision and replaces every
     * copy in the module's other templates: a published document is published again as a new version ("Synced …"), a
     * draft is updated as a draft. The sending template (`templateId`) is left alone: the builder saves its copy.
     * 409 SYNC_CONFLICT when the copy was based on an older revision (someone updated the item meanwhile).
     */
    async sync(id: string, body: unknown, user: AuthUser): Promise<PdfSavedItemSyncDto> {
        const input = savedItemSyncSchema.parse(body);
        const item = await prisma.pdfSavedItem.findFirst({ where: { id, isDeleted: false } });
        if (!item) throw HttpError.notFound('Saved item not found');
        if (!item.isSynced) throw HttpError.badRequest(`"${item.name}" is not a synced item.`);
        if (input.content.kind !== item.kind) throw HttpError.badRequest(`"${item.name}" is a ${item.kind}, so only a ${item.kind} can update it.`);
        const module = toModule(item.module);
        const content = withoutSyncLinks(input.content);
        await assertContentValid(module, content);
        if (input.revision !== item.revision) throw syncConflict(item.name);
        const revision = item.revision + 1;
        const registry = await getFieldRegistry(module);
        const note = `Synced "${item.name}" from the library`;

        const { row, templates } = await runInTransaction(async (tx) => {
            const { count } = await tx.pdfSavedItem.updateMany({
                where: { id, revision: item.revision, isDeleted: false },
                data: { contentJson: JSON.stringify(content), revision, updatedBy: user.username, updatedAt: new Date() },
            });
            if (count === 0) throw syncConflict(item.name);
            await auditService.record(tx, { entityType: 'PdfSavedItem', entityId: id, action: 'UPDATE', changedBy: user.username, changes: { name: item.name, revision: { from: item.revision, to: revision } } });

            // Stored JSON writes the link as `"itemId":"<id>"`: only templates holding it are read.
            const marker = `"itemId":"${id}"`;
            const users = await tx.pdfTemplate.findMany({
                where: { module, isDeleted: false, isSystem: false, OR: [{ documentJson: { contains: marker } }, { draftJson: { contains: marker } }], ...(input.templateId ? { NOT: { id: input.templateId } } : {}) },
                orderBy: { name: 'asc' },
            });
            const reached: { id: string; name: string }[] = [];
            for (const template of users) {
                const published = parseStoredDocument(template.documentJson);
                const draft = parseStoredDocument(template.draftJson);
                const newPublished = published ? applySyncedItem(published, id, { content, revision }) : null;
                const newDraft = draft ? applySyncedItem(draft, id, { content, revision }) : null;
                if (!newPublished?.count && !newDraft?.count) continue;
                const data: Prisma.PdfTemplateUpdateInput = { version: { increment: 1 }, updatedBy: user.username };
                let versionNo: number | null = null;
                if (newPublished?.count) {
                    data.documentJson = assertDocumentValid(newPublished.doc, registry);
                    versionNo = await nextVersionNo(tx, template.id);
                    data.publishedVersionNo = versionNo;
                    await addVersion(tx, template.id, versionNo, data.documentJson, user.username, note);
                }
                if (newDraft?.count) data.draftJson = assertDocumentValid(newDraft.doc, registry);
                await tx.pdfTemplate.update({ where: { id: template.id }, data });
                await auditService.record(tx, {
                    entityType: 'PdfTemplate',
                    entityId: template.id,
                    action: versionNo ? 'PUBLISH' : 'UPDATE',
                    changedBy: user.username,
                    changes: {
                        reason: note,
                        ...(versionNo ? { publishedVersionNo: { from: template.publishedVersionNo, to: versionNo }, document: { from: documentSummary(template.documentJson), to: documentSummary(data.documentJson as string) } } : {}),
                        ...(newDraft?.count ? { draft: 'updated' } : {}),
                    },
                });
                reached.push({ id: template.id, name: template.name });
            }
            const saved = await tx.pdfSavedItem.findUniqueOrThrow({ where: { id } });
            return { row: saved, templates: reached };
        });
        const dto = toDto(row);
        if (!dto) throw HttpError.badRequest('The saved item could not be read back.');
        return { item: dto, templates };
    },

    async remove(id: string, user: AuthUser): Promise<{ id: string }> {
        await runInTransaction(async (tx) => {
            const row = await tx.pdfSavedItem.findFirst({ where: { id, isDeleted: false } });
            if (!row) throw HttpError.notFound('Saved item not found');
            await tx.pdfSavedItem.update({ where: { id }, data: { isDeleted: true, deletedAt: new Date() } });
            await auditService.record(tx, { entityType: 'PdfSavedItem', entityId: id, action: 'DELETE', changedBy: user.username, changes: { name: row.name, kind: row.kind } });
        });
        return { id };
    },
};

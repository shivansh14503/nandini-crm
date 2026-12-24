import { StatusCodes } from 'http-status-codes';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { PaginatedResult } from '../../utils/apiResponse.js';
import { HttpError } from '../../utils/httpError.js';
import { daysAgo, text, toDateOnly } from '../../utils/mappers.js';
import { parsePagination } from '../../utils/pagination.js';
import { assertRecordAccess, buildAccessScopeWhere } from '../shared/accessControl.js';
import { runInTransaction, type BulkDeleteResult } from '../shared/transactions.js';
import { codeSearchPrefix } from '../shared/searchTerms.js';
import { RECORD_FILE_SELECT, toRecordFileDto, type RecordFileDto } from '../files/recordFile.dto.js';
import { loadModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import { DOCUMENT_INCLUDE, toDocumentDto, type DocumentDto } from './document.mapper.js';
import { DOCUMENT_SORT_FIELDS, documentCreateSchema, documentInputSchema, documentListQuerySchema } from './document.validator.js';
import { assertNoDocument, loadOpportunityForDocument, saveOpportunityDocument } from './document.write.js';

/**
 * Documents module (Activities › Documents): each opportunity's document, added, changed and removed here (CRM-693,
 * document.write.ts) or in the opportunity form's Documentation section (document.sync.ts). A document is visible while
 * its opportunity is live and to whoever the role's Documents rights reach at that opportunity's owner and creator.
 */

const notFound = () => HttpError.notFound('Document not found');

/** The document's opportunity, locked for the write; 404 when the document or its opportunity is gone. */
async function loadForWrite(tx: TransactionClient, id: string, user: AuthUser, action: 'edit' | 'delete') {
    const found = await tx.document.findUnique({ where: { id }, select: { opportunityId: true, opportunity: { select: { isDeleted: true } } } });
    if (!found || found.opportunity.isDeleted) throw notFound();
    const opportunity = await loadOpportunityForDocument(tx, found.opportunityId, user, action);
    // Removed on the opportunity form while this waited for the lock.
    if (opportunity.document?.id !== id) throw notFound();
    return { opportunity, document: opportunity.document };
}

export const documentService = {
    async list(query: unknown, user: AuthUser): Promise<PaginatedResult<DocumentDto>> {
        const page = parsePagination(query, DOCUMENT_SORT_FIELDS);
        const filters = documentListQuerySchema.parse(query ?? {});

        const opportunity: Prisma.OpportunityWhereInput[] = [{ isDeleted: false }, buildAccessScopeWhere(user, 'assignedTo', 'documents', 'view')];
        if (filters.opportunityId) opportunity.push({ id: filters.opportunityId });
        if (filters.organizationId) opportunity.push({ organizationId: filters.organizationId });
        if (filters.contactId) opportunity.push({ contactId: filters.contactId });
        if (filters.assignedTo) opportunity.push({ assignedTo: filters.assignedTo });
        if (filters.mine) opportunity.push({ assignedTo: user.username });

        const and: Prisma.DocumentWhereInput[] = [{ opportunity: { AND: opportunity } }];
        if (filters.createdWithinDays) and.push({ createdAt: { gte: daysAgo(filters.createdWithinDays) } });
        if (page.search) {
            const code = codeSearchPrefix(page.search, 'OPP');
            if (code) and.push({ opportunity: { opportunityCode: { startsWith: code } } });
            else {
                and.push({
                    OR: [
                        { documentNo: { contains: page.search } },
                        { documentFile: { fileName: { contains: page.search } } },
                        { opportunity: { opportunityCode: { contains: page.search } } },
                        { opportunity: { organizationName: { contains: page.search } } },
                        { opportunity: { contact: { contains: page.search } } },
                    ],
                });
            }
        }
        const where: Prisma.DocumentWhereInput = { AND: and };

        const [total, rows] = await Promise.all([
            prisma.document.count({ where }),
            prisma.document.findMany({ where, include: DOCUMENT_INCLUDE, orderBy: [page.orderBy, { id: 'asc' }], skip: page.skip, take: page.take }),
        ]);
        return { data: rows.map(toDocumentDto), total, page: page.page, limit: page.limit };
    },

    /**
     * The uploaded file of each document in `ids` the user may see (live opportunity, access scope), for the list's
     * "Download Selected Files" (the selection may span pages or come from "Select all matching"). Metadata only.
     */
    async filesByIds(ids: string[], user: AuthUser): Promise<{ id: string; documentFile: RecordFileDto | null }[]> {
        const out: { id: string; documentFile: RecordFileDto | null }[] = [];
        const scope = buildAccessScopeWhere(user, 'assignedTo', 'documents', 'view');
        // Chunks stay under SQL Server's parameter limit.
        for (let i = 0; i < ids.length; i += 1000) {
            const rows = await prisma.document.findMany({
                where: { id: { in: ids.slice(i, i + 1000) }, opportunity: { AND: [{ isDeleted: false }, scope] } },
                select: { id: true, documentFile: { select: RECORD_FILE_SELECT } },
            });
            for (const row of rows) out.push({ id: row.id, documentFile: row.documentFile ? toRecordFileDto(row.documentFile) : null });
        }
        return out;
    },

    async getById(id: string, user: AuthUser): Promise<DocumentDto> {
        const row = await prisma.document.findFirst({ where: { id, opportunity: { isDeleted: false } }, include: DOCUMENT_INCLUDE });
        if (!row) throw notFound();
        assertRecordAccess(user, row.opportunity, 'documents', 'view');
        return toDocumentDto(row);
    },

    /**
     * POST /documents: the document of an opportunity that has none (409 DUPLICATE_RECORD with it otherwise). Needs
     * Create (the route) and Documents Edit on that opportunity, as adding a sub-opportunity does.
     */
    async create(body: unknown, user: AuthUser): Promise<DocumentDto> {
        const { opportunityId, ...input } = documentCreateSchema.parse(body ?? {});
        const config = await loadModuleFieldConfig('opportunities');
        const id = await runInTransaction(async (tx) => {
            const opportunity = await loadOpportunityForDocument(tx, opportunityId, user, 'edit');
            assertNoDocument(opportunity, user);
            await saveOpportunityDocument(tx, opportunity, input, user, config);
            return (await tx.document.findUniqueOrThrow({ where: { opportunityId }, select: { id: true } })).id;
        });
        await cacheService.invalidateEntityCaches('opportunities');
        return documentService.getById(id, user);
    },

    /** PUT / PATCH /documents/:id: Document No, Document Date and Upload Doc (a partial edit keeps the rest). */
    async update(id: string, patch: Record<string, unknown>, user: AuthUser): Promise<DocumentDto> {
        const config = await loadModuleFieldConfig('opportunities');
        await runInTransaction(async (tx) => {
            const { opportunity, document } = await loadForWrite(tx, id, user, 'edit');
            const stored = { documentNo: text(document.documentNo), documentDate: toDateOnly(document.documentDate), documentFile: document.documentFileId };
            await saveOpportunityDocument(tx, opportunity, documentInputSchema.parse({ ...stored, ...patch }), user, config, { submitted: Object.keys(patch) });
        });
        await cacheService.invalidateEntityCaches('opportunities');
        return documentService.getById(id, user);
    },

    /** DELETE /documents/:id: Add Document turns No on its opportunity (refused while a Field Rule keeps it Yes). */
    async remove(id: string, user: AuthUser): Promise<void> {
        const config = await loadModuleFieldConfig('opportunities');
        await runInTransaction(async (tx) => {
            const { opportunity } = await loadForWrite(tx, id, user, 'delete');
            await saveOpportunityDocument(tx, opportunity, null, user, config);
        });
        await cacheService.invalidateEntityCaches('opportunities');
    },

    /**
     * POST /documents/bulk-delete: each document on its own; one that can't be deleted (a Field Rule keeps Add Document
     * Yes at its Sales Stage, its opportunity waits for approval, out of the role's reach) stays, listed in `skipped`.
     */
    async bulkRemove(ids: string[], user: AuthUser): Promise<BulkDeleteResult> {
        const result: BulkDeleteResult & { skipped: NonNullable<BulkDeleteResult['skipped']> } = { deleted: 0, ids: [], notFound: [], skipped: [] };
        for (const id of ids) {
            try {
                await documentService.remove(id, user);
                result.ids.push(id);
            } catch (err) {
                if (!(err instanceof HttpError)) throw err;
                if (err.statusCode === StatusCodes.NOT_FOUND) result.notFound.push(id);
                else result.skipped.push({ id, reason: err.errors?.[0]?.message ?? err.message });
            }
        }
        result.deleted = result.ids.length;
        return result;
    },
};

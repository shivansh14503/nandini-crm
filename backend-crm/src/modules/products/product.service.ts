import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { PaginatedResult } from '../../utils/apiResponse.js';
import { generateEntityCode } from '../../utils/codeGenerator.js';
import { HttpError } from '../../utils/httpError.js';
import { daysAgo } from '../../utils/mappers.js';
import { parsePagination } from '../../utils/pagination.js';
import { asPayload, checkModulePayload, loadModuleFieldConfig, validateModulePayload } from '../form-configs/customFieldValidator.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import { codeSearchPrefix } from '../shared/searchTerms.js';
import { assertDeletedRow, lockRecords, restoreData, runInTransaction, softDeleteData, type BulkDeleteResult } from '../shared/transactions.js';
import { enforceDuplicateRules } from '../duplicates/duplicate.engine.js';
import { dupLockKey } from '../duplicates/match/normalise.js';
import { ackChanges, restoreAckChanges } from '../shared/duplicateAudit.js';
import { loadProductUsage, usageOf, usedProductWhere } from './product.usage.js';
import { afterManufacturersAdded, ensureManufacturerOption } from './product.manufacturer.js';
import { toProductData, toProductDto, type ProductDto } from './product.mapper.js';
import { productStatusData } from './product.status.js';
import { manufacturerQuerySchema, PRODUCT_SORT_FIELDS, productInputSchema, productListQuerySchema, type ProductInput } from './product.validator.js';

const notFound = () => HttpError.notFound('Product not found');

/** One Manufacturer already in the catalog and how many live products carry it. */
export interface ManufacturerSuggestionDto {
    name: string;
    products: number;
}

/*
 * A new (or restored) product's name must not match a live product's: the `products.name` duplicate rule (modules/
 * duplicates, DAT-01), whose lock makes "check, then write" race-free. Its `onUpdate` is `never`, so renaming a product
 * to a name already in use is allowed (Jira CRM-108).
 */

/** The rule's name lock (the import's bulk save takes it too, so it queues behind form saves). */
export const productNameLockKey = (productName: string) => dupLockKey('exact', productName.trim().toLowerCase());

/** 409 for a name a live product already has (its number shown when products have a Document Series). */
export async function duplicateProductError(tx: TransactionClient, productName: string, existingCode: string): Promise<HttpError> {
    const number = (await shownNumberModules(tx)).has('product') ? ` (${existingCode})` : '';
    return HttpError.conflict(`A product named "${productName}" already exists${number}.`);
}

/**
 * Inserts a product inside the caller's transaction (used by `create`, import and the seed). A Manufacturer that
 * isn't in the Manufacturer dropdown yet is added to it: callers drop the form-config cache after the commit.
 */
export async function createProductRecord(tx: TransactionClient, input: ProductInput, actor: AuthUser): Promise<ProductDto> {
    // Code first: its counter row lock queues concurrent creates before they take any other lock.
    const productCode = await generateEntityCode(tx, 'PRD');
    const { acknowledged } = await enforceDuplicateRules(tx, { module: 'products', trigger: 'create', values: input }, actor);
    await ensureManufacturerOption(tx, input.manufacturer);
    const row = await tx.product.create({ data: { ...toProductData(input), ...productStatusData(input, null, actor), productCode, createdBy: actor.username } });
    const dto = toProductDto(row);
    await auditService.record(tx, { entityType: 'Product', entityId: row.id, action: 'CREATE', changedBy: actor.username, changes: { ...dto, ...ackChanges(acknowledged) } });
    return dto;
}

export const productService = {
    /**
     * List rows (the shape `list` returns) for the given ids, in no particular order and regardless of row-level
     * access: global search shows every matching record to every user.
     */
    async listByIds(ids: string[]): Promise<ProductDto[]> {
        if (ids.length === 0) return [];
        const rows = await prisma.product.findMany({ where: { id: { in: ids }, isDeleted: false } });
        return rows.map(toProductDto);
    },

    async list(query: unknown, user: AuthUser): Promise<PaginatedResult<ProductDto>> {
        const page = parsePagination(query, PRODUCT_SORT_FIELDS);
        const filters = productListQuerySchema.parse(query ?? {});

        const where: Prisma.ProductWhereInput = { isDeleted: false };
        if (filters.productCategory?.length) where.productCategory = { in: filters.productCategory };
        if (filters.type?.length) where.type = { in: filters.type };
        if (filters.status?.length) where.status = { in: filters.status };
        if (filters.createdWithinDays) where.createdAt = { gte: daysAgo(filters.createdWithinDays) };
        if (filters.usage === 'used') Object.assign(where, usedProductWhere(user));
        if (filters.usage === 'unused') where.NOT = usedProductWhere(user);
        if (page.search) {
            // SQL Server's default collation makes `contains` case-insensitive.
            const code = codeSearchPrefix(page.search, 'PRD');
            if (code) where.OR = [{ productCode: { startsWith: code } }];
            else where.OR = [
                { productName: { contains: page.search } },
                { productCode: { contains: page.search } },
                { productCategory: { contains: page.search } },
                { manufacturer: { contains: page.search } },
                { hsnCode: { contains: page.search } },
            ];
        }

        const [total, rows] = await Promise.all([
            prisma.product.count({ where }),
            prisma.product.findMany({ where, orderBy: [page.orderBy, { id: 'asc' }], skip: page.skip, take: page.take }),
        ]);
        const usage = await loadProductUsage(rows.map((row) => row.id), user);
        return { data: rows.map((row) => ({ ...toProductDto(row), usage: usageOf(usage, row.id) })), total, page: page.page, limit: page.limit };
    },

    /**
     * Manufacturers of live products (active or not) for the form's Manufacturer suggestions, A to Z. Names match
     * ignoring case (the column's collation), so "dell" and "Dell" come back once.
     */
    async manufacturers(query: unknown): Promise<ManufacturerSuggestionDto[]> {
        const { search, limit } = manufacturerQuerySchema.parse(query ?? {});
        const groups = await prisma.product.groupBy({
            by: ['manufacturer'],
            where: { isDeleted: false, manufacturer: search ? { contains: search } : { not: null } },
            _count: { _all: true },
            orderBy: { manufacturer: 'asc' },
            take: limit,
        });
        return groups
            .map((g) => ({ name: (g.manufacturer ?? '').trim(), products: g._count._all }))
            .filter((m) => m.name.length > 0);
    },

    async getById(id: string, user: AuthUser): Promise<ProductDto> {
        const row = await prisma.product.findFirst({ where: { id, isDeleted: false } });
        if (!row) throw notFound();
        const usage = await loadProductUsage([id], user);
        return { ...toProductDto(row), usage: usageOf(usage, id) };
    },

    async create(body: unknown, actor: AuthUser): Promise<ProductDto> {
        const input = productInputSchema.parse(body);
        input.customFields = await validateModulePayload('products', asPayload(body), input.customFields);

        const created = await runInTransaction((tx) => createProductRecord(tx, input, actor));
        await cacheService.invalidateEntityCaches('products');
        await afterManufacturersAdded(Boolean(created.manufacturer));
        return created;
    },

    /** Partial update: the patch is merged onto the stored product and the result validated as a whole. */
    async update(id: string, patch: Record<string, unknown>, actor: AuthUser): Promise<ProductDto> {
        const fieldConfig = await loadModuleFieldConfig('products');
        const updated = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'product', [id]);
            const existing = await tx.product.findFirst({ where: { id, isDeleted: false } });
            if (!existing) throw notFound();

            const before = toProductDto(existing);
            const merged: Record<string, unknown> = { ...before, ...patch };
            const input = productInputSchema.parse(merged);
            input.customFields = checkModulePayload(fieldConfig, merged, input.customFields, {
                submittedKeys: new Set(Object.keys(patch)),
                previousCustomFields: before.customFields,
            });
            // Renaming isn't checked against other products' names (Jira CRM-108); only a new product's name is: the
            // `products.name` rule's `onUpdate` is `never`, so this does nothing unless an admin rule asks for it.
            const { acknowledged } = await enforceDuplicateRules(tx, { module: 'products', trigger: 'update', recordId: id, values: input, previous: { ...before } }, actor);

            // A new manufacturer joins the Manufacturer dropdown.
            const addedManufacturer = input.manufacturer !== existing.manufacturer && (await ensureManufacturerOption(tx, input.manufacturer));

            const status = productStatusData(input, existing, actor);
            const row = await tx.product.update({ where: { id }, data: { ...toProductData(input), ...status, updatedBy: actor.username } });
            const after = toProductDto(row);
            const changes: Record<string, unknown> = { ...diffRecords(before, after), ...ackChanges(acknowledged) };
            if (Object.keys(changes).length > 0) {
                await auditService.record(tx, { entityType: 'Product', entityId: id, action: 'UPDATE', changedBy: actor.username, changes });
            }
            return { after, addedManufacturer };
        });

        await cacheService.invalidateEntityCaches('products');
        await afterManufacturersAdded(updated.addedManufacturer);
        return updated.after;
    },

    async remove(id: string, actor: AuthUser): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'product', [id]);
            const result = await tx.product.updateMany({ where: { id, isDeleted: false }, data: softDeleteData(actor) });
            if (result.count === 0) throw notFound();
            await auditService.record(tx, { entityType: 'Product', entityId: id, action: 'DELETE', changedBy: actor.username });
        });
        await cacheService.invalidateEntityCaches('products');
    },

    /**
     * Restore from Admin › Audit Log: brings back a deleted product, re-checked against every block and warn duplicate
     * rule (its name must still be free). Writes a RESTORE entry pointing at the DELETE it reverses (`revertsId`).
     */
    async restore(id: string, actor: AuthUser, revertsId?: string): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'product', [id]);
            assertDeletedRow(await tx.product.findUnique({ where: { id }, select: { isDeleted: true } }), 'Product');
            const { acknowledged } = await enforceDuplicateRules(tx, { module: 'products', trigger: 'restore', recordId: id }, actor);
            await tx.product.update({ where: { id }, data: restoreData(actor) });
            await auditService.record(tx, { entityType: 'Product', entityId: id, action: 'RESTORE', changedBy: actor.username, revertsId, changes: restoreAckChanges(acknowledged) });
        });
        await cacheService.invalidateEntityCaches('products');
    },

    async bulkRemove(ids: string[], actor: AuthUser): Promise<BulkDeleteResult> {
        const result = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'product', ids);
            const live = await tx.product.findMany({ where: { id: { in: ids }, isDeleted: false }, select: { id: true } });
            const liveIds = live.map((row) => row.id);
            if (liveIds.length > 0) {
                await tx.product.updateMany({ where: { id: { in: liveIds } }, data: softDeleteData(actor) });
                await auditService.recordMany(
                    tx,
                    liveIds.map((entityId) => ({ entityType: 'Product' as const, entityId, action: 'DELETE' as const, changedBy: actor.username })),
                );
            }
            return { deleted: liveIds.length, ids: liveIds, notFound: ids.filter((id) => !liveIds.includes(id)) };
        });

        if (result.deleted > 0) await cacheService.invalidateEntityCaches('products');
        return result;
    },
};

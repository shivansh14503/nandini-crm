import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { PaginatedResult } from '../../utils/apiResponse.js';
import { HttpError } from '../../utils/httpError.js';
import { daysAgo, nullable } from '../../utils/mappers.js';
import { parsePagination } from '../../utils/pagination.js';
import { normalizeEmails } from '../shared/entityEmails.js';
import { assertAssigneeValid } from '../shared/accessControl.js';
import type { PrefetchedLookups } from '../shared/prefetch.js';
import { asPayload, checkModulePayload, loadModuleFieldConfig, validateModulePayload } from '../form-configs/customFieldValidator.js';
import { acquireLocks, assertDeletedRow, lockRecords, restoreData, runInTransaction, softDeleteData, type BulkDeleteResult } from '../shared/transactions.js';
import { assertTaxIdsUnique } from '../shared/taxIdentifiers.js';
import { toPartnerCompanyData, toPartnerCompanyDto, type PartnerCompanyDto } from './partnerCompany.mapper.js';
import { resolveAddressPlaces } from '../cities/cityAddresses.js';
import {
    PARTNER_COMPANY_SORT_FIELDS,
    partnerCompanyInputSchema,
    partnerCompanyListQuerySchema,
    type PartnerCompanyRecordInput,
} from './partnerCompany.validator.js';

const notFound = () => HttpError.notFound('Partner company not found');

// ── Integrity rules (run inside the write transaction) ───────────────────────

/**
 * Partner names are unique, case-insensitively (SQL Server collation). The column carries a plain unique
 * constraint that also covers soft-deleted rows, so a deleted partner's name stays reserved; that case gets
 * its own message instead of a raw constraint error.
 */
async function assertUniqueName(tx: TransactionClient, partnerName: string, excludeId?: string): Promise<void> {
    const name = partnerName.trim();
    await acquireLocks(tx, [`partnerCompany:name:${name.toLowerCase()}`]);
    const duplicate = await tx.partnerCompany.findFirst({
        where: { partnerName: name, ...(excludeId ? { NOT: { id: excludeId } } : {}) },
        select: { isDeleted: true },
    });
    if (!duplicate) return;
    const message = duplicate.isDeleted
        ? `A deleted partner company is still named "${name}". Choose a different name.`
        : `A partner company named "${name}" already exists.`;
    throw HttpError.conflict(message, [{ message, path: ['partnerName'] }]);
}

/** Lookup lists (`/api/lookups/partner-companies`, and partner contacts, which carry the company name) and search. */
export async function invalidatePartnerCaches(): Promise<void> {
    await Promise.all([
        cacheService.invalidateEntityCaches('partner-companies'),
        cacheService.invalidatePattern(`${CACHE_KEYS.lookups('partner-contacts')}*`),
    ]);
}

/**
 * Inserts a partner company inside the caller's transaction (used by `create` and bulk import). The caller
 * invalidates the partner caches once its transaction has committed.
 */
export async function createPartnerCompanyRecord(
    tx: TransactionClient,
    input: PartnerCompanyRecordInput,
    user: AuthUser,
    lookups: PrefetchedLookups = {},
): Promise<PartnerCompanyDto> {
    await assertUniqueName(tx, input.partnerName);
    await assertTaxIdsUnique(tx, 'partnerCompany', input);
    // Assigned To (optional here) is an active user the assignment rules allow, as in every module.
    input.assignedTo =
        (await assertAssigneeValid(tx, input.assignedTo, { activeUsernames: lookups.activeUsernames, actor: user, assignScope: lookups.assignScope })) ?? undefined;
    const emails = normalizeEmails(input.emailAddress);
    const row = await tx.partnerCompany.create({
        data: {
            ...(await resolveAddressPlaces(tx, 'partnerCompany', toPartnerCompanyData(input, emails, nullable(input.assignedTo)))),
            createdBy: user.username,
        },
    });
    const dto = toPartnerCompanyDto(row);
    await auditService.record(tx, { entityType: 'PartnerCompany', entityId: row.id, action: 'CREATE', changedBy: user.username, changes: dto });
    return dto;
}

// ── Service ──────────────────────────────────────────────────────────────────

export const partnerCompanyService = {
    /**
     * List rows (the shape `list` returns) for the given ids, in no particular order and regardless of row-level
     * access: global search shows every matching record to every user.
     */
    async listByIds(ids: string[]): Promise<PartnerCompanyDto[]> {
        if (ids.length === 0) return [];
        const rows = await prisma.partnerCompany.findMany({ where: { id: { in: ids }, isDeleted: false } });
        return rows.map(toPartnerCompanyDto);
    },

    async list(query: unknown, user: AuthUser): Promise<PaginatedResult<PartnerCompanyDto>> {
        const page = parsePagination(query, PARTNER_COMPANY_SORT_FIELDS);
        const filters = partnerCompanyListQuerySchema.parse(query ?? {});

        const where: Prisma.PartnerCompanyWhereInput = { isDeleted: false };
        if (filters.natureOfPartner) where.natureOfPartner = filters.natureOfPartner;
        if (filters.assignedTo) where.assignedTo = filters.assignedTo;
        if (filters.mine) where.assignedTo = user.username;
        if (filters.createdWithinDays) where.createdAt = { gte: daysAgo(filters.createdWithinDays) };
        if (page.search) {
            where.OR = [
                { partnerName: { contains: page.search } },
                { natureOfPartner: { contains: page.search } },
                { officePhone: { contains: page.search } },
                { email: { contains: page.search } },
                { city: { contains: page.search } },
                { principalCompany: { contains: page.search } },
            ];
        }

        const [total, rows] = await Promise.all([
            prisma.partnerCompany.count({ where }),
            prisma.partnerCompany.findMany({ where, orderBy: [page.orderBy, { id: 'asc' }], skip: page.skip, take: page.take }),
        ]);
        return { data: rows.map(toPartnerCompanyDto), total, page: page.page, limit: page.limit };
    },

    async getById(id: string): Promise<PartnerCompanyDto> {
        const row = await prisma.partnerCompany.findFirst({ where: { id, isDeleted: false } });
        if (!row) throw notFound();
        return toPartnerCompanyDto(row);
    },

    async create(body: unknown, user: AuthUser): Promise<PartnerCompanyDto> {
        const input = partnerCompanyInputSchema.parse(body);
        input.customFields = await validateModulePayload('partner-companies', asPayload(body), input.customFields);

        const created = await runInTransaction((tx) => createPartnerCompanyRecord(tx, input, user));
        await invalidatePartnerCaches();
        return created;
    },

    async update(id: string, patch: Record<string, unknown>, user: AuthUser): Promise<PartnerCompanyDto> {
        const fieldConfig = await loadModuleFieldConfig('partner-companies');
        const updated = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'partnerCompany', [id]);
            const existing = await tx.partnerCompany.findFirst({ where: { id, isDeleted: false } });
            if (!existing) throw notFound();

            const before = toPartnerCompanyDto(existing);
            const merged: Record<string, unknown> = { ...before, ...patch };
            const input = partnerCompanyInputSchema.parse(merged);
            input.customFields = checkModulePayload(fieldConfig, merged, input.customFields, {
                submittedKeys: new Set(Object.keys(patch)),
                previousCustomFields: before.customFields,
            });

            // Strict comparison: a case-only rename is re-checked too (excluding this record).
            if (input.partnerName !== existing.partnerName) await assertUniqueName(tx, input.partnerName, id);
            input.assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { previous: existing.assignedTo, actor: user })) ?? undefined;
            await assertTaxIdsUnique(tx, 'partnerCompany', input, { excludeId: id, previous: existing });

            const row = await tx.partnerCompany.update({
                where: { id },
                data: {
                    ...(await resolveAddressPlaces(tx, 'partnerCompany', toPartnerCompanyData(input, normalizeEmails(input.emailAddress), nullable(input.assignedTo)))),
                    updatedBy: user.username,
                },
            });

            const after = toPartnerCompanyDto(row);
            const changes = diffRecords(before, after);
            if (Object.keys(changes).length > 0) {
                await auditService.record(tx, { entityType: 'PartnerCompany', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
            }
            return after;
        });

        await invalidatePartnerCaches();
        return updated;
    },

    async remove(id: string, user: AuthUser): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'partnerCompany', [id]);
            const result = await tx.partnerCompany.updateMany({ where: { id, isDeleted: false }, data: softDeleteData(user) });
            if (result.count === 0) throw notFound();
            await auditService.record(tx, { entityType: 'PartnerCompany', entityId: id, action: 'DELETE', changedBy: user.username });
        });
        await invalidatePartnerCaches();
    },

    /**
     * Restore from Admin › Audit Log: brings back a deleted partner company (its name, GSTIN and PAN must still be free).
     * Writes a RESTORE entry pointing at the DELETE it reverses (`revertsId`).
     */
    async restore(id: string, user: AuthUser, revertsId?: string): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'partnerCompany', [id]);
            const row = assertDeletedRow(await tx.partnerCompany.findUnique({ where: { id }, select: { isDeleted: true, partnerName: true, gstNumber: true, panNumber: true } }), 'Partner company');
            await assertUniqueName(tx, row.partnerName, id);
            await assertTaxIdsUnique(tx, 'partnerCompany', { gstNumber: row.gstNumber, panNumber: row.panNumber }, { excludeId: id });
            await tx.partnerCompany.update({ where: { id }, data: restoreData(user) });
            await auditService.record(tx, { entityType: 'PartnerCompany', entityId: id, action: 'RESTORE', changedBy: user.username, revertsId });
        });
        await invalidatePartnerCaches();
    },

    async bulkRemove(ids: string[], user: AuthUser): Promise<BulkDeleteResult> {
        const result = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'partnerCompany', ids);
            const live = await tx.partnerCompany.findMany({ where: { id: { in: ids }, isDeleted: false }, select: { id: true } });
            const liveIds = live.map((row) => row.id);
            if (liveIds.length > 0) {
                await tx.partnerCompany.updateMany({ where: { id: { in: liveIds } }, data: softDeleteData(user) });
                await auditService.recordMany(
                    tx,
                    liveIds.map((entityId) => ({ entityType: 'PartnerCompany' as const, entityId, action: 'DELETE' as const, changedBy: user.username })),
                );
            }
            return { deleted: liveIds.length, ids: liveIds, notFound: ids.filter((id) => !liveIds.includes(id)) };
        });

        if (result.deleted > 0) await invalidatePartnerCaches();
        return result;
    },
};

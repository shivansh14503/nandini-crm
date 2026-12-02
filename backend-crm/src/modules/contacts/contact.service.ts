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
import { assertAssigneeValid, assertRecordAccess, buildAccessScopeWhere } from '../shared/accessControl.js';
import { emailsInclude, normalizeEmails, replaceEmails } from '../shared/entityEmails.js';
import { assertEmailsDeliverable, queueEmailVerification } from '../email-verification/emailVerification.service.js';
import { invalidateSyncedCaches, propagateContactName, type NameSyncCounts } from '../shared/nameSync.js';
import { findOrganizationByName, type PrefetchedLookups } from '../shared/prefetch.js';
import { codeSearchPrefix, phoneSearch, phoneWhere } from '../shared/searchTerms.js';
import { acquireLocks, assertDeletedRow, lockRecords, restoreData, runInTransaction, softDeleteData, type BulkDeleteResult } from '../shared/transactions.js';
import { toContactData, toContactDto, type ContactDto } from './contact.mapper.js';
import { CONTACT_SORT_FIELDS, contactInputSchema, contactListQuerySchema, type ContactInput } from './contact.validator.js';

/** What every contact DTO loads (the list rows, the drawer and the server-side list's rows). */
export const contactInclude = { emailAddress: emailsInclude } as const;
const include = contactInclude;

const notFound = () => HttpError.notFound('Contact not found');
/** Columns `assertRecordAccess` reads. */
const OWNER_SELECT = { assignedTo: true, createdBy: true } as const;

// ── Integrity rules (run inside the write transaction) ───────────────────────

/** A mobile number identifies one live contact (lead conversion relies on this to find existing contacts). */
async function assertUniqueMobile(tx: TransactionClient, mobile: string, excludeId?: string): Promise<void> {
    await acquireLocks(tx, [contactMobileLockKey(mobile)]);
    const duplicate = await tx.contact.findFirst({
        where: { mobile, isDeleted: false, ...(excludeId ? { NOT: { id: excludeId } } : {}) },
        select: { contactCode: true, name: true },
    });
    if (duplicate) throw await duplicateMobileError(tx, mobile, duplicate);
}

export const contactMobileLockKey = (mobile: string) => `contact:mobile:${mobile}`;
export const contactPrimaryLockKey = (organizationId: string) => `contact:primary:${organizationId}`;

/** 409 for a mobile number a live contact already has (its number shown when contacts have a Document Series). */
export async function duplicateMobileError(tx: TransactionClient, mobile: string, holder: { contactCode: string; name: string }): Promise<HttpError> {
    const who = (await shownNumberModules(tx)).has('contact') ? `${holder.contactCode} · ${holder.name}` : holder.name;
    return HttpError.conflict(`A contact with mobile ${mobile} already exists (${who}).`);
}

/** The audit entry of a primary contact demoted because `newPrimaryId` became its organization's primary contact. */
export const demotedPrimaryEntry = (contactId: string, newPrimaryId: string, actor: AuthUser) => ({
    entityType: 'Contact' as const,
    entityId: contactId,
    action: 'UPDATE' as const,
    changedBy: actor.username,
    changes: { isPrimaryContact: { from: true, to: false }, reason: `Primary contact changed to ${newPrimaryId}` },
});

/**
 * An explicit `organizationId` must point at a live organization, whose name then wins. Otherwise the typed
 * organization name is linked to the live organization with that exact name, if there is one.
 */
async function resolveOrganization(tx: TransactionClient, input: ContactInput, lookups?: PrefetchedLookups): Promise<{ id: string | null; name: string }> {
    if (input.organizationId) {
        const org = await tx.organization.findFirst({
            where: { id: input.organizationId, isDeleted: false },
            select: { id: true, organizationName: true },
        });
        if (!org) {
            throw HttpError.badRequest('The selected organization no longer exists.', [
                { message: 'Select an existing organization.', path: ['organizationName'] },
            ]);
        }
        return { id: org.id, name: org.organizationName };
    }
    const byName = await findOrganizationByName(tx, input.organizationName, lookups);
    return byName ? { id: byName.id, name: byName.organizationName } : { id: null, name: input.organizationName };
}

/** Keeps one primary contact per organization: promoting this contact demotes the others (audited). */
async function demoteOtherPrimaries(tx: TransactionClient, contactId: string, organizationId: string | null, actor: AuthUser): Promise<void> {
    if (!organizationId) return;
    await acquireLocks(tx, [contactPrimaryLockKey(organizationId)]);
    const others = await tx.contact.findMany({
        where: { organizationId, isPrimaryContact: true, isDeleted: false, NOT: { id: contactId } },
        select: { id: true },
    });
    if (others.length === 0) return;

    await tx.contact.updateMany({
        where: { id: { in: others.map((row) => row.id) } },
        data: { isPrimaryContact: false, updatedBy: actor.username },
    });
    await auditService.recordMany(tx, others.map((row) => demotedPrimaryEntry(row.id, contactId, actor)));
}

/**
 * Inserts a contact (code, mobile uniqueness, organization link, emails, primary rule, audit) inside the
 * caller's transaction. Used by `create` and by lead conversion; cache invalidation is the caller's job.
 */
export async function createContactRecord(tx: TransactionClient, input: ContactInput, user: AuthUser, lookups: PrefetchedLookups = {}): Promise<ContactDto> {
    // Code first: its counter row lock queues concurrent creates before they take any other lock.
    const contactCode = await generateEntityCode(tx, 'CON');
    await assertUniqueMobile(tx, input.mobile);
    const assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { activeUsernames: lookups.activeUsernames, actor: user, assignScope: lookups.assignScope, inherited: lookups.inheritedAssignee })) ?? user.username;
    const organization = await resolveOrganization(tx, input, lookups);
    const data = { ...toContactData({ ...input, assignedTo }, organization), contactCode, createdBy: user.username };
    const emails = normalizeEmails(input.emailAddress);
    // Without emails the create's own read-back already is the saved record (CRM-170: one read less per row);
    // emails are written after the insert, so with them the record is read again once they are saved. Demoting
    // the other primaries never touches this row.
    let saved: Prisma.ContactGetPayload<{ include: typeof include }>;
    if (emails.length === 0) {
        saved = await tx.contact.create({ data, include });
    } else {
        const row = await tx.contact.create({ data });
        await replaceEmails(tx, { contactId: row.id }, emails, { isNew: true });
        saved = await tx.contact.findUniqueOrThrow({ where: { id: row.id }, include });
    }
    if (input.isPrimaryContact) await demoteOtherPrimaries(tx, saved.id, organization.id, user);

    const dto = toContactDto(saved);
    await auditService.record(tx, { entityType: 'Contact', entityId: saved.id, action: 'CREATE', changedBy: user.username, changes: dto });
    return dto;
}

/** Live contact by id, or else by mobile number, for "find or create" flows. */
export async function findLiveContact(tx: TransactionClient, mobile: string, id?: string) {
    if (id) {
        const byId = await tx.contact.findFirst({ where: { id, isDeleted: false }, include });
        if (byId) return byId;
    }
    return mobile ? tx.contact.findFirst({ where: { mobile, isDeleted: false }, include }) : null;
}

// ── Service ──────────────────────────────────────────────────────────────────

export const contactService = {
    /**
     * List rows (the shape `list` returns) for the given ids, in no particular order and regardless of row-level
     * access: global search shows every matching record to every user.
     */
    async listByIds(ids: string[]): Promise<ContactDto[]> {
        if (ids.length === 0) return [];
        const rows = await prisma.contact.findMany({ where: { id: { in: ids }, isDeleted: false }, include });
        return rows.map(toContactDto);
    },

    async list(query: unknown, user: AuthUser): Promise<PaginatedResult<ContactDto>> {
        const page = parsePagination(query, CONTACT_SORT_FIELDS);
        const filters = contactListQuerySchema.parse(query ?? {});

        const where: Prisma.ContactWhereInput = { isDeleted: false, AND: [buildAccessScopeWhere(user, 'assignedTo', 'contacts', 'view')] };
        if (filters.organizationId) where.organizationId = filters.organizationId;
        if (filters.assignedTo) where.assignedTo = filters.assignedTo;
        if (filters.mine) where.assignedTo = user.username;
        if (filters.isPrimaryContact !== undefined) where.isPrimaryContact = filters.isPrimaryContact;
        if (filters.createdWithinDays) where.createdAt = { gte: daysAgo(filters.createdWithinDays) };
        if (page.search) {
            const code = codeSearchPrefix(page.search, 'CON');
            const phone = code ? null : phoneSearch(page.search);
            if (code) where.OR = [{ contactCode: { startsWith: code } }];
            else if (phone) where.OR = phoneWhere(phone, ['mobile', 'officePhone'] as const);
            else where.OR = [
                { name: { contains: page.search } },
                { contactCode: { contains: page.search } },
                { organizationName: { contains: page.search } },
                { mobile: { contains: page.search } },
                { officePhone: { contains: page.search } },
                { designation: { contains: page.search } },
                { emailAddress: { some: { email: { contains: page.search } } } },
            ];
        }

        const [total, rows] = await Promise.all([
            prisma.contact.count({ where }),
            prisma.contact.findMany({ where, include, orderBy: [page.orderBy, { id: 'asc' }], skip: page.skip, take: page.take }),
        ]);
        return { data: rows.map(toContactDto), total, page: page.page, limit: page.limit };
    },

    async getById(id: string, user: AuthUser): Promise<ContactDto> {
        const row = await prisma.contact.findFirst({ where: { id, isDeleted: false }, include });
        if (!row) throw notFound();
        assertRecordAccess(user, row, 'contacts', 'view');
        return toContactDto(row);
    },

    async create(body: unknown, user: AuthUser): Promise<ContactDto> {
        const input = contactInputSchema.parse(body);
        input.customFields = await validateModulePayload('contacts', asPayload(body), input.customFields);
        await assertEmailsDeliverable(input.emailAddress, 'emailAddress');

        const created = await runInTransaction((tx) => createContactRecord(tx, input, user));
        await cacheService.invalidateEntityCaches('contacts');
        queueEmailVerification({ contactId: created.id });
        return created;
    },

    async update(id: string, patch: Record<string, unknown>, user: AuthUser): Promise<ContactDto> {
        const fieldConfig = await loadModuleFieldConfig('contacts');
        if ('emailAddress' in patch) await assertEmailsDeliverable(patch.emailAddress, 'emailAddress', { contactId: id });
        let synced: NameSyncCounts | undefined;
        const updated = await runInTransaction(async (tx) => {
            synced = undefined;
            await lockRecords(tx, 'contact', [id]);
            const existing = await tx.contact.findFirst({ where: { id, isDeleted: false }, include });
            if (!existing) throw notFound();
            assertRecordAccess(user, existing, 'contacts', 'edit');

            const before = toContactDto(existing);
            const merged: Record<string, unknown> = { ...before, ...patch };
            // Retyping the organization name without picking a record means "re-link by name", not "keep the old id".
            if ('organizationName' in patch && !('organizationId' in patch)) delete merged.organizationId;
            const input = contactInputSchema.parse(merged);
            input.customFields = checkModulePayload(fieldConfig, merged, input.customFields, {
                submittedKeys: new Set(Object.keys(patch)),
                previousCustomFields: before.customFields,
            });

            if (input.mobile !== existing.mobile) await assertUniqueMobile(tx, input.mobile, id);
            const organization = await resolveOrganization(tx, input);
            const assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { previous: existing.assignedTo, actor: user })) ?? existing.assignedTo;

            await tx.contact.update({ where: { id }, data: { ...toContactData({ ...input, assignedTo }, organization), updatedBy: user.username } });
            if ('emailAddress' in patch) {
                await replaceEmails(tx, { contactId: id }, normalizeEmails(input.emailAddress));
            }
            if (input.isPrimaryContact) await demoteOtherPrimaries(tx, id, organization.id, user);
            // Opportunities, quotations, tickets and contracts show the contact's name; keep them in step.
            if (input.name !== existing.name) synced = await propagateContactName(tx, id, input.name, user);

            const after = toContactDto(await tx.contact.findUniqueOrThrow({ where: { id }, include }));
            const changes: Record<string, unknown> = diffRecords(before, after);
            if (synced && Object.keys(synced).length > 0) changes.nameSyncedTo = synced;
            if (Object.keys(changes).length > 0) {
                await auditService.record(tx, { entityType: 'Contact', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
            }
            return after;
        });

        await Promise.all([cacheService.invalidateEntityCaches('contacts'), invalidateSyncedCaches(synced)]);
        if ('emailAddress' in patch) queueEmailVerification({ contactId: id });
        return updated;
    },

    async remove(id: string, user: AuthUser): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'contact', [id]);
            const existing = await tx.contact.findFirst({ where: { id, isDeleted: false }, select: OWNER_SELECT });
            if (!existing) throw notFound();
            assertRecordAccess(user, existing, 'contacts', 'delete');
            await tx.contact.update({ where: { id }, data: softDeleteData(user) });
            await auditService.record(tx, { entityType: 'Contact', entityId: id, action: 'DELETE', changedBy: user.username });
        });
        await cacheService.invalidateEntityCaches('contacts');
    },

    /**
     * Restore from Admin › Audit Log: brings back a deleted contact (its mobile must still be free).
     * Writes a RESTORE entry pointing at the DELETE it reverses (`revertsId`).
     */
    async restore(id: string, user: AuthUser, revertsId?: string): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'contact', [id]);
            const row = assertDeletedRow(await tx.contact.findUnique({ where: { id }, select: { isDeleted: true, mobile: true } }), 'Contact');
            if (row.mobile) await assertUniqueMobile(tx, row.mobile, id);
            await tx.contact.update({ where: { id }, data: restoreData(user) });
            await auditService.record(tx, { entityType: 'Contact', entityId: id, action: 'RESTORE', changedBy: user.username, revertsId });
        });
        await cacheService.invalidateEntityCaches('contacts');
    },

    async bulkRemove(ids: string[], user: AuthUser): Promise<BulkDeleteResult> {
        const result = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'contact', ids);
            const live = await tx.contact.findMany({ where: { id: { in: ids }, isDeleted: false }, select: { id: true, ...OWNER_SELECT } });
            for (const row of live) assertRecordAccess(user, row, 'contacts', 'delete');
            const liveIds = live.map((row) => row.id);
            if (liveIds.length > 0) {
                await tx.contact.updateMany({ where: { id: { in: liveIds } }, data: softDeleteData(user) });
                await auditService.recordMany(
                    tx,
                    liveIds.map((entityId) => ({ entityType: 'Contact' as const, entityId, action: 'DELETE' as const, changedBy: user.username })),
                );
            }
            return { deleted: liveIds.length, ids: liveIds, notFound: ids.filter((id) => !liveIds.includes(id)) };
        });

        if (result.deleted > 0) await cacheService.invalidateEntityCaches('contacts');
        return result;
    },
};

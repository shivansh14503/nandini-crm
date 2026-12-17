import { assertNotAwaitingApproval } from '../approvals/approval.lock.js';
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
import { assertAssigneeValid, assertRecordAccess, buildAccessScopeWhere, canAccessRecord } from '../shared/accessControl.js';
import type { DuplicateRule } from '../duplicates/core/rules.js';
import { enforceDuplicateRules } from '../duplicates/duplicate.engine.js';
import { ackChanges, restoreAckChanges } from '../shared/duplicateAudit.js';
import { emailsInclude, normalizeEmails, replaceEmails } from '../shared/entityEmails.js';
import { assertEmailsDeliverable, queueEmailVerification } from '../email-verification/emailVerification.service.js';
import { invalidateSyncedCaches, propagateContactName, type NameSyncCounts } from '../shared/nameSync.js';
import { findOrganizationByName, type PrefetchedLookups } from '../shared/prefetch.js';
import { codeSearchPrefix, phoneSearch, phoneWhere } from '../shared/searchTerms.js';
import { acquireLocks, lockRecords, restoreData, runInTransaction, softDeleteData, type BulkDeleteResult } from '../shared/transactions.js';
import { assertRestorableRow, RESTORE_SELECT } from '../shared/mergedRecords.js';
import { mergedOrNotFound, mergedRowReader } from '../shared/mergedRedirect.js';
import { toContactData, toContactDto, type ContactDto } from './contact.mapper.js';
import { CONTACT_SORT_FIELDS, contactInputSchema, contactListQuerySchema, type ContactInput } from './contact.validator.js';
import { recentViewsService } from '../../services/recentViews.service.js';

/** What every contact DTO loads (the list rows, the drawer and the server-side list's rows). */
export const contactInclude = { emailAddress: emailsInclude } as const;
const include = contactInclude;

const notFound = () => HttpError.notFound('Contact not found');
/** Columns `assertRecordAccess` reads. */
const OWNER_SELECT = { assignedTo: true, createdBy: true } as const;

// ── Integrity rules (run inside the write transaction) ───────────────────────

// Duplicate mobiles / emails are the duplicate rules' job (modules/duplicates, DAT-01: `contacts.mobile`, `contacts.email`),
// for forms and imports alike (the import's bulk save: `findDuplicatesBatch`).
export const contactPrimaryLockKey = (organizationId: string) => `contact:primary:${organizationId}`;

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
export async function resolveOrganization(tx: TransactionClient, input: ContactInput, lookups?: PrefetchedLookups): Promise<{ id: string | null; name: string }> {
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
 * Inserts a contact (code, duplicate rules, organization link, emails, primary rule, audit) inside the
 * caller's transaction. Used by `create` and by lead conversion; cache invalidation is the caller's job.
 */
export async function createContactRecord(tx: TransactionClient, input: ContactInput, user: AuthUser, lookups: PrefetchedLookups = {}): Promise<ContactDto> {
    // Code first: its counter row lock queues concurrent creates before they take any other lock.
    const contactCode = await generateEntityCode(tx, 'CON');
    const { acknowledged } = await enforceDuplicateRules(tx, { module: 'contacts', trigger: 'create', values: input }, user);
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
    await auditService.record(tx, { entityType: 'Contact', entityId: saved.id, action: 'CREATE', changedBy: user.username, changes: { ...dto, ...ackChanges(acknowledged) } });
    return dto;
}

/** The contact rules a conversion's mobile link reads. */
export type ConversionContactRule = Pick<DuplicateRule, 'enabled' | 'action' | 'field' | 'targets'>;

/**
 * Whether a contact's mobile is refused outright when another contact holds it: an enabled `block` rule on the mobile
 * whose targets include contacts' Mobile column (`contacts.mobile` raised to block, or an admin rule like it).
 */
export const contactMobileRuleBlocks = (rules: readonly ConversionContactRule[]) =>
    rules.some((rule) => rule.enabled && rule.action === 'block' && rule.field === 'mobile' && rule.targets.some((t) => t.module === 'contacts' && t.fields.includes('mobile')));

/**
 * Lead conversion (DAT-01 §7.1.3): the contact a conversion links to by its mobile, without the user picking one.
 *  - While a block rule refuses a second contact with this mobile (`contactMobileRuleBlocks`): the oldest live contact
 *    with this exact (E.164) mobile, whatever the count and even one the user can't view (`visible: false`), as
 *    organizations are linked by name (V8); creating one would only be refused.
 *  - Otherwise only when exactly one live contact has it and the user may view it; else none, and the conversion
 *    creates the contact, where the `contacts.mobile` warn rule lists the others and the user picks one or confirms.
 * `rules` are the compiled contact duplicate rules.
 */
export async function findLinkableContact(tx: TransactionClient, mobile: string, user: AuthUser, rules: readonly ConversionContactRule[] = []) {
    if (!mobile) return null;
    const rows = await tx.contact.findMany({ where: { mobile, isDeleted: false }, include, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 2 });
    if (rows.length === 0) return null;
    const visible = canAccessRecord(user, rows[0], 'contacts', 'view');
    if (contactMobileRuleBlocks(rules)) return { row: rows[0], visible };
    return rows.length === 1 && visible ? { row: rows[0], visible } : null;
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
            // An all-digit contact number (20261217-0001) reads like a phone number too.
            else if (phone) where.OR = [...phoneWhere(phone, ['mobile', 'officePhone'] as const), { contactCode: { contains: page.search } }];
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
        // A contact merged into another (DAT-02): 404 RECORD_MERGED pointing at the survivor when the user may view it.
        if (!row) throw await mergedOrNotFound(mergedRowReader(prisma, 'contact'), 'contact', id, user, notFound());
        assertRecordAccess(user, row, 'contacts', 'view');
        await recentViewsService.record(user.id, 'contacts', id);
        return toContactDto(row);
    },

    async create(body: unknown, user: AuthUser): Promise<ContactDto> {
        const input = contactInputSchema.parse(body);
        input.customFields = await validateModulePayload('contacts', asPayload(body), input.customFields, { clearInto: input });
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
            await assertNotAwaitingApproval(tx, 'contacts', [id]);

            const before = toContactDto(existing);
            const merged: Record<string, unknown> = { ...before, ...patch };
            // Retyping the organization name without picking a record means "re-link by name", not "keep the old id".
            if ('organizationName' in patch && !('organizationId' in patch)) delete merged.organizationId;
            const input = contactInputSchema.parse(merged);
            input.customFields = checkModulePayload(fieldConfig, merged, input.customFields, {
                submittedKeys: new Set(Object.keys(patch)),
                previousCustomFields: before.customFields,
                clearInto: input,
            });

            const { acknowledged } = await enforceDuplicateRules(tx, { module: 'contacts', trigger: 'update', recordId: id, values: input, previous: { ...before } }, user);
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
            Object.assign(changes, ackChanges(acknowledged));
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
            await assertNotAwaitingApproval(tx, 'contacts', [id]);
            await tx.contact.update({ where: { id }, data: softDeleteData(user) });
            await auditService.record(tx, { entityType: 'Contact', entityId: id, action: 'DELETE', changedBy: user.username });
        });
        await cacheService.invalidateEntityCaches('contacts');
    },

    /**
     * Restore from Admin › Audit Log: brings back a deleted contact, re-checked against every block and warn duplicate
     * rule (a warn passes once the user confirms it). Writes a RESTORE entry pointing at the DELETE it reverses (`revertsId`).
     */
    async restore(id: string, user: AuthUser, revertsId?: string): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'contact', [id]);
            await assertRestorableRow(tx, 'contact', await tx.contact.findUnique({ where: { id }, select: RESTORE_SELECT }), 'Contact');
            const { acknowledged } = await enforceDuplicateRules(tx, { module: 'contacts', trigger: 'restore', recordId: id }, user);
            await tx.contact.update({ where: { id }, data: restoreData(user) });
            await auditService.record(tx, { entityType: 'Contact', entityId: id, action: 'RESTORE', changedBy: user.username, revertsId, changes: restoreAckChanges(acknowledged) });
        });
        await cacheService.invalidateEntityCaches('contacts');
    },

    async bulkRemove(ids: string[], user: AuthUser): Promise<BulkDeleteResult> {
        const result = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'contact', ids);
            const live = await tx.contact.findMany({ where: { id: { in: ids }, isDeleted: false }, select: { id: true, ...OWNER_SELECT } });
            for (const row of live) assertRecordAccess(user, row, 'contacts', 'delete');
            await assertNotAwaitingApproval(tx, 'contacts', live.map((row) => row.id));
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

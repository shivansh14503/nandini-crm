import { assertNotAwaitingApproval } from '../approvals/approval.lock.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import { recentViewsService } from '../../services/recentViews.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { runAutoAssignment, writeAssignmentRun } from '../auto-assignment/autoAssign.engine.js';
import { AUTO_ASSIGN, withAutoAssignMarker } from '../auto-assignment/autoAssign.setting.js';
import type { PaginatedResult } from '../../utils/apiResponse.js';
import { generateEntityCode } from '../../utils/codeGenerator.js';
import { HttpError } from '../../utils/httpError.js';
import { daysAgo, fromDateOnly } from '../../utils/mappers.js';
import { parsePagination } from '../../utils/pagination.js';
import { asPayload, checkModulePayload, isFieldRequired, loadModuleFieldConfig, throwFieldIssues, validateModulePayload } from '../form-configs/customFieldValidator.js';
import { NOT_REQUIRED_ON_CREATE } from '../form-configs/formConfig.defaults.js';
import { assertAssigneeValid, assertRecordAccess, buildAccessScopeWhere } from '../shared/accessControl.js';
import { emailsInclude, normalizeEmails, replaceEmails } from '../shared/entityEmails.js';
import { assertEmailsDeliverable, queueEmailVerification } from '../email-verification/emailVerification.service.js';
import type { PrefetchedLookups } from '../shared/prefetch.js';
import { businessNow } from '../../validators/notInPast.js';
import { assertFutureSlot, isEmptySlot, loadRatingConfig, newLeadRatingColumns, planLeadEdit, type RatingColumns } from './lead.followUp.js';
import { codeSearchPrefix, phoneSearch, phoneWhere } from '../shared/searchTerms.js';
import { lockRecords, restoreData, runInTransaction, softDeleteData, type BulkDeleteResult } from '../shared/transactions.js';
import { assertRestorableRow, RESTORE_SELECT } from '../shared/mergedRecords.js';
import { mergedOrNotFound, mergedRowReader } from '../shared/mergedRedirect.js';
import { enforceDuplicateRules } from '../duplicates/duplicate.engine.js';
import { ackChanges, restoreAckChanges } from '../shared/duplicateAudit.js';
import { activityOnlyTypeIssues } from '../shared/followupTypes.js';
import { resolveReferredBy } from '../shared/referredBy.js';
import { toLeadData, toLeadDto, type LeadDto } from './lead.mapper.js';
import { resolveAddressPlaces } from '../cities/cityAddresses.js';
import { loadFollowUpContext } from '../activities/activity.system.js';
import { TARGET_MAPPERS } from '../activities/activity.links.js';
import type { ActivityCommitRow } from '../activities/activity.service.js';
import {
    afterFollowUpCommit,
    cancelRecordFollowUps,
    followUpSubject,
    LEAD_FOLLOW_UP_SELECT,
    leadFollowUpTarget,
    NO_OUTCOME,
    reconcileRecordFollowUp,
    retryOnceOnUniqueViolation,
    type FollowUpOutcome,
    type RecordFollowUpWrite,
} from '../activities/activity.followUp.js';
import {
    CONVERTED_STATUS,
    IN_PROCESS_STATUS,
    LEAD_SORT_FIELDS,
    leadInputSchema,
    leadListQuerySchema,
    NEW_STATUS,
    type LeadInput,
} from './lead.validator.js';

export const leadInclude = { emailAddress: emailsInclude } as const;

const omitKeys = (source: Record<string, unknown>, keys: string[]): Record<string, unknown> =>
    Object.fromEntries(Object.entries(source).filter(([key]) => !keys.includes(key)));

export const leadNotFound = () => HttpError.notFound('Lead not found');
/** Columns `assertRecordAccess` reads. */
const OWNER_SELECT = { assignedTo: true, createdBy: true } as const;

/**
 * A live lead / contact / organization that already has the mobile number or email, so the form can link to it: the
 * deprecated GET /api/leads/check-duplicates shape, answered by the duplicate rules (`legacyCheckDuplicates`, DAT-01).
 */
export interface ExistingRecordMatch {
    entityType: 'Lead' | 'Contact' | 'Organization';
    id: string;
    /** Lead / contact / account code. */
    code: string;
    name: string;
    organizationName?: string;
}

export interface LeadDuplicateCheck {
    /** In the rule's target order (leads before contacts for a lead), at most 5. */
    mobileMatches: ExistingRecordMatch[];
    /** Keyed by lowercased email. */
    emailMatches: Record<string, ExistingRecordMatch[]>;
}

/** `Converted` is only ever set by POST /api/leads/:id/convert, and a converted lead stays converted. */
export function assertStatusTransition(fromStatus: string | null, toStatus: string): void {
    if (fromStatus === CONVERTED_STATUS && toStatus !== CONVERTED_STATUS) {
        throw HttpError.badRequest('A converted lead cannot change status.', [
            { message: 'This lead has already been converted.', path: ['status'] },
        ]);
    }
    if (fromStatus !== CONVERTED_STATUS && toStatus === CONVERTED_STATUS) {
        throw HttpError.badRequest('Use the Convert action to convert a lead.', [
            { message: 'Leads are converted with the Convert action.', path: ['status'] },
        ]);
    }
}

/** Whether `value` is an active option of the lead Status dropdown (`lead_status`). */
async function isLeadStatusActive(tx: TransactionClient, value: string): Promise<boolean> {
    const option = await tx.dropdownOption.findFirst({
        where: { value, isActive: true, category: { key: 'lead_status', deletedAt: null } },
        select: { id: true },
    });
    return option !== null;
}

async function loadLead(tx: TransactionClient | typeof prisma, id: string) {
    const row = await tx.lead.findFirst({ where: { id, isDeleted: false }, include: leadInclude });
    if (!row) throw leadNotFound();
    return row;
}

/**
 * Inserts a lead inside the caller's transaction (used by `create`, import and the seed). `rating` is its first
 * Rating (`newLeadRatingColumns`); the Rating is never taken from the lead input. With `followUp` (create, import;
 * not the seed) the lead's follow-up activity is created too (Calendar Phase 2 P2-4, activity.followUp.ts), its
 * writes collected in `followUp.rows` for `afterFollowUpCommit`; `closingStatuses` comes from `loadRatingConfig`.
 */
export async function createLeadRecord(
    tx: TransactionClient,
    input: LeadInput,
    user: AuthUser,
    rating: RatingColumns,
    lookups: PrefetchedLookups = {},
    followUp?: RecordFollowUpWrite & { closingStatuses: ReadonlySet<string> },
): Promise<LeadDto> {
    // Code first: its counter row lock queues concurrent creates before they take the duplicate rules' locks (DAT-01:
    // mobile, email and GST Number, `leads.*`), the order every create keeps so two creates can't wait on each other.
    const leadCode = await generateEntityCode(tx, 'LD');
    const { acknowledged } = await enforceDuplicateRules(tx, { module: 'leads', trigger: 'create', values: input }, user);
    // Referred By must be an active referral (imports name one; the form picks one).
    Object.assign(input, await resolveReferredBy(tx, input));
    // Assigned To left blank with auto-assignment on (AUT-02): the rules pick the owner (system-picked, so the person's
    // own assignment rules, SEC-07, don't apply); the run is logged once the lead has its id.
    const autoAssigned =
        input.assignedTo === AUTO_ASSIGN ? await runAutoAssignment(tx, { module: 'leads', record: { ...input, assignedTo: null }, actor: user, creator: lookups.channelOwner }) : null;
    const assignedTo =
        autoAssigned?.username ??
        (await assertAssigneeValid(tx, input.assignedTo, { activeUsernames: lookups.activeUsernames, actor: user, assignScope: lookups.assignScope, inherited: lookups.inheritedAssignee })) ??
        user.username;
    const data = { ...(await resolveAddressPlaces(tx, 'lead', toLeadData({ ...input, assignedTo }))), ...rating, leadCode, createdBy: user.username };
    const emails = normalizeEmails(input.emailAddress);
    // Without emails the create's own read-back already is the saved (live) lead (CRM-170: one read less per row);
    // emails are written after the insert, so with them the lead is read again once they are saved.
    let saved: Prisma.LeadGetPayload<{ include: typeof leadInclude }>;
    if (emails.length === 0) {
        saved = await tx.lead.create({ data, include: leadInclude });
    } else {
        const row = await tx.lead.create({ data });
        await replaceEmails(tx, { leadId: row.id }, emails, { isNew: true });
        saved = await loadLead(tx, row.id);
    }

    const dto = toLeadDto(saved);
    await auditService.record(tx, { entityType: 'Lead', entityId: saved.id, action: 'CREATE', changedBy: user.username, changes: { ...dto, ...ackChanges(acknowledged) } });
    if (autoAssigned) await writeAssignmentRun(tx, 'leads', saved.id, autoAssigned, user);
    if (followUp) {
        // The follow-up activity links this lead: the row just written is what its link loader would read.
        const known = { related: TARGET_MAPPERS.leads(saved) };
        const { rows } = await reconcileRecordFollowUp(tx, leadFollowUpTarget(saved, followUp.closingStatuses), NO_OUTCOME, user.username, new Date(), followUp, {
            isNew: true,
            known,
        });
        followUp.rows.push(...rows);
    }
    return dto;
}

export const leadService = {
    /**
     * List rows (the shape `list` returns) for the given ids, in no particular order and regardless of row-level
     * access: global search shows every matching record to every user.
     */
    async listByIds(ids: string[]): Promise<LeadDto[]> {
        if (ids.length === 0) return [];
        const rows = await prisma.lead.findMany({ where: { id: { in: ids }, isDeleted: false }, include: leadInclude });
        return rows.map(toLeadDto);
    },

    async list(query: unknown, user: AuthUser): Promise<PaginatedResult<LeadDto>> {
        const page = parsePagination(query, LEAD_SORT_FIELDS);
        const filters = leadListQuerySchema.parse(query ?? {});

        const where: Prisma.LeadWhereInput = { isDeleted: false, AND: [buildAccessScopeWhere(user, 'assignedTo', 'leads', 'view')] };
        const statusFilter: Prisma.StringFilter = {};
        if (filters.status?.length) statusFilter.in = filters.status;
        if (filters.excludeStatus?.length) statusFilter.notIn = filters.excludeStatus;
        if (Object.keys(statusFilter).length > 0) where.status = statusFilter;
        if (filters.leadType?.length) where.leadType = { in: filters.leadType };
        if (filters.rating?.length) where.rating = { in: filters.rating };
        if (filters.leadSource?.length) where.leadSource = { in: filters.leadSource };
        if (filters.assignedTo) where.assignedTo = filters.assignedTo;
        if (filters.organizationName) where.organizationName = filters.organizationName;
        if (filters.mine) where.assignedTo = user.username;
        if (filters.nextFollowupDate) where.nextFollowupDate = fromDateOnly(filters.nextFollowupDate);
        if (filters.createdWithinDays) where.createdAt = { gte: daysAgo(filters.createdWithinDays) };
        if (page.search) {
            const code = codeSearchPrefix(page.search, 'LD');
            const phone = code ? null : phoneSearch(page.search);
            if (code) where.OR = [{ leadCode: { startsWith: code } }];
            // An all-digit lead number (20261217-0001) reads like a phone number too.
            else if (phone) where.OR = [...phoneWhere(phone, ['mobile', 'otherPhone'] as const), { leadCode: { contains: page.search } }];
            else where.OR = [
                { leadCode: { contains: page.search } },
                { name: { contains: page.search } },
                { mobile: { contains: page.search } },
                { otherPhone: { contains: page.search } },
                { organizationName: { contains: page.search } },
                { emailAddress: { some: { email: { contains: page.search } } } },
            ];
        }

        const [total, rows] = await Promise.all([
            prisma.lead.count({ where }),
            prisma.lead.findMany({ where, include: leadInclude, orderBy: [page.orderBy, { id: 'asc' }], skip: page.skip, take: page.take }),
        ]);
        return { data: rows.map(toLeadDto), total, page: page.page, limit: page.limit };
    },

    async getById(id: string, user: AuthUser): Promise<LeadDto> {
        const row = await prisma.lead.findFirst({ where: { id, isDeleted: false }, include: leadInclude });
        // A lead merged into another (DAT-02): 404 RECORD_MERGED pointing at the survivor when the user may view it.
        if (!row) throw await mergedOrNotFound(mergedRowReader(prisma, 'lead'), 'lead', id, user, leadNotFound());
        assertRecordAccess(user, row, 'leads', 'view');
        await recentViewsService.record(user.id, 'leads', id);
        return toLeadDto(row);
    },

    async create(rawBody: unknown, user: AuthUser): Promise<LeadDto> {
        // Assigned To left blank while auto-assignment is on: the rules pick the owner in createLeadRecord (AUT-02).
        const body = await withAutoAssignMarker('leads', rawBody);
        const input = leadInputSchema.parse(body);
        const fieldConfig = await loadModuleFieldConfig('leads');
        // A new lead has no follow-up to report on yet: Customer Response is never required here.
        input.customFields = await validateModulePayload('leads', asPayload(body), input.customFields, {
            config: fieldConfig,
            notRequired: NOT_REQUIRED_ON_CREATE.leads,
            clearInto: input,
        });
        // Task and Note are Followup Types of Activities only.
        throwFieldIssues(activityOnlyTypeIssues(input.followupType));
        assertStatusTransition(null, input.status);
        // A new lead needs its first follow-up, date and time, later than now (checked at save time), unless an admin
        // made Next Followup Date optional or hid it (CRM-604): then one is only checked when it is given.
        const now = businessNow();
        const firstFollowUp = { date: input.nextFollowupDate ?? '', time: input.nextFollowupTime ?? '' };
        if (isFieldRequired(fieldConfig, 'nextFollowupDate', asPayload(body), input.customFields) || !isEmptySlot(firstFollowUp)) {
            assertFutureSlot(firstFollowUp, now);
        }
        await assertEmailsDeliverable(input.emailAddress, 'emailAddress');
        // Loaded before the transaction (follow-up activity, activity.followUp.ts).
        const context = await loadFollowUpContext();

        const { created, rows } = await retryOnceOnUniqueViolation(() =>
            runInTransaction(async (tx) => {
                const ratingConfig = await loadRatingConfig(tx);
                const rating = newLeadRatingColumns(ratingConfig, now.slice(0, 10), input.nextFollowupDate);
                const rows: ActivityCommitRow[] = [];
                const created = await createLeadRecord(tx, input, user, rating, {}, { context, notify: true, rows, closingStatuses: ratingConfig.closingStatuses });
                return { created, rows };
            }),
        );
        await cacheService.invalidateEntityCaches('leads');
        await afterFollowUpCommit(rows, user);
        queueEmailVerification({ leadId: created.id });
        return created;
    },

    /**
     * A lead form edit records a follow-up (a Customer Response is required: the Rating is worked out again and a
     * FOLLOW_UP history row written), except on a closed lead that stays closed (CRM-540). Bulk updates and imports
     * send no response and change details only (the follow-up, Rating and unanswered calls stay as they are). See
     * `planLeadEdit` and docs/lead-rating-rules.md §3.
     */
    async update(id: string, body: Record<string, unknown>, user: AuthUser): Promise<LeadDto> {
        const fieldConfig = await loadModuleFieldConfig('leads');
        const context = await loadFollowUpContext();
        const { followUpDecision, ...rest } = body;
        const response = typeof rest.customerResponse === 'string' ? rest.customerResponse.trim() : '';
        // The lead form always sends the field; bulk updates and imports never do.
        const responseRequired = 'customerResponse' in rest;
        // Remarks are part of a recorded follow-up: typed without a Customer Response they would be dropped (CRM-540).
        if (!response && typeof rest.remarks === 'string' && rest.remarks.trim()) {
            throwFieldIssues([{ path: ['customerResponse'], message: 'Pick a Customer Response to record these remarks.' }]);
        }
        // Customer Response and Remarks belong to a recorded follow-up: a save without one keeps the stored ones.
        const patch: Record<string, unknown> = response ? rest : omitKeys(rest, ['customerResponse', 'remarks']);
        if ('emailAddress' in patch) await assertEmailsDeliverable(patch.emailAddress, 'emailAddress', { leadId: id });
        const { after: updated, rows } = await retryOnceOnUniqueViolation(() => runInTransaction(async (tx) => {
            await lockRecords(tx, 'lead', [id]);
            const existing = await loadLead(tx, id);
            assertRecordAccess(user, existing, 'leads', 'edit');
            await assertNotAwaitingApproval(tx, 'leads', [id]);
            const before = toLeadDto(existing);
            const merged: Record<string, unknown> = { ...before, ...patch };
            // Retyping Referred By without picking a referral means "find it by name", not "keep the old link".
            if ('referredBy' in patch && !('referredById' in patch)) delete merged.referredById;
            // A lead still in New moves to In Process once it is edited, unless the edit picks a status itself
            // (the lead form preselects In Process, so its user can still keep New).
            if (!('status' in patch) && (existing.status ?? '').trim() === NEW_STATUS && (await isLeadStatusActive(tx, IN_PROCESS_STATUS))) {
                merged.status = IN_PROCESS_STATUS;
            }
            const input = leadInputSchema.parse(merged);
            // The follow-up's date and time are checked by `planLeadEdit` (required only when one is scheduled).
            input.customFields = checkModulePayload(fieldConfig, merged, input.customFields, {
                submittedKeys: new Set(Object.keys(patch).filter((key) => key !== 'nextFollowupDate' && key !== 'nextFollowupTime')),
                previousCustomFields: before.customFields,
                clearInto: input,
            });
            assertStatusTransition(existing.status, input.status);
            // Task / Note are Activities-only: refused when the value changes to one (a stored one stays editable).
            throwFieldIssues(activityOnlyTypeIssues(input.followupType, before.followupType));
            const ratingConfig = await loadRatingConfig(tx);
            const plan = planLeadEdit({
                state: existing,
                response,
                responseRequired,
                remarks: input.remarks ?? '',
                decision: followUpDecision,
                nextStatus: input.status,
                next: { date: input.nextFollowupDate ?? '', time: input.nextFollowupTime ?? '' },
                config: ratingConfig,
                now: businessNow(),
                followUpRequired: isFieldRequired(fieldConfig, 'nextFollowupDate', merged, input.customFields),
            });
            // Only the values this edit changes are checked (`whenChanged`), so legacy twins stay editable.
            const { acknowledged } = await enforceDuplicateRules(tx, { module: 'leads', trigger: 'update', recordId: id, values: input, previous: { ...before } }, user);
            // A Referred By the lead already has (a legacy typed name, or a referral since made Inactive) stays.
            Object.assign(input, await resolveReferredBy(tx, input, existing));
            const assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { previous: existing.assignedTo, actor: user })) ?? existing.assignedTo;

            await tx.lead.update({
                where: { id },
                data: { ...(await resolveAddressPlaces(tx, 'lead', toLeadData({ ...input, assignedTo }))), ...plan.data, updatedBy: user.username },
            });
            if ('emailAddress' in patch) {
                await replaceEmails(tx, { leadId: id }, normalizeEmails(input.emailAddress));
            }

            const saved = await loadLead(tx, id);
            const after = toLeadDto(saved);
            const changes: Record<string, unknown> = { ...diffRecords(before, after), ...ackChanges(acknowledged) };
            if (plan.followUp) {
                // Written even when nothing else changed: every recorded follow-up is part of the history.
                await auditService.record(tx, { entityType: 'Lead', entityId: id, action: 'FOLLOW_UP', changedBy: user.username, changes: { ...changes, followUp: plan.followUp } });
            } else if (Object.keys(changes).length > 0) {
                await auditService.record(tx, { entityType: 'Lead', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
            }

            // The follow-up activity follows the save (activity.followUp.ts): a recorded response completes it (or is
            // logged when the slot is kept), a new slot moves or re-creates it, closing the lead cancels it; owner, type
            // and name changes reconcile too.
            const outcome: FollowUpOutcome = plan.followUp
                ? { kind: 'recorded', response: plan.followUp.response, remarks: plan.followUp.remarks, decision: plan.followUp.decision }
                : NO_OUTCOME;
            const target = {
                ...leadFollowUpTarget(saved, ratingConfig.closingStatuses),
                derivedSubjectBefore: followUpSubject(leadFollowUpTarget(existing, ratingConfig.closingStatuses)),
            };
            const { rows } = await reconcileRecordFollowUp(tx, target, outcome, user.username, new Date(), { context, notify: true });
            return { after, plan, rows };
        }));

        await cacheService.invalidateEntityCaches('leads');
        await afterFollowUpCommit(rows, user);
        if ('emailAddress' in patch) queueEmailVerification({ leadId: id });
        return updated;
    },

    async remove(id: string, user: AuthUser): Promise<void> {
        const context = await loadFollowUpContext();
        const { rows } = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'lead', [id]);
            const existing = await tx.lead.findFirst({ where: { id, isDeleted: false }, select: OWNER_SELECT });
            if (!existing) throw leadNotFound();
            assertRecordAccess(user, existing, 'leads', 'delete');
            await assertNotAwaitingApproval(tx, 'leads', [id]);
            await tx.lead.update({ where: { id }, data: softDeleteData(user) });
            await auditService.record(tx, { entityType: 'Lead', entityId: id, action: 'DELETE', changedBy: user.username });
            // A deleted lead's open follow-up activity is cancelled (a restore re-creates one).
            return cancelRecordFollowUps(tx, 'leads', [id], user.username, new Date(), { context, notify: true });
        });
        await cacheService.invalidateEntityCaches('leads');
        await afterFollowUpCommit(rows, user);
    },

    /**
     * Restore from Admin › Audit Log: brings back a deleted lead, re-checked against every block and warn duplicate rule
     * (a warn passes once the user confirms it). Writes a RESTORE entry pointing at the DELETE it reverses (`revertsId`).
     */
    async restore(id: string, user: AuthUser, revertsId?: string): Promise<void> {
        const context = await loadFollowUpContext();
        const { rows } = await retryOnceOnUniqueViolation(() =>
            runInTransaction(async (tx) => {
                await lockRecords(tx, 'lead', [id]);
                await assertRestorableRow(tx, 'lead', await tx.lead.findUnique({ where: { id }, select: RESTORE_SELECT }), 'Lead');
                const { acknowledged } = await enforceDuplicateRules(tx, { module: 'leads', trigger: 'restore', recordId: id }, user);
                const restored = await tx.lead.update({ where: { id }, data: restoreData(user), select: LEAD_FOLLOW_UP_SELECT });
                await auditService.record(tx, { entityType: 'Lead', entityId: id, action: 'RESTORE', changedBy: user.username, revertsId, changes: restoreAckChanges(acknowledged) });
                // Re-creates the follow-up activity when the lead is open with a slot (the cancelled one stays as history).
                const { closingStatuses } = await loadRatingConfig(tx);
                return reconcileRecordFollowUp(tx, leadFollowUpTarget(restored, closingStatuses), NO_OUTCOME, user.username, new Date(), { context, notify: true });
            }),
        );
        await cacheService.invalidateEntityCaches('leads');
        await afterFollowUpCommit(rows, user);
    },

    async bulkRemove(ids: string[], user: AuthUser): Promise<BulkDeleteResult> {
        const context = await loadFollowUpContext();
        const { result, rows } = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'lead', ids);
            const live = await tx.lead.findMany({ where: { id: { in: ids }, isDeleted: false }, select: { id: true, ...OWNER_SELECT } });
            for (const row of live) assertRecordAccess(user, row, 'leads', 'delete');
            await assertNotAwaitingApproval(tx, 'leads', live.map((row) => row.id));
            const liveIds = live.map((row) => row.id);
            if (liveIds.length > 0) {
                await tx.lead.updateMany({ where: { id: { in: liveIds } }, data: softDeleteData(user) });
                await auditService.recordMany(
                    tx,
                    liveIds.map((entityId) => ({ entityType: 'Lead' as const, entityId, action: 'DELETE' as const, changedBy: user.username })),
                );
            }
            const { rows } = await cancelRecordFollowUps(tx, 'leads', liveIds, user.username, new Date(), { context, notify: true });
            return { result: { deleted: liveIds.length, ids: liveIds, notFound: ids.filter((id) => !liveIds.includes(id)) }, rows };
        });

        if (result.deleted > 0) await cacheService.invalidateEntityCaches('leads');
        await afterFollowUpCommit(rows, user);
        return result;
    },
};

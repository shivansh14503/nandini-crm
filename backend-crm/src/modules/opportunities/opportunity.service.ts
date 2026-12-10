import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { PaginatedResult } from '../../utils/apiResponse.js';
import { generateEntityCode } from '../../utils/codeGenerator.js';
import { HttpError } from '../../utils/httpError.js';
import { daysAgo, fromDateOnly } from '../../utils/mappers.js';
import { parsePagination } from '../../utils/pagination.js';
import { assertHasLineItems, assertLineItemsInCategories, followsProductCategory, assertLumpSumWithinTotal, calculateLineItems, lineItemProductsInclude, lineItemsInclude, linkedProductIds, prepareLineItems, toLineItemData, unusedProductCategories, type PreparedLineItems } from '../shared/lineItems.js';
import { opportunityGstType } from '../shared/lineItemGst.js';
import { lineItemTotals } from '../shared/lineItemMath.js';
import { asPayload, checkModulePayload, loadModuleFieldConfig, throwFieldIssues, validateModulePayload } from '../form-configs/customFieldValidator.js';
import { NOT_REQUIRED_ON_CREATE } from '../form-configs/formConfig.defaults.js';
import { assertAssigneeValid, assertRecordAccess, buildAccessScopeWhere } from '../shared/accessControl.js';
import { findOrganizationByName, type PrefetchedLookups } from '../shared/prefetch.js';
import { assertReference } from '../shared/references.js';
import { assertNotInPast, businessNow, nextFollowupCheck, type PastCheck } from '../../validators/notInPast.js';
import { CLOSED_STAGES, loadResponseRules, planOpportunityFollowUp, type FollowUpPlan } from './opportunity.followUp.js';
import { assertLineSerials, syncOpportunityTallySerials } from './opportunity.tallySerials.js';
import { codeSearchPrefix, phoneSearch, phoneWhere } from '../shared/searchTerms.js';
import { assertDeletedRow, lockRecords, restoreData, runInTransaction, softDeleteData, type BulkDeleteResult } from '../shared/transactions.js';
import { assertLeadSourceDetails, LEAD_SOURCE_DETAIL_KEYS } from '../shared/leadSource.js';
import { activityOnlyTypeIssues } from '../shared/followupTypes.js';
import { resolveReferredBy, type ReferredByValue } from '../shared/referredBy.js';
import { toOpportunityData, toOpportunityDto, toOpportunityListDto, type OpportunityDto, type OpportunityListDto } from './opportunity.mapper.js';
import { assertRecordFile } from '../files/recordFile.service.js';
import { OPPORTUNITY_DOCUMENT_INCLUDE, syncOpportunityDocument } from '../documents/document.sync.js';
import { loadFollowUpContext } from '../activities/activity.system.js';
import { TARGET_MAPPERS } from '../activities/activity.links.js';
import type { ActivityCommitRow } from '../activities/activity.service.js';
import {
    afterFollowUpCommit,
    cancelRecordFollowUps,
    followUpSubject,
    NO_OUTCOME,
    OPPORTUNITY_FOLLOW_UP_SELECT,
    opportunityFollowUpTarget,
    reconcileRecordFollowUp,
    relinkFollowUpActivity,
    retryOnceOnUniqueViolation,
    type FollowUpOutcome,
    type RecordFollowUpWrite,
} from '../activities/activity.followUp.js';
import { syncQuotationsToSalesStage } from '../quotations/quotation.stageRules.js';
import { moveQuotationsWithOpportunityOwner } from '../quotations/quotation.ownerFollow.js';
import {
    documentationIssues,
    opportunityNotApplicableKeys,
    payeeBankIssues,
    PAYEE_BANK_FIELDS,
    OPPORTUNITY_SORT_FIELDS,
    opportunityInputSchema,
    opportunityListQuerySchema,
    type OpportunityInput,
} from './opportunity.validator.js';

/** What a full opportunity row loads (line items, the Documentation document): the record, search hits and the CSV export. */
export const opportunityInclude = { lineItems: lineItemsInclude, document: OPPORTUNITY_DOCUMENT_INCLUDE } as const;
const include = opportunityInclude;
/** Lean list rows (CRM-159): each line's product only, not the full line items. */
export const opportunityListInclude = { lineItems: lineItemProductsInclude, document: OPPORTUNITY_DOCUMENT_INCLUDE } as const;

/** Columns `assertRecordAccess` reads. */
const OWNER_SELECT = { assignedTo: true, createdBy: true } as const;

const notFound = () => HttpError.notFound('Opportunity not found');

/** Keys a save leaves empty on purpose (closed stage / "no follow-up" response), so they aren't required. */
const FOLLOW_UP_KEYS = ['nextFollowupDate', 'nextFollowupTime'] as const;
export const clearedKeys = (plan: FollowUpPlan, salesStage: string): Set<string> =>
    new Set(plan.followUpCleared ? [...FOLLOW_UP_KEYS, ...(CLOSED_STAGES.has(salesStage.trim()) ? ['customerResponse'] : [])] : []);

/** `clearedKeys` of a new opportunity, which also never needs a Customer Response (no follow-up to report on yet). */
export const createNotRequiredKeys = (plan: FollowUpPlan, salesStage: string): Set<string> =>
    new Set([...clearedKeys(plan, salesStage), ...(NOT_REQUIRED_ON_CREATE.opportunities ?? [])]);

/** Puts the planned response and follow-up on the parsed input. */
export function applyFollowUpPlan(input: OpportunityInput, plan: FollowUpPlan): void {
    input.customerResponse = plan.customerResponse;
    input.nextFollowupDate = plan.nextFollowupDate ?? undefined;
    input.nextFollowupTime = plan.nextFollowupTime;
}

interface Link {
    id: string | null;
    name: string;
}

/**
 * Resolves the organization and contact links. An explicit id must reference an existing record (whose name
 * then wins); otherwise the typed organization name links to the live organization with that name, and the
 * contact name links to a live contact of that organization.
 */
async function resolveLinks(
    tx: TransactionClient,
    input: OpportunityInput,
    previous?: { organizationId: string | null; contactId: string | null },
    lookups?: PrefetchedLookups,
): Promise<{ organization: Link; contact: Link }> {
    const orgSelect = { id: true, organizationName: true, isDeleted: true } as const;
    let organization: Link;
    if (input.organizationId) {
        const org = await tx.organization.findUnique({ where: { id: input.organizationId }, select: orgSelect });
        assertReference(org, input.organizationId, previous?.organizationId, 'organization', 'organizationName');
        organization = { id: org.id, name: org.organizationName };
    } else {
        const org = await findOrganizationByName(tx, input.organizationName, lookups);
        organization = org ? { id: org.id, name: org.organizationName } : { id: null, name: input.organizationName };
    }

    const contactSelect = { id: true, name: true, isDeleted: true } as const;
    let contact: Link;
    if (input.contactId) {
        const found = await tx.contact.findUnique({ where: { id: input.contactId }, select: contactSelect });
        assertReference(found, input.contactId, previous?.contactId, 'contact', 'contact');
        contact = { id: found.id, name: found.name };
    } else if (organization.id) {
        const found = await tx.contact.findFirst({
            where: { name: input.contact, organizationId: organization.id, isDeleted: false },
            select: contactSelect,
        });
        contact = found ? { id: found.id, name: found.name } : { id: null, name: input.contact };
    } else {
        // Without an organization a contact name is too ambiguous to link.
        contact = { id: null, name: input.contact };
    }

    return { organization, contact };
}

/** Product ids on the opportunity's saved lines (none for a new one). */
async function savedLineProductIds(tx: TransactionClient, opportunityId: string | null): Promise<Set<string>> {
    const saved = opportunityId ? await tx.opportunityLineItem.findMany({ where: { opportunityId }, select: { productId: true } }) : [];
    return linkedProductIds(saved);
}

/** The lines follow the Product Category while it is on the form (shared with quotations, shared/lineItems.ts). */
export { followsProductCategory };

/**
 * The opportunity's lines checked against the Product Catalog (Inactive products, catalog Rate / GST for newly added
 * products, and the Product Category rule of CRM-173 when `before` is given: the saved Product Category of an edited
 * opportunity, `[]` for a new one; `null` skips the rule). Lines already saved on the opportunity keep the values
 * they were saved with.
 */
async function prepareOpportunityLines(tx: TransactionClient, opportunityId: string | null, input: OpportunityInput, before: readonly string[] | null): Promise<PreparedLineItems> {
    const linked = await savedLineProductIds(tx, opportunityId);
    if (before) await assertLineItemsInCategories(tx, input.lineItems, { selected: input.productCategory, before }, linked);
    return prepareLineItems(tx, input.lineItems, linked);
}

/**
 * Drops the selected Product Categories no line item holds (CRM-191) from `input` and returns them. Only while the
 * lines follow the Product Category (`follow`) and the save sends lines.
 */
async function dropUnusedProductCategories(tx: TransactionClient, input: OpportunityInput, follow: boolean): Promise<string[]> {
    if (!follow) return [];
    const removed = await unusedProductCategories(tx, input.productCategory, input.lineItems);
    if (removed.length > 0) input.productCategory = input.productCategory.filter((category) => !removed.includes(category));
    return removed;
}

async function replaceLineItems(
    tx: TransactionClient,
    opportunityId: string,
    computed: ReturnType<typeof calculateLineItems>,
    knownProducts: Set<string>,
    { isNew = false } = {},
): Promise<void> {
    // An opportunity created in this transaction has no lines to delete yet.
    if (!isNew) await tx.opportunityLineItem.deleteMany({ where: { opportunityId } });
    if (computed.items.length === 0) return;
    await tx.opportunityLineItem.createMany({
        data: computed.items.map((item, index) => ({ ...toLineItemData(item, index, knownProducts), tallySerialNo: item.tallySerialNo ?? null, opportunityId })),
    });
}

/**
 * Inserts an opportunity with its line items (totals computed server-side) inside the caller's
 * transaction. Used by `create` and by lead conversion; cache invalidation is the caller's job.
 */
/** Dates users set on an opportunity can't be in the past (unchanged stored values pass). */
const opportunityPastChecks = (input: OpportunityInput, before?: OpportunityDto): PastCheck[] => [
    nextFollowupCheck(input, before),
    { kind: 'date', path: 'invoiceDate', label: 'Invoice Date', value: input.invoiceDate, previous: before?.invoiceDate },
];

/** Add Document Yes at Sales Stage PO, and a file whenever it is Yes (documentationIssues). */
export function assertDocumentation(input: OpportunityInput): void {
    const issues = documentationIssues(input);
    if (issues.length) throw HttpError.badRequest(issues[0].message, issues);
}

/** Commission above 1,000 (Type Other): every payee bank detail is required (payeeBankIssues). */
export function assertPayeeBank(input: OpportunityInput): void {
    const issues = payeeBankIssues(input);
    if (issues.length) throw HttpError.badRequest(issues[0].message, issues);
}
/**
 * Values the field rules read that the server works out rather than takes from the request: Actual (Before Tax) from
 * the lines being saved, so a rule such as "Advance Amount at most Actual (Before Tax)" (CRM-388) checks the new total.
 */
function ruleDerivedValues(input: Pick<OpportunityInput, 'lineItems' | 'lumpSumDiscount'>): { actualBeforeTax: number } {
    return { actualBeforeTax: lineItemTotals(input.lineItems ?? [], { lumpSumDiscount: input.lumpSumDiscount }).actualBeforeTax };
}

const PAYEE_BANK_TRIGGER_KEYS = ['commission', 'commissionAmount', 'commissionType', ...PAYEE_BANK_FIELDS.map((f) => f.key)];

/**
 * The follow-up activity of a newly created opportunity (Calendar Phase 2 P2-4): with `followUp` (create, import,
 * Convert Lead) it is created, or with `relinkFrom` (Convert Lead) the lead's open one is moved over first and then
 * aligned with the opportunity, so the calendar event carries on instead of being cancelled and re-created.
 */
export type OpportunityFollowUpWrite = RecordFollowUpWrite & { relinkFrom?: { module: 'leads'; id: string } };

export async function createOpportunityRecord(
    tx: TransactionClient,
    input: OpportunityInput,
    user: AuthUser,
    /** `followProductCategory: false`: the Product Category field is hidden, so the lines don't follow it (CRM-173). */
    lookups: PrefetchedLookups & { followProductCategory?: boolean } = {},
    /** Convert Lead: the lead's own Referred By, which carries over even when it is a legacy typed name. */
    referredByFrom?: ReferredByValue,
    followUp?: OpportunityFollowUpWrite,
): Promise<OpportunityDto> {
    // Code first: its counter row lock queues concurrent creates before they take any other lock.
    const opportunityCode = await generateEntityCode(tx, 'OPP');
    const assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { activeUsernames: lookups.activeUsernames, actor: user, assignScope: lookups.assignScope, inherited: lookups.inheritedAssignee })) ?? user.username;
    const links = await resolveLinks(tx, input, undefined, lookups);
    // Referred By must be an active referral (imports and Convert Lead name one; the form picks one).
    Object.assign(input, await resolveReferredBy(tx, input, referredByFrom));
    await assertRecordFile(tx, 'opportunities', input.documentFile, 'documentFile');
    // A selected Product Category without a line goes (CRM-191); the response names it.
    const removedProductCategories = await dropUnusedProductCategories(tx, input, lookups.followProductCategory !== false);
    const lines = await prepareOpportunityLines(tx, null, input, lookups.followProductCategory === false ? null : []);
    input.lineItems = lines.items;
    assertLumpSumWithinTotal(input.lineItems, input.lumpSumDiscount);
    await assertLineSerials(tx, { opportunityId: null, organizationId: links.organization.id }, input.lineItems, input.salesStage);
    // GST: IGST or CGST + SGST by the organization's state and the company's (Summary Breakdown, CRM-111).
    const gstType = await opportunityGstType(tx, links.organization.id);
    const computed = calculateLineItems(input.lineItems, { lumpSumDiscount: input.lumpSumDiscount, roundOff: input.roundOff, gstType });

    const row = await tx.opportunity.create({
        data: { ...toOpportunityData({ ...input, assignedTo }, links, computed.totals, gstType), opportunityCode, createdBy: user.username },
    });
    await replaceLineItems(tx, row.id, computed, lines.knownProductIds, { isNew: true });
    await syncOpportunityDocument(tx, row.id, input, user, { isNew: true });
    // Closed Won: the line serials go on the organization (CRM-392).
    await syncOpportunityTallySerials(tx, [row.id], user.username);

    const dto = toOpportunityDto(await tx.opportunity.findUniqueOrThrow({ where: { id: row.id }, include }));
    await auditService.record(tx, { entityType: 'Opportunity', entityId: row.id, action: 'CREATE', changedBy: user.username, changes: dto });
    if (followUp) {
        const now = new Date();
        const target = opportunityFollowUpTarget(row);
        if (followUp.relinkFrom) followUp.rows.push(...(await relinkFollowUpActivity(tx, followUp.relinkFrom, target, user.username, now, followUp)).rows);
        // A new follow-up activity links this opportunity and its organization / contact, all read or written above.
        const known = {
            related: TARGET_MAPPERS.opportunities(row),
            organization: links.organization.id ? { id: links.organization.id, name: links.organization.name } : undefined,
            contact: links.contact.id ? { id: links.contact.id, name: links.contact.name } : undefined,
        };
        followUp.rows.push(...(await reconcileRecordFollowUp(tx, target, NO_OUTCOME, user.username, now, followUp, { isNew: !followUp.relinkFrom, known })).rows);
    }
    return removedProductCategories.length > 0 ? { ...dto, removedProductCategories } : dto;
}

/**
 * What an opportunity save recorded, for its follow-up activity (spec §11.2): a response with a new slot → `new`;
 * a response that clears the follow-up (Do Not Contact) → `closed` (the activity is completed with it); a response
 * keeping the slot → `keep`; a closed stage (planOpportunityFollowUp stores no response there) or no response → none
 * (a closed stage then cancels the open activity, as the opportunity is no longer open).
 */
export function opportunityFollowUpOutcome(
    responseRecorded: boolean,
    plan: FollowUpPlan,
    salesStage: string,
    before: { nextFollowupDate: string | null; nextFollowupTime: string },
    remarks: string,
): FollowUpOutcome {
    if (!responseRecorded || !plan.customerResponse || CLOSED_STAGES.has(salesStage.trim())) return NO_OUTCOME;
    const sameSlot = (plan.nextFollowupDate ?? '') === (before.nextFollowupDate ?? '') && plan.nextFollowupTime.trim() === before.nextFollowupTime.trim();
    const decision = plan.followUpCleared ? 'closed' : sameSlot ? 'keep' : 'new';
    return { kind: 'recorded', response: plan.customerResponse, remarks, decision };
}

export const opportunityService = {
    /**
     * List rows (the shape `list` returns) for the given ids, in no particular order and regardless of row-level
     * access: global search shows every matching record to every user.
     */
    async listByIds(ids: string[]): Promise<OpportunityDto[]> {
        if (ids.length === 0) return [];
        const rows = await prisma.opportunity.findMany({ where: { id: { in: ids }, isDeleted: false }, include });
        return rows.map(toOpportunityDto);
    },

    /** Lean rows (`OpportunityListDto`, no line items) unless `withLineItems=true` asks for full ones. */
    async list(query: unknown, user: AuthUser): Promise<PaginatedResult<OpportunityDto | OpportunityListDto>> {
        const page = parsePagination(query, OPPORTUNITY_SORT_FIELDS);
        const filters = opportunityListQuerySchema.parse(query ?? {});

        const where: Prisma.OpportunityWhereInput = { isDeleted: false, AND: [buildAccessScopeWhere(user, 'assignedTo', 'opportunities', 'view')] };
        const stageFilter: Prisma.StringFilter = {};
        if (filters.salesStage?.length) stageFilter.in = filters.salesStage;
        if (filters.excludeSalesStage?.length) stageFilter.notIn = filters.excludeSalesStage;
        if (Object.keys(stageFilter).length > 0) where.salesStage = stageFilter;
        if (filters.organizationId) where.organizationId = filters.organizationId;
        if (filters.contactId) where.contactId = filters.contactId;
        if (filters.productId) where.lineItems = { some: { productId: filters.productId } };
        if (filters.assignedTo) where.assignedTo = filters.assignedTo;
        if (filters.mine) where.assignedTo = user.username;
        if (filters.minGrandTotal !== undefined) where.grandTotal = { gte: filters.minGrandTotal };
        if (filters.nextFollowupDate) where.nextFollowupDate = fromDateOnly(filters.nextFollowupDate);
        if (filters.createdWithinDays) where.createdAt = { gte: daysAgo(filters.createdWithinDays) };
        if (page.search) {
            const code = codeSearchPrefix(page.search, 'OPP');
            const phone = code ? null : phoneSearch(page.search);
            if (code) where.OR = [{ opportunityCode: { startsWith: code } }];
            else if (phone) where.OR = phoneWhere(phone, ['contactNumber'] as const);
            else where.OR = [
                { opportunityCode: { contains: page.search } },
                { opportunityName: { contains: page.search } },
                { organizationName: { contains: page.search } },
                { contact: { contains: page.search } },
                { contactNumber: { contains: page.search } },
                { salesStage: { contains: page.search } },
                { leadSource: { contains: page.search } },
            ];
        }

        const window = { where, orderBy: [page.orderBy, { id: 'asc' as const }], skip: page.skip, take: page.take };
        const [total, data] = await Promise.all([
            prisma.opportunity.count({ where }),
            filters.withLineItems
                ? prisma.opportunity.findMany({ ...window, include }).then((rows) => rows.map(toOpportunityDto))
                : prisma.opportunity.findMany({ ...window, include: opportunityListInclude }).then((rows) => rows.map(toOpportunityListDto)),
        ]);
        return { data, total, page: page.page, limit: page.limit };
    },

    async getById(id: string, user: AuthUser): Promise<OpportunityDto> {
        const row = await prisma.opportunity.findFirst({ where: { id, isDeleted: false }, include });
        if (!row) throw notFound();
        assertRecordAccess(user, row, 'opportunities', 'view');
        return toOpportunityDto(row);
    },

    async create(body: unknown, user: AuthUser): Promise<OpportunityDto> {
        const input = opportunityInputSchema.parse(body);
        assertHasLineItems(input.lineItems, 'opportunity');
        assertDocumentation(input);
        assertPayeeBank(input);
        assertLeadSourceDetails(input);
        // Sales Stage → Customer Response → follow-up (opportunity.followUp.ts): a closed stage stores neither.
        const plan = planOpportunityFollowUp(input, Boolean(input.customerResponse?.trim()), await loadResponseRules(prisma), businessNow());
        applyFollowUpPlan(input, plan);
        input.customFields = await validateModulePayload('opportunities', { ...asPayload(body), ...plan, ...ruleDerivedValues(input) }, input.customFields, {
            notRequired: createNotRequiredKeys(plan, input.salesStage),
            notApplicableKeys: opportunityNotApplicableKeys(input),
        });
        assertNotInPast(opportunityPastChecks(input));
        // Task and Note are Followup Types of Activities only.
        throwFieldIssues(activityOnlyTypeIssues(input.followupType));
        const context = await loadFollowUpContext();
        const followProductCategory = followsProductCategory(await loadModuleFieldConfig('opportunities'));
        const { created, rows } = await retryOnceOnUniqueViolation(() =>
            runInTransaction(async (tx) => {
                const rows: ActivityCommitRow[] = [];
                const created = await createOpportunityRecord(tx, input, user, { followProductCategory }, undefined, { context, notify: true, rows });
                return { created, rows };
            }),
        );
        await cacheService.invalidateEntityCaches('opportunities');
        await afterFollowUpCommit(rows, user);
        return created;
    },

    async update(id: string, patch: Record<string, unknown>, user: AuthUser): Promise<OpportunityDto> {
        const fieldConfig = await loadModuleFieldConfig('opportunities');
        const context = await loadFollowUpContext();
        const { updated, rows, quotationsMoved } = await retryOnceOnUniqueViolation(() => runInTransaction(async (tx) => {
            await lockRecords(tx, 'opportunity', [id]);
            const existing = await tx.opportunity.findFirst({ where: { id, isDeleted: false }, include });
            if (!existing) throw notFound();
            assertRecordAccess(user, existing, 'opportunities', 'edit');

            const before = toOpportunityDto(existing);
            const merged: Record<string, unknown> = { ...before, ...patch };
            // Retyping a name without picking a record means "re-link by name", not "keep the old id".
            if ('organizationName' in patch && !('organizationId' in patch)) delete merged.organizationId;
            if ('contact' in patch && !('contactId' in patch)) delete merged.contactId;
            if ('referredBy' in patch && !('referredById' in patch)) delete merged.referredById;
            const input = opportunityInputSchema.parse(merged);
            // An edit that sends line items (the form always does) needs one; other edits (stage changes, follow-ups, …)
            // still go through on opportunities saved without products (Convert Lead, imports, older records).
            if ('lineItems' in patch) assertHasLineItems(input.lineItems, 'opportunity');
            // Checked when the stage or the document changes, so records saved at PO before the rule existed still
            // take unrelated edits (follow-ups, …).
            if (['salesStage', 'addDocument', 'documentFile'].some((key) => key in patch)) assertDocumentation(input);
            // Likewise the payee's bank details (commission above 1,000), when the edit touches the commission or them.
            if (PAYEE_BANK_TRIGGER_KEYS.some((key) => key in patch)) assertPayeeBank(input);
            // Likewise the Lead Source's follow-up field (Referred By / Partner Company), when the edit touches them.
            if (LEAD_SOURCE_DETAIL_KEYS.some((key) => key in patch)) assertLeadSourceDetails(input);
            await assertRecordFile(tx, 'opportunities', input.documentFile, 'documentFile', existing.document?.documentFileId);
            // A Customer Response sent with the edit records a follow-up: it must fit the Sales Stage and (unless it
            // takes no follow-up) come with a next follow-up later than now. A closed stage clears both.
            const responseRecorded = typeof patch.customerResponse === 'string' && patch.customerResponse.trim() !== '';
            const plan = planOpportunityFollowUp(input, responseRecorded, await loadResponseRules(tx), businessNow());
            applyFollowUpPlan(input, plan);
            input.customFields = checkModulePayload(fieldConfig, { ...merged, ...plan, ...ruleDerivedValues(input) }, input.customFields, {
                submittedKeys: new Set(Object.keys(patch)),
                notRequired: clearedKeys(plan, input.salesStage),
                notApplicableKeys: opportunityNotApplicableKeys(input),
                previousCustomFields: before.customFields,
            });
            assertNotInPast(opportunityPastChecks(input, before));
            // Task / Note are Activities-only: refused when the value changes to one (a stored one stays editable).
            throwFieldIssues(activityOnlyTypeIssues(input.followupType, before.followupType));

            const links = await resolveLinks(tx, input, existing);
            // A Referred By the opportunity already has (a legacy typed name, or a referral since made Inactive) stays.
            Object.assign(input, await resolveReferredBy(tx, input, existing));
            const assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { previous: existing.assignedTo, actor: user })) ?? existing.assignedTo;
            const followCategory = followsProductCategory(fieldConfig);
            // A selected Product Category without a line goes when the edit sends the lines (CRM-191).
            const removedProductCategories = 'lineItems' in patch ? await dropUnusedProductCategories(tx, input, followCategory) : [];
            const lines = 'lineItems' in patch ? await prepareOpportunityLines(tx, id, input, followCategory ? before.productCategory : null) : null;
            if (lines) input.lineItems = lines.items;
            // Product Category changed without the lines: its saved lines must still fit it (CRM-173).
            else if (followCategory && 'productCategory' in patch) {
                await assertLineItemsInCategories(tx, input.lineItems, { selected: input.productCategory, before: before.productCategory }, await savedLineProductIds(tx, id));
            }
            // Checked when the edit sends the lines or the lump sum (older records keep taking unrelated edits).
            if (lines || 'lumpSumDiscount' in patch) assertLumpSumWithinTotal(input.lineItems, input.lumpSumDiscount);
            // Line serials (CRM-390/391): checked when the edit sends the lines or the Sales Stage.
            if (lines || 'salesStage' in patch) await assertLineSerials(tx, { opportunityId: id, organizationId: links.organization.id }, input.lineItems, input.salesStage);
            // The GST split follows the organization's and the company's state at every save.
            const gstType = await opportunityGstType(tx, links.organization.id);
            const computed = calculateLineItems(input.lineItems, { lumpSumDiscount: input.lumpSumDiscount, roundOff: input.roundOff, gstType });
            await tx.opportunity.update({
                where: { id },
                data: { ...toOpportunityData({ ...input, assignedTo }, links, computed.totals, gstType), updatedBy: user.username },
            });
            if (lines) await replaceLineItems(tx, id, computed, lines.knownProductIds);
            await syncOpportunityDocument(tx, id, input, user);
            await syncOpportunityTallySerials(tx, [id], user.username);

            const saved = await tx.opportunity.findUniqueOrThrow({ where: { id }, include });
            const after = toOpportunityDto(saved);
            const changes = diffRecords(before, after);
            if (Object.keys(changes).length > 0) {
                await auditService.record(tx, { entityType: 'Opportunity', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
            }
            // A new Sales Stage moves the opportunity's quotations to the matching Quote Stage (CRM-102).
            const stageMoved = before.salesStage.trim() !== after.salesStage.trim() ? await syncQuotationsToSalesStage(tx, id, after.salesStage, user) : 0;
            // A new owner takes the opportunity's quotations the previous owner held (CRM-379).
            const quotationsMoved = stageMoved + (await moveQuotationsWithOpportunityOwner(tx, id, existing.assignedTo, saved.assignedTo, user));

            // The follow-up activity follows the save (activity.followUp.ts).
            const outcome = opportunityFollowUpOutcome(
                responseRecorded,
                plan,
                input.salesStage,
                { nextFollowupDate: before.nextFollowupDate || null, nextFollowupTime: before.nextFollowupTime ?? '' },
                input.remarks ?? '',
            );
            const target = { ...opportunityFollowUpTarget(saved), derivedSubjectBefore: followUpSubject(opportunityFollowUpTarget(existing)) };
            const { rows } = await reconcileRecordFollowUp(tx, target, outcome, user.username, new Date(), { context, notify: true });
            return { updated: removedProductCategories.length > 0 ? { ...after, removedProductCategories } : after, rows, quotationsMoved };
        }));

        await cacheService.invalidateEntityCaches('opportunities');
        if (quotationsMoved > 0) await cacheService.invalidateEntityCaches('quotations');
        await afterFollowUpCommit(rows, user);
        return updated;
    },

    async remove(id: string, user: AuthUser): Promise<void> {
        const context = await loadFollowUpContext();
        const { rows } = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'opportunity', [id]);
            const existing = await tx.opportunity.findFirst({ where: { id, isDeleted: false }, select: OWNER_SELECT });
            if (!existing) throw notFound();
            assertRecordAccess(user, existing, 'opportunities', 'delete');
            await tx.opportunity.update({ where: { id }, data: softDeleteData(user) });
            await auditService.record(tx, { entityType: 'Opportunity', entityId: id, action: 'DELETE', changedBy: user.username });
            // Its serials leave the organization (unless another Closed Won opportunity carries them).
            await syncOpportunityTallySerials(tx, [id], user.username);
            // A deleted opportunity's open follow-up activity is cancelled (a restore re-creates one).
            return cancelRecordFollowUps(tx, 'opportunities', [id], user.username, new Date(), { context, notify: true });
        });
        await cacheService.invalidateEntityCaches('opportunities');
        await afterFollowUpCommit(rows, user);
    },

    /**
     * Restore from Admin › Audit Log: brings back a deleted opportunity.
     * Writes a RESTORE entry pointing at the DELETE it reverses (`revertsId`).
     */
    async restore(id: string, user: AuthUser, revertsId?: string): Promise<void> {
        const context = await loadFollowUpContext();
        const { rows } = await retryOnceOnUniqueViolation(() =>
            runInTransaction(async (tx) => {
                await lockRecords(tx, 'opportunity', [id]);
                assertDeletedRow(await tx.opportunity.findUnique({ where: { id }, select: { isDeleted: true } }), 'Opportunity');
                const restored = await tx.opportunity.update({ where: { id }, data: restoreData(user), select: OPPORTUNITY_FOLLOW_UP_SELECT });
                await auditService.record(tx, { entityType: 'Opportunity', entityId: id, action: 'RESTORE', changedBy: user.username, revertsId });
                await syncOpportunityTallySerials(tx, [id], user.username);
                // Re-creates the follow-up activity when the opportunity is open with a slot (the cancelled one stays as history).
                return reconcileRecordFollowUp(tx, opportunityFollowUpTarget(restored), NO_OUTCOME, user.username, new Date(), { context, notify: true });
            }),
        );
        await cacheService.invalidateEntityCaches('opportunities');
        await afterFollowUpCommit(rows, user);
    },

    async bulkRemove(ids: string[], user: AuthUser): Promise<BulkDeleteResult> {
        const context = await loadFollowUpContext();
        const { result, rows } = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'opportunity', ids);
            const live = await tx.opportunity.findMany({ where: { id: { in: ids }, isDeleted: false }, select: { id: true, ...OWNER_SELECT } });
            for (const row of live) assertRecordAccess(user, row, 'opportunities', 'delete');
            const liveIds = live.map((row) => row.id);
            if (liveIds.length > 0) {
                await tx.opportunity.updateMany({ where: { id: { in: liveIds } }, data: softDeleteData(user) });
                await syncOpportunityTallySerials(tx, liveIds, user.username);
                await auditService.recordMany(
                    tx,
                    liveIds.map((entityId) => ({ entityType: 'Opportunity' as const, entityId, action: 'DELETE' as const, changedBy: user.username })),
                );
            }
            const { rows } = await cancelRecordFollowUps(tx, 'opportunities', liveIds, user.username, new Date(), { context, notify: true });
            return { result: { deleted: liveIds.length, ids: liveIds, notFound: ids.filter((id) => !liveIds.includes(id)) }, rows };
        });

        if (result.deleted > 0) await cacheService.invalidateEntityCaches('opportunities');
        await afterFollowUpCommit(rows, user);
        return result;
    },
};

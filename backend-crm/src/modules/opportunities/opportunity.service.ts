import type { SentDeal } from '../approvals/approval.engine.js';
import { assertNotAwaitingApproval } from '../approvals/approval.lock.js';
import { ENV } from '../../config/env.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { currentRevertTarget } from '../../services/auditContext.js';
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
import { CLOSED_STAGES, isClosedStage, loadResponseRules, opportunityEditFollowUp, planOpportunityFollowUp, planUndoneFollowUp, REMARKS_NEED_RESPONSE, type FollowUpPlan } from './opportunity.followUp.js';
import { assertStageNotApprovalPending, dealToClose, waitForApproval, type WaitingDeal } from './opportunity.approvalStage.js';
import { closedWonAtFor, isClosedWon } from './opportunity.closedWon.js';
import { assertLineSerials, syncOpportunityTallySerials } from './opportunity.tallySerials.js';
import { codeSearchPrefix, phoneSearch, phoneWhere } from '../shared/searchTerms.js';
import { assertDeletedRow, lockRecords, restoreData, runInTransaction, softDeleteData, type BulkDeleteResult } from '../shared/transactions.js';
import { WORKFLOW_ACTOR } from '../workflows/workflow.constants.js';
import { inSaveRule } from '../workflows/workflow.inSave.js';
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
import { assertNoSubOpportunities, assertParentEditable, assertParentSaveAllowed, refreshInProcessSubOpportunities } from '../sub-opportunities/subOpportunity.core.js';
import { recentViewsService } from '../../services/recentViews.service.js';
import {
    OPPORTUNITY_SORT_FIELDS,
    opportunityInputSchema,
    opportunityListQuerySchema,
    type OpportunityInput,
} from './opportunity.validator.js';
import { loadCommissionDefault } from './opportunity.defaults.js';

/**
 * A save the person also sends for approval (`sendForApproval: true` in the body, CRM-682): one that would close the
 * deal as won and is held until approved. Any other save ignores it.
 */
const takeSendForApproval = <T extends object>(body: T): { send: boolean; values: T } => {
    if (!body || typeof body !== 'object') return { send: false, values: body };
    const { sendForApproval, ...values } = body as Record<string, unknown>;
    return { send: sendForApproval === true, values: values as T };
};

/** Its live sub-opportunities, to say whether it has any (`hasSubOpportunities`). */
const LIVE_SUB_OPPORTUNITIES = { where: { isDeleted: false }, select: { id: true } } as const;

/** What a full opportunity row loads (line items, the Documentation document): the record, search hits and the CSV export. */
export const opportunityInclude = { lineItems: lineItemsInclude, document: OPPORTUNITY_DOCUMENT_INCLUDE, subOpportunities: LIVE_SUB_OPPORTUNITIES } as const;
const include = opportunityInclude;
/** Lean list rows (CRM-159): each line's product only, not the full line items. */
export const opportunityListInclude = { lineItems: lineItemProductsInclude, document: OPPORTUNITY_DOCUMENT_INCLUDE, subOpportunities: LIVE_SUB_OPPORTUNITIES } as const;

/** Columns `assertRecordAccess` reads. */
const OWNER_SELECT = { assignedTo: true, createdBy: true } as const;

const notFound = () => HttpError.notFound('Opportunity not found');

const omitKeys = (source: Record<string, unknown>, keys: string[]): Record<string, unknown> =>
    Object.fromEntries(Object.entries(source).filter(([key]) => !keys.includes(key)));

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

/**
 * Writes the opportunity's lines. A line keeps its id across saves (CRM-472: a sub-opportunity's lines point at the
 * parent's lines): a sent line whose id is one of the opportunity's saved lines is updated, any other is created, and
 * saved lines the save no longer sends are deleted.
 */
async function writeLineItems(
    tx: TransactionClient,
    opportunityId: string,
    computed: ReturnType<typeof calculateLineItems>,
    knownProducts: Set<string>,
    { isNew = false } = {},
): Promise<void> {
    // An opportunity created in this transaction has no saved lines yet.
    const saved = isNew ? new Set<string>() : new Set((await tx.opportunityLineItem.findMany({ where: { opportunityId }, select: { id: true } })).map((row) => row.id));
    const rows = computed.items.map((item, index) => ({ id: item.id, data: { ...toLineItemData(item, index, knownProducts), tallySerialNo: item.tallySerialNo ?? null } }));
    const kept = new Set(rows.filter((row) => row.id && saved.has(row.id)).map((row) => row.id as string));
    const removed = [...saved].filter((id) => !kept.has(id));
    if (removed.length > 0) await tx.opportunityLineItem.deleteMany({ where: { opportunityId, id: { in: removed } } });
    for (const row of rows) if (row.id && kept.has(row.id)) await tx.opportunityLineItem.update({ where: { id: row.id }, data: row.data });
    const added = rows.filter((row) => !(row.id && kept.has(row.id)));
    if (added.length > 0) await tx.opportunityLineItem.createMany({ data: added.map((row) => ({ ...row.data, opportunityId })) });
}

/**
 * Inserts an opportunity with its line items (totals computed server-side) inside the caller's
 * transaction. Used by `create` and by lead conversion; cache invalidation is the caller's job.
 */
/**
 * Dates users set on an opportunity can't be in the past (unchanged stored values pass). Invoice Date is left out: it
 * records when the invoice was made, as on contracts (CRM-464, CRM-470).
 */
const opportunityPastChecks = (input: OpportunityInput, before?: OpportunityDto): PastCheck[] => [nextFollowupCheck(input, before)];

/**
 * Values the field rules read that the server works out rather than takes from the request: Actual (Before Tax) from
 * the lines being saved, so a rule such as "Advance Amount at most Actual (Before Tax)" (CRM-388) checks the new total.
 * (Commission Type is filled in by the rules themselves, CRM-607.)
 */
export function ruleDerivedValues(input: Pick<OpportunityInput, 'lineItems' | 'lumpSumDiscount'>): { actualBeforeTax: number } {
    return { actualBeforeTax: lineItemTotals(input.lineItems ?? [], { lumpSumDiscount: input.lumpSumDiscount }).actualBeforeTax };
}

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
    /** The form: a deal created as Closed Won waits for the approval it needs (imports and Convert Lead aren't held). */
    closing?: { send: boolean; sent?: SentDeal },
): Promise<OpportunityDto> {
    assertStageNotApprovalPending(null, input.salesStage);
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
    await assertLineSerials(tx, { opportunityId: null, organizationId: links.organization.id }, input.lineItems);
    // GST: IGST or CGST + SGST by the organization's state and the company's (Summary Breakdown, CRM-111).
    const gstType = await opportunityGstType(tx, links.organization.id);
    const computed = calculateLineItems(input.lineItems, { lumpSumDiscount: input.lumpSumDiscount, roundOff: input.roundOff, gstType });
    let waiting: WaitingDeal | null = null;
    if (closing && isClosedWon(input.salesStage)) {
        const values = { input, organizationName: links.organization.name, contact: links.contact.name, assignedTo, computed, gstType };
        waiting = await waitForApproval(tx, null, dealToClose(null, values, { createdBy: user.username, savedBy: '' }), closing.send);
        if (waiting) input.salesStage = waiting.stage;
    }

    const row = await tx.opportunity.create({
        data: {
            ...toOpportunityData({ ...input, assignedTo }, links, computed.totals, gstType),
            closedWonAt: closedWonAtFor(input, null, new Date(), ENV.BUSINESS_TIMEZONE),
            opportunityCode,
            createdBy: user.username,
        },
    });
    await writeLineItems(tx, row.id, computed, lines.knownProductIds, { isNew: true });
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
    if (waiting && closing) closing.sent = await waiting.send(tx, dto, user);
    return removedProductCategories.length > 0 ? { ...dto, removedProductCategories } : dto;
}

/**
 * What an opportunity save recorded, for its follow-up activity (spec §11.2): a response with a new slot → `new`;
 * a response that clears the follow-up (Do Not Contact) → `closed` (the activity is completed with it); a response
 * keeping the slot → `keep`; a closed stage (nothing is planned there) or no response → none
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
            // An all-digit opportunity number (20261217-0001) reads like a phone number too.
            else if (phone) where.OR = [...phoneWhere(phone, ['contactNumber'] as const), { opportunityCode: { contains: page.search } }];
            else where.OR = [
                { opportunityCode: { contains: page.search } },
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
        await recentViewsService.record(user.id, 'opportunities', id);
        return toOpportunityDto(row);
    },

    async create(sentBody: unknown, user: AuthUser): Promise<OpportunityDto> {
        const { send, values: body } = takeSendForApproval(asPayload(sentBody));
        const input = opportunityInputSchema.parse(body);
        // A Commission left out starts on the admin's default, as the form pre-selects it (none: stays empty, CRM-495).
        input.commission ??= await loadCommissionDefault();
        assertHasLineItems(input.lineItems, 'opportunity');
        // Sales Stage → Customer Response → follow-up (opportunity.followUp.ts): a closed stage stores no follow-up.
        const plan = planOpportunityFollowUp(input, Boolean(input.customerResponse?.trim()), await loadResponseRules(prisma), businessNow());
        applyFollowUpPlan(input, plan);
        input.customFields = await validateModulePayload('opportunities', { ...body, ...plan, ...ruleDerivedValues(input) }, input.customFields, {
            notRequired: createNotRequiredKeys(plan, input.salesStage),
            clearInto: input,
        });
        assertNotInPast(opportunityPastChecks(input));
        // Task and Note are Followup Types of Activities only.
        throwFieldIssues(activityOnlyTypeIssues(input.followupType));
        const context = await loadFollowUpContext();
        const followProductCategory = followsProductCategory(await loadModuleFieldConfig('opportunities'));
        const { created, rows, request } = await retryOnceOnUniqueViolation(() =>
            runInTransaction(async (tx) => {
                const rows: ActivityCommitRow[] = [];
                const closing: { send: boolean; sent?: SentDeal } = { send };
                // A retried transaction starts from the same input: the record writer may change it (its stage, its lines).
                const created = await createOpportunityRecord(tx, { ...input }, user, { followProductCategory }, undefined, { context, notify: true, rows }, closing);
                return { created, rows, request: closing.sent };
            }),
        );
        await cacheService.invalidateEntityCaches('opportunities');
        await afterFollowUpCommit(rows, user);
        await request?.finish();
        return request && !request.waiting ? opportunityService.getById(created.id, user) : created;
    },

    /**
     * An edit either records a follow-up (a Customer Response is sent: it must fit the Sales Stage, a FOLLOW_UP history
     * row is written) or changes details only (no response: the stored response, remarks and next follow-up stay).
     * Moving to Closed Won / Closed Lost clears the follow-up and takes its remarks without a response; only Closed Won
     * clears the response, a lost deal keeps the one it was lost on. See
     * `opportunityEditFollowUp` (CRM-608) and docs/api-plan.md, Opportunities.
     *
     * A deal that isn't approved is closed as won only once it is, when its approval process holds that (CRM-653). Tested
     * on the values this edit saves; with `sendForApproval` it is saved at Approval Pending and sent (CRM-682).
     * An opportunity with a sub-opportunity is edited only by roles with Edit after sub-opportunity (403 PARENT_LOCKED, CRM-694).
     * `approved`: the approvals engine closes the deal its request was approved for, which keeps its last editor.
     * `savedFor`: whose doing a save by the user `workflow` is, when it isn't the last editor's (its approval looks at them).
     */
    async update(id: string, sentBody: Record<string, unknown>, user: AuthUser, { approved = false, savedFor }: { approved?: boolean; savedFor?: string } = {}): Promise<OpportunityDto> {
        const { send, values: body } = takeSendForApproval(sentBody);
        // An undo (Audit Log, "Undo this import") puts back what was recorded then, response, remarks and follow-up alike: it
        // is no new follow-up, so none of the rules for recording one apply.
        const undoing = currentRevertTarget()?.entityId === id;
        const responseRecorded = !undoing && typeof body.customerResponse === 'string' && body.customerResponse.trim() !== '';
        // A details-only edit keeps the stored Customer Response (an empty one sent is not a cleared response).
        const sent = responseRecorded || undoing ? body : omitKeys(body, ['customerResponse']);
        const fieldConfig = await loadModuleFieldConfig('opportunities');
        const context = await loadFollowUpContext();
        const { updated, rows, quotationsMoved, request } = await retryOnceOnUniqueViolation(() => runInTransaction(async (tx) => {
            await lockRecords(tx, 'opportunity', [id]);
            const existing = await tx.opportunity.findFirst({ where: { id, isDeleted: false }, include });
            if (!existing) throw notFound();
            assertRecordAccess(user, existing, 'opportunities', 'edit');
            await assertParentEditable(tx, user, id);
            await assertNotAwaitingApproval(tx, 'opportunities', [id]);

            const before = toOpportunityDto(existing);
            // Remarks go with a recorded follow-up, or with closing the deal (which takes no response); otherwise typed
            // remarks are refused rather than dropped, and an empty one keeps the stored remarks.
            const closedStage = isClosedStage(String(('salesStage' in sent ? sent.salesStage : before.salesStage) ?? ''));
            if (!responseRecorded && !closedStage && !undoing && typeof sent.remarks === 'string' && sent.remarks.trim()) {
                throwFieldIssues([{ path: ['customerResponse'], message: REMARKS_NEED_RESPONSE }]);
            }
            const patch = responseRecorded || closedStage || undoing ? sent : omitKeys(sent, ['remarks']);
            const merged: Record<string, unknown> = { ...before, ...patch };
            // Retyping a name without picking a record means "re-link by name", not "keep the old id".
            if ('organizationName' in patch && !('organizationId' in patch)) delete merged.organizationId;
            if ('contact' in patch && !('contactId' in patch)) delete merged.contactId;
            if ('referredBy' in patch && !('referredById' in patch)) delete merged.referredById;
            const input = opportunityInputSchema.parse(merged);
            assertStageNotApprovalPending(before.salesStage, input.salesStage);
            // An edit that sends line items (the form always does) needs one; other edits (stage changes, follow-ups, …)
            // still go through on opportunities saved without products (Convert Lead, imports, older records).
            if ('lineItems' in patch) assertHasLineItems(input.lineItems, 'opportunity');
            await assertRecordFile(tx, 'opportunities', input.documentFile, 'documentFile', existing.document?.documentFileId);
            // A Customer Response sent with the edit records a follow-up: it must fit the Sales Stage and (unless it
            // takes no follow-up) come with a next follow-up later than now. A closed stage clears the follow-up. Without a
            // response the next follow-up can't change.
            // The response a closed deal has already, sent back as it is, is none: it may be no option any more.
            const unchanged = closedStage && (input.customerResponse ?? '').trim() === before.customerResponse;
            const responseRules = await loadResponseRules(tx);
            const planned = planOpportunityFollowUp(input, responseRecorded && !unchanged, responseRules, businessNow());
            const plan = undoing ? planUndoneFollowUp(planned, responseRules) : planned;
            const followUp = opportunityEditFollowUp({
                responseRecorded,
                plan,
                remarks: input.remarks ?? '',
                undoing,
                previous: { date: before.nextFollowupDate ?? '', time: before.nextFollowupTime ?? '' },
                stage: { from: before.salesStage, to: input.salesStage },
            });
            applyFollowUpPlan(input, plan);
            input.customFields = checkModulePayload(fieldConfig, { ...merged, ...plan, ...ruleDerivedValues(input) }, input.customFields, {
                submittedKeys: new Set(Object.keys(patch)),
                notRequired: clearedKeys(plan, input.salesStage),
                previousCustomFields: before.customFields,
                clearInto: input,
            });
            if (!undoing) assertNotInPast(opportunityPastChecks(input, before));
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
            // Line serials (CRM-390/391/445): checked when the edit sends the lines, or moves the deal to Closed Won (an
            // older deal saved before serials were required at every save can't be won without them).
            if (lines || ('salesStage' in patch && isClosedWon(input.salesStage))) {
                await assertLineSerials(tx, { opportunityId: id, organizationId: links.organization.id }, input.lineItems);
            }
            // Billed in parts (CRM-472): no Closed Lost, no own Invoice No / Date, billed lines kept as billed.
            await assertParentSaveAllowed(tx, existing, {
                salesStage: input.salesStage,
                invoiceNo: input.invoiceNo,
                invoiceDate: input.invoiceDate,
                lumpSumDiscount: input.lumpSumDiscount,
                roundOff: input.roundOff,
                lineItems: lines ? input.lineItems : undefined,
            });
            // The GST split follows the organization's and the company's state at every save.
            const gstType = await opportunityGstType(tx, links.organization.id);
            const computed = calculateLineItems(input.lineItems, { lumpSumDiscount: input.lumpSumDiscount, roundOff: input.roundOff, gstType });
            let waiting: WaitingDeal | null = null;
            if (isClosedWon(input.salesStage) && !approved) {
                const values = { input, organizationName: links.organization.name, contact: links.contact.name, assignedTo, computed, gstType };
                // A change the CRM makes by itself (a workflow rule) is the doing of the person who saved it last.
                const savedBy = savedFor ?? (user.id === WORKFLOW_ACTOR.id ? before.updatedBy : user.username);
                waiting = await waitForApproval(tx, before, dealToClose(before, values, { createdBy: before.createdBy, savedBy }), send);
                if (waiting) {
                    // Still open meanwhile: it keeps the follow-up a closed deal would drop.
                    input.salesStage = waiting.stage;
                    input.customerResponse = before.customerResponse;
                    input.nextFollowupDate = before.nextFollowupDate || undefined;
                    input.nextFollowupTime = before.nextFollowupTime;
                }
            }
            await tx.opportunity.update({
                where: { id },
                data: {
                    ...toOpportunityData({ ...input, assignedTo }, links, computed.totals, gstType),
                    closedWonAt: closedWonAtFor(input, existing, new Date(), ENV.BUSINESS_TIMEZONE),
                    ...(approved ? {} : { updatedBy: user.username }),
                },
            });
            if (lines) await writeLineItems(tx, id, computed, lines.knownProductIds);
            await syncOpportunityDocument(tx, id, input, user);
            await syncOpportunityTallySerials(tx, [id], user.username);

            const saved = await tx.opportunity.findUniqueOrThrow({ where: { id }, include });
            // Its In Process sub-opportunities take the new Lump Sum Discount share, Round Off and GST split.
            await refreshInProcessSubOpportunities(tx, saved, user.username);
            const after = toOpportunityDto(saved);
            const changes = diffRecords(before, after);
            if (followUp) {
                // Written even when nothing else changed: every recorded follow-up is part of the history.
                await auditService.record(tx, { entityType: 'Opportunity', entityId: id, action: 'FOLLOW_UP', changedBy: user.username, changes: { ...changes, followUp } });
            } else if (Object.keys(changes).length > 0) {
                await auditService.record(tx, { entityType: 'Opportunity', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
            }
            // What the save sets off on the opportunity's quotations are built-in workflow rules (CRM-642): an admin
            // may turn each off, narrow it with conditions on the opportunity, or change its stages.
            const rules = { record: () => ({ ...after }), previous: { ...before } };
            let quotationsMoved = 0;
            // A new Sales Stage moves the opportunity's quotations to the matching Quote Stage (CRM-102).
            const stageRule = before.salesStage.trim() !== after.salesStage.trim() ? await inSaveRule(tx, 'opportunity.quoteStages', rules) : null;
            if (stageRule) {
                const pairs = Array.isArray(stageRule.settings.stages) ? stageRule.settings.stages : undefined;
                const { stage, moved } = await syncQuotationsToSalesStage(tx, id, after.salesStage, user, pairs);
                if (moved > 0) await stageRule.log(tx, after, `${moved} quotation${moved === 1 ? '' : 's'} moved to ${stage}`, user);
                quotationsMoved += moved;
            }
            // A new owner takes the opportunity's quotations the previous owner held (CRM-379).
            const ownerRule = existing.assignedTo.trim().toLowerCase() === saved.assignedTo.trim().toLowerCase() ? null : await inSaveRule(tx, 'opportunity.quotationsFollowOwner', rules);
            if (ownerRule) {
                const moved = await moveQuotationsWithOpportunityOwner(tx, id, existing.assignedTo, saved.assignedTo, user);
                if (moved > 0) await ownerRule.log(tx, after, `${moved} quotation${moved === 1 ? '' : 's'} given to ${saved.assignedTo}`, user);
                quotationsMoved += moved;
            }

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
            const request = waiting ? await waiting.send(tx, after, user) : null;
            return { updated: removedProductCategories.length > 0 ? { ...after, removedProductCategories } : after, rows, quotationsMoved, request };
        }));

        await cacheService.invalidateEntityCaches('opportunities');
        if (quotationsMoved > 0) await cacheService.invalidateEntityCaches('quotations');
        await afterFollowUpCommit(rows, user);
        await request?.finish();
        return request && !request.waiting ? opportunityService.getById(id, user) : updated;
    },

    async remove(id: string, user: AuthUser): Promise<void> {
        const context = await loadFollowUpContext();
        const { rows } = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'opportunity', [id]);
            const existing = await tx.opportunity.findFirst({ where: { id, isDeleted: false }, select: OWNER_SELECT });
            if (!existing) throw notFound();
            assertRecordAccess(user, existing, 'opportunities', 'delete');
            await assertNotAwaitingApproval(tx, 'opportunities', [id]);
            await assertNoSubOpportunities(tx, [id]);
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
            await assertNotAwaitingApproval(tx, 'opportunities', live.map((row) => row.id));
            const liveIds = live.map((row) => row.id);
            await assertNoSubOpportunities(tx, liveIds);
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

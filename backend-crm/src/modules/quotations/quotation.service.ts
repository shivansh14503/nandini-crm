import { assertNotAwaitingApproval, isAwaitingApproval } from '../approvals/approval.lock.js';
import { assertDiscountPolicy, type DiscountedLines } from '../discount-policy/discountPolicy.service.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import { recentViewsService } from '../../services/recentViews.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { PaginatedResult } from '../../utils/apiResponse.js';
import { generateQuotationCode } from '../document-series/documentSeries.service.js';
import { HttpError } from '../../utils/httpError.js';
import { daysAgo, decimalToNumber, stringifyStringArray } from '../../utils/mappers.js';
import { parsePagination } from '../../utils/pagination.js';
import { isClosedWon } from '../opportunities/opportunity.closedWon.js';
import { CLOSED_SALES_STAGES, QUOTE_SALES_STAGE } from '../opportunities/opportunity.validator.js';
import {
    assertLineItemsInCategories,
    assertLumpSumWithinTotal,
    assertTotalsMatch,
    calculateLineItems,
    followsProductCategory,
    lineItemsInclude,
    linkedProductIds,
    prepareLineItems,
    toLineItemData,
    toLineItemDtos,
    unusedProductCategories,
    type LineProductRow,
    type PreparedLineItems,
} from '../shared/lineItems.js';
import { quotationGstType } from '../shared/lineItemGst.js';
import { applyQuotationCurrency, quotationLinePricing } from './quotation.currency.js';
import { asPayload, checkModulePayload, loadModuleFieldConfig, validateModulePayload } from '../form-configs/customFieldValidator.js';
import { assertAssigneeValid, assertRecordAccess, buildAccessScopeWhere, canAccessRecord, normalizeAssignee } from '../shared/accessControl.js';
import type { PrefetchedLookups } from '../shared/prefetch.js';
import { assertReference } from '../shared/references.js';
import { assertNotInPast, type PastCheck } from '../../validators/notInPast.js';
import { codeSearchPrefix } from '../shared/searchTerms.js';
import { assertDeletedRow, lockRecords, restoreData, runInTransaction, softDeleteData, type BulkDeleteResult } from '../shared/transactions.js';
import { inSaveRule } from '../workflows/workflow.inSave.js';
import { toQuotationData, toQuotationDto, toQuotationListDto, type QuotationDto, type QuotationLinks, type QuotationListDto } from './quotation.mapper.js';
import { resolveAddressPlaces } from '../cities/cityAddresses.js';
import {
    QUOTATION_ALIAS_PAIRS,
    QUOTATION_SORT_FIELDS,
    quotationInputSchema,
    quotationListQuerySchema,
    type QuotationInput,
} from './quotation.validator.js';
import { loadQuoteStageConfig, markQuotationRevised, opportunityHasQuotations, quotationSuperseded, reviseEarlierQuotations, startingQuoteStage } from './quotation.stageRules.js';
import { lockedParentIds } from '../sub-opportunities/subOpportunity.core.js';
import { assertOpportunityQuoteReady } from '../opportunities/opportunity.quoteReadiness.js';

/**
 * A new version made by "Revise Quotation" (quotation.revisions.ts, Jira CRM-235 / 236 / 237): its number
 * (`<original>-R<n>`), the version it revises and the chain's original. Its Product Category comes from the revise
 * form like any quotation's (CRM-206 / CRM-253; never written back to the opportunity).
 */
export interface QuotationRevisionPlan {
    code: string;
    revisionOfId: string;
    revisionRootId: string;
    revisionNumber: number;
}

/** What a full quotation row (detail, search hits, CSV export) carries: its lines and the linked opportunity's number. */
/** The linked organization's Trade Name is shown on the quotation (read-only, never stored on it, CRM-242). */
const organizationTradeName = { organizationRecord: { select: { tradeName: true } } } as const;
export const quotationInclude = { lineItems: lineItemsInclude, opportunityRecord: { select: { opportunityCode: true } }, ...organizationTradeName } as const;
const include = quotationInclude;
/** Lean list rows (CRM-159): no line items. */
export const quotationListInclude = { opportunityRecord: { select: { opportunityCode: true } }, ...organizationTradeName } as const;

/**
 * Form fields the server fills in itself (GST Number and Trade Name, from the organization; Quote Stage, from
 * quotation.stageRules, CRM-246): the admin's form settings (e.g. a Required switch) don't apply to them, as no one
 * types them. Product Category is typed on the forms (CRM-253), so its Required switch applies there.
 */
export const QUOTATION_FORM_SERVER_SET_FIELDS: ReadonlySet<string> = new Set(['gstNumber', 'tradeName', 'quoteStage']);
/** Imports (and mass actions) never take Product Category: a new quotation copies its opportunity's. */
export const QUOTATION_SERVER_SET_FIELDS: ReadonlySet<string> = new Set(['productCategory', ...QUOTATION_FORM_SERVER_SET_FIELDS]);

/** Columns `assertRecordAccess` reads. */
const OWNER_SELECT = { assignedTo: true, createdBy: true } as const;

const notFound = () => HttpError.notFound('Quotation not found');

const asRecord = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/**
 * Records the caller already read in this transaction, each found live (not deleted): an import row looks up its
 * opportunity, organization, contact and catalog product before it saves the quotation, so `createQuotationRecord`
 * uses them instead of reading them again. Leave a record out when it wasn't read that way.
 */
export interface VerifiedQuotationRecords {
    /**
     * The opportunity, with its saved line items' products (the lines a quotation made from it may keep) and its
     * Product Category (copied onto the quotation).
     */
    /** `assignedTo` given = read within the caller's View access (imports), so the quotation may keep that assignee. */
    opportunity?: { id: string; productCategoryJson: string | null; lineItems: readonly { productId: string | null }[]; assignedTo?: string | null };
    organization?: { id: string };
    contact?: { id: string };
    /** Catalog products of the quotation's lines. */
    products?: readonly LineProductRow[];
}

/** A live link the caller already verified, as `findUnique` would return it. */
const verifiedRow = (verified: { id: string } | undefined, id: string) => (verified?.id === id ? { id, isDeleted: false } : undefined);

/**
 * The quotation's Product Category when the save doesn't send one (imports, older API clients; CRM-190): a copy of its
 * opportunity's, taken when the quotation is made from the opportunity or linked to another one (none without an
 * opportunity). Returns undefined when the stored value stays as it is. The forms send it (CRM-253).
 */
async function opportunityCategories(
    tx: TransactionClient,
    links: QuotationLinks,
    previous: { opportunityId: string | null } | undefined,
    verified: VerifiedQuotationRecords = {},
): Promise<{ productCategoryJson: string | null } | undefined> {
    if (previous && previous.opportunityId === links.opportunityId) return undefined;
    if (!links.opportunityId) return { productCategoryJson: null };
    const opportunity =
        verified.opportunity?.id === links.opportunityId
            ? verified.opportunity
            : await tx.opportunity.findUnique({ where: { id: links.opportunityId }, select: { productCategoryJson: true } });
    return { productCategoryJson: opportunity?.productCategoryJson ?? null };
}

/**
 * The quotation's GST Number (CRM-207): a copy of its organization's GST Number, taken when the quotation is made or linked
 * to another organization, and blank when the organization is unregistered (no GST Number) or isn't a CRM record. Read-only
 * on the quotation, so whatever a client sends is ignored: an older quotation keeps the GST Number it was saved with until
 * its organization changes.
 */
async function organizationGst(
    tx: TransactionClient,
    links: QuotationLinks,
    previous: { organizationId: string | null; gstNumber: string | null } | undefined,
): Promise<{ gstNumber: string | null }> {
    if (previous && previous.organizationId === links.organizationId) return { gstNumber: previous.gstNumber };
    if (!links.organizationId) return { gstNumber: null };
    const organization = await tx.organization.findUnique({ where: { id: links.organizationId }, select: { gstNumber: true } });
    return { gstNumber: organization?.gstNumber?.trim() || null };
}

/**
 * Validates the opportunity / organization / contact references. A quotation is an issued document, so the
 * names typed on it are kept as a snapshot; only the ids are checked.
 */
async function resolveLinks(tx: TransactionClient, input: QuotationInput, previous?: QuotationLinks, verified: VerifiedQuotationRecords = {}): Promise<QuotationLinks> {
    const links: QuotationLinks = { opportunityId: null, organizationId: null, contactId: null };
    if (input.opportunityId) {
        const opportunity =
            verifiedRow(verified.opportunity, input.opportunityId) ??
            (await tx.opportunity.findUnique({ where: { id: input.opportunityId }, select: { id: true, isDeleted: true } }));
        assertReference(opportunity, input.opportunityId, previous?.opportunityId, 'opportunity', 'opportunity');
        links.opportunityId = opportunity.id;
    }
    if (input.organizationId) {
        const organization =
            verifiedRow(verified.organization, input.organizationId) ??
            (await tx.organization.findUnique({ where: { id: input.organizationId }, select: { id: true, isDeleted: true } }));
        assertReference(organization, input.organizationId, previous?.organizationId, 'organization', 'organizationName');
        links.organizationId = organization.id;
    }
    if (input.contactId) {
        const contact =
            verifiedRow(verified.contact, input.contactId) ??
            (await tx.contact.findUnique({ where: { id: input.contactId }, select: { id: true, isDeleted: true } }));
        assertReference(contact, input.contactId, previous?.contactId, 'contact', 'contact');
        links.contactId = contact.id;
    }
    return links;
}

/**
 * The quotation's lines checked against the Product Catalog. A line may keep an Inactive product (and the Rate / GST
 * it was saved with) when the quotation already had it (a revision: the version it revises), or when the opportunity
 * it is made from carries it; newly added products take their Rate (MRP) and GST (Tax Rate) from the catalog.
 *
 * `categories` given: the lines follow the Product Category (CRM-173 rule, quotations CRM-253), `before` being the
 * saved categories (`[]` for a new quotation). Lines it already had keep saving when they were outside them.
 */
async function prepareQuotationLines(
    tx: TransactionClient,
    quotationId: string | null,
    input: QuotationInput,
    verified: VerifiedQuotationRecords = {},
    categories?: { before: readonly string[] },
): Promise<PreparedLineItems> {
    const saved = quotationId ? await tx.quotationLineItem.findMany({ where: { quotationId }, select: { productId: true } }) : [];
    const verifiedOpportunity = input.opportunityId && verified.opportunity?.id === input.opportunityId ? verified.opportunity : undefined;
    const fromOpportunity = !input.opportunityId
        ? []
        : (verifiedOpportunity?.lineItems ?? (await tx.opportunityLineItem.findMany({ where: { opportunityId: input.opportunityId }, select: { productId: true } })));
    const linked = linkedProductIds([...saved, ...fromOpportunity]);
    if (categories) await assertLineItemsInCategories(tx, input.lineItems, { selected: input.productCategory ?? [], before: categories.before }, linked);
    return prepareLineItems(tx, input.lineItems, linked, verified.products, quotationLinePricing(input));
}

/**
 * Drops the selected Product Categories no line item holds (CRM-191, quotations CRM-253) from `input` and returns
 * them, while the lines follow the Product Category (`follow`).
 */
async function dropUnusedProductCategories(tx: TransactionClient, input: QuotationInput, follow: boolean): Promise<string[]> {
    if (!follow || !input.productCategory) return [];
    const removed = await unusedProductCategories(tx, input.productCategory, input.lineItems);
    if (removed.length > 0) input.productCategory = input.productCategory.filter((category) => !removed.includes(category));
    return removed;
}

async function replaceLineItems(
    tx: TransactionClient,
    quotationId: string,
    computed: ReturnType<typeof calculateLineItems>,
    knownProducts: Set<string>,
    { isNew = false } = {},
): Promise<void> {
    // A quotation created in this transaction has no lines to delete yet.
    if (!isNew) await tx.quotationLineItem.deleteMany({ where: { quotationId } });
    await tx.quotationLineItem.createMany({
        data: computed.items.map((item, index) => ({ ...toLineItemData(item, index, knownProducts), quotationId })),
    });
}

/**
 * Quoting moves an open opportunity to "Proposal/Price Quote" (`stage`: the Sales Stage an admin set on the built-in
 * rule instead, CRM-642). A closed opportunity, one already there, one that waits for approval (its Sales Stage follows
 * the request, CRM-682), one locked for the user by its sub-opportunities (CRM-694), or a stage that is no longer an option: nothing moves.
 */
async function advanceOpportunityStage(tx: TransactionClient, opportunityId: string, user: AuthUser, stage: string): Promise<boolean> {
    // Same lock as an opportunity edit, so a concurrent edit can't write back a stale stage.
    await lockRecords(tx, 'opportunity', [opportunityId]);
    const opportunity = await tx.opportunity.findUnique({ where: { id: opportunityId }, select: { salesStage: true, isDeleted: true } });
    if (!opportunity || opportunity.isDeleted) return false;
    const terminal: readonly string[] = [...CLOSED_SALES_STAGES, stage];
    if (terminal.includes(opportunity.salesStage) || (await isAwaitingApproval(tx, 'opportunities', opportunityId))) return false;
    if ((await lockedParentIds(tx, user, [opportunityId])).size > 0) return false;
    if (stage !== QUOTE_SALES_STAGE) {
        const option = await tx.dropdownOption.findFirst({ where: { value: stage, isActive: true, category: { key: 'opportunity_sales_stage', deletedAt: null } }, select: { id: true } });
        if (!option) return false;
    }

    // updateMany: the updated row isn't needed, so Prisma doesn't read it back.
    await tx.opportunity.updateMany({ where: { id: opportunityId }, data: { salesStage: stage, closedWonAt: isClosedWon(stage) ? new Date() : null, updatedBy: user.username } });
    await auditService.record(tx, {
        entityType: 'Opportunity',
        entityId: opportunityId,
        action: 'UPDATE',
        changedBy: user.username,
        changes: { salesStage: { from: opportunity.salesStage, to: stage }, reason: 'Quotation created' },
    });
    return true;
}

/** Fields an older version may still change: its owner (Assigned To, e.g. moving a leaver's records). */
const SUPERSEDED_EDITABLE_FIELDS: ReadonlySet<string> = new Set(['assignedTo']);

/** Refuses a change to an older version (CRM-237) other than its owner. Fields sent with their stored value pass. */
export function assertOnlyOwnerChanged(before: QuotationDto, patch: Record<string, unknown>): void {
    const stored = before as unknown as Record<string, unknown>;
    const changed = Object.keys(patch).filter(
        (key) => !SUPERSEDED_EDITABLE_FIELDS.has(key) && key in stored && JSON.stringify(patch[key] ?? null) !== JSON.stringify(stored[key] ?? null),
    );
    if (changed.length > 0) {
        throw new HttpError('This quotation has been revised. Older versions stay as they were sent and can\'t be changed; revise the latest version instead.', 409, {
            code: 'QUOTATION_REVISED',
        });
    }
}

/** Merges a partial update; alias pairs follow whichever side the patch changed. */
function mergePatch(before: QuotationDto, patch: Record<string, unknown>): Record<string, unknown> {
    const merged: Record<string, unknown> = { ...before, ...patch };
    for (const [canonical, alias] of QUOTATION_ALIAS_PAIRS) {
        if (alias in patch && !(canonical in patch)) merged[canonical] = patch[alias];
        if (canonical in patch && !(alias in patch)) merged[alias] = patch[canonical];
    }
    return merged;
}

/** Quotation and validity dates can't be set in the past (unchanged stored values pass). */
const quotationPastChecks = (input: { quotationDate: string; validUntil: string }, before?: QuotationDto): PastCheck[] => [
    { kind: 'date', path: 'quotationDate', label: 'Quotation Date', value: input.quotationDate, previous: before?.quotationDate },
    { kind: 'date', path: 'validUntil', label: 'Valid Until', value: input.validUntil, previous: before?.validUntil },
];

/**
 * The linked opportunity's assignee, which a new quotation may keep whatever the assignment rules say (SEC-07: Create
 * Quote and imports start a quotation on it). Only an opportunity the caller may view counts, so linking one they can't
 * see doesn't widen whom they may assign. Read only when the chosen assignee could need it (someone other than them).
 */
export async function inheritedOpportunityAssignee(tx: TransactionClient, input: QuotationInput, user: AuthUser, verified: VerifiedQuotationRecords): Promise<string | null> {
    const wanted = normalizeAssignee(input.assignedTo);
    if (!wanted || !input.opportunityId || wanted.toLowerCase() === user.username.trim().toLowerCase()) return null;
    const known = verified.opportunity?.id === input.opportunityId ? verified.opportunity : undefined;
    if (known && known.assignedTo !== undefined) return known.assignedTo;
    const opportunity = await tx.opportunity.findFirst({ where: { id: input.opportunityId, isDeleted: false }, select: { assignedTo: true, createdBy: true } });
    return opportunity && canAccessRecord(user, opportunity, 'opportunities', 'view') ? opportunity.assignedTo : null;
}

/** What a new quotation's discounts are measured against (discount policy, SAL-03): the version it revises, else its opportunity. */
async function discountBaseline(tx: TransactionClient, revisionOfId: string | null, opportunityId: string | null): Promise<DiscountedLines | undefined> {
    if (revisionOfId) {
        const row = await tx.quotation.findUnique({ where: { id: revisionOfId }, select: { currency: true, exchangeRate: true, lumpSumDiscount: true, lineItems: lineItemsInclude } });
        if (!row) return undefined;
        const exchangeRate = quotationLinePricing({ currency: row.currency, exchangeRate: row.exchangeRate === null ? undefined : decimalToNumber(row.exchangeRate) }).exchangeRate;
        return { lineItems: toLineItemDtos(row.lineItems), lumpSumDiscount: decimalToNumber(row.lumpSumDiscount), exchangeRate };
    }
    if (!opportunityId) return undefined;
    const row = await tx.opportunity.findUnique({ where: { id: opportunityId }, select: { lumpSumDiscount: true, lineItems: lineItemsInclude } });
    return row ? { lineItems: toLineItemDtos(row.lineItems), lumpSumDiscount: decimalToNumber(row.lumpSumDiscount) } : undefined;
}

/**
 * Inserts a quotation (totals computed server-side) inside the caller's transaction and advances
 * the linked opportunity's stage. `create` verifies client totals first; the seed uses this directly. Callers apply
 * the currency rules first (`applyQuotationCurrency`, CRM-291).
 * Returns the DTO and whether the opportunity stage changed (for cache invalidation). Imports pass the active users
 * read once per import (`lookups`) and the linked records each row already read (`verified`).
 */
export async function createQuotationRecord(
    tx: TransactionClient,
    input: QuotationInput,
    user: AuthUser,
    /** `followProductCategory: false`: the Product Category field is hidden, so the lines don't follow it (CRM-253). */
    lookups: PrefetchedLookups & { followProductCategory?: boolean } = {},
    verified: VerifiedQuotationRecords = {},
    revision?: QuotationRevisionPlan,
): Promise<{ quotation: QuotationDto; opportunityAdvanced: boolean; revised: number }> {
    // Code first: its counter row lock queues concurrent creates before they take any other lock. A revision's number
    // comes from the version it revises (locked by the caller), not from the series. `{company}` writes the issuing
    // company's Number code (CRM-602).
    const quotationCode = revision?.code ?? (await generateQuotationCode(tx, input.company));
    // The forms send Product Category (CRM-253) and the lines follow it, as on an opportunity; without it (imports)
    // the quotation copies its opportunity's and nothing is checked.
    const follow = input.productCategory !== undefined && lookups.followProductCategory !== false;
    const removedProductCategories = await dropUnusedProductCategories(tx, input, follow);
    // A revision starts from the version it revises: its lines count as already on the quotation.
    const lines = await prepareQuotationLines(tx, revision?.revisionOfId ?? null, input, verified, follow ? { before: [] } : undefined);
    input.lineItems = lines.items;
    assertLumpSumWithinTotal(input.lineItems, input.lumpSumDiscount);
    // Discount policy (SAL-03): the saver's limits on line discounts, the lump sum and rates below MSP.
    // A revision starts from the version it revises and a new quotation from its opportunity: discounts already there
    // (given by someone who could) don't count against this saver.
    await assertDiscountPolicy(
        tx,
        'quotations',
        user,
        { lineItems: input.lineItems, lumpSumDiscount: input.lumpSumDiscount, exchangeRate: quotationLinePricing(input).exchangeRate },
        () => discountBaseline(tx, revision?.revisionOfId ?? null, input.opportunityId ?? null),
    );
    // GST: IGST or CGST + SGST by the quotation's address and the company's state (Summary Breakdown, CRM-111).
    const gstType = await quotationGstType(input);
    const computed = calculateLineItems(input.lineItems, { lumpSumDiscount: input.lumpSumDiscount, roundOff: input.roundOff, gstType });
    const inherited = await inheritedOpportunityAssignee(tx, input, user, verified);
    const assignedTo =
        (await assertAssigneeValid(tx, input.assignedTo, { activeUsernames: lookups.activeUsernames, actor: user, assignScope: lookups.assignScope, inherited: inherited ?? lookups.inheritedAssignee })) ??
        user.username;
    const links = await resolveLinks(tx, input, undefined, verified);
    // Every new quotation starts at Draft (the option an admin may have renamed, CRM-239), whatever was sent (Quote
    // Stage is set only by the stage rules, CRM-246). One on an opportunity that already has one is a revision: the
    // earlier ones move to Revised below (CRM-102).
    input.quoteStage = startingQuoteStage(await loadQuoteStageConfig(tx));
    const isRevision = revision ? true : links.opportunityId ? await opportunityHasQuotations(tx, links.opportunityId) : false;
    const row = await tx.quotation.create({
        data: {
            ...(await resolveAddressPlaces(tx, 'quotation', toQuotationData({ ...input, assignedTo }, links, computed.totals, gstType))),
            // The Product Category picked on the form (CRM-206 / CRM-253); otherwise the opportunity's.
            ...(input.productCategory !== undefined
                ? { productCategoryJson: stringifyStringArray(input.productCategory) }
                : await opportunityCategories(tx, links, undefined, verified)),
            ...(await organizationGst(tx, links, undefined)),
            ...(revision ? { revisionOfId: revision.revisionOfId, revisionRootId: revision.revisionRootId, revisionNumber: revision.revisionNumber } : {}),
            quotationCode,
            createdBy: user.username,
        },
    });
    await replaceLineItems(tx, row.id, computed, lines.knownProductIds, { isNew: true });
    const quotation = toQuotationDto(await tx.quotation.findUniqueOrThrow({ where: { id: row.id }, include }));
    // The stage changes a new quotation sets off are built-in workflow rules (CRM-642): an admin may turn each off,
    // narrow it with conditions on the quotation, or change its stage.
    const rules = { record: () => ({ ...quotation }) };
    let opportunityAdvanced = false;
    const advance = links.opportunityId ? await inSaveRule(tx, 'quotation.advanceOpportunity', rules) : null;
    if (advance && links.opportunityId) {
        const stage = typeof advance.settings.stage === 'string' ? advance.settings.stage : QUOTE_SALES_STAGE;
        opportunityAdvanced = await advanceOpportunityStage(tx, links.opportunityId, user, stage);
        if (opportunityAdvanced) await advance.log(tx, quotation, `Opportunity moved to ${stage}`, user);
    }
    // …and the earlier quotations move to "Revised" (after the opportunity lock, the order an opportunity edit takes).
    let revised = 0;
    const revise = isRevision ? await inSaveRule(tx, 'quotation.reviseEarlier', rules) : null;
    if (revise) {
        if (links.opportunityId) revised = await reviseEarlierQuotations(tx, links.opportunityId, row.id, quotationCode, user);
        // A revised quotation without an opportunity moves on its own.
        else if (revision) revised = await markQuotationRevised(tx, revision.revisionOfId, quotationCode, user);
        if (revised > 0) await revise.log(tx, quotation, `${revised} earlier quotation${revised === 1 ? '' : 's'} moved to Revised`, user);
    }

    await auditService.record(tx, { entityType: 'Quotation', entityId: row.id, action: 'CREATE', changedBy: user.username, changes: quotation });
    return { quotation: removedProductCategories.length > 0 ? { ...quotation, removedProductCategories } : quotation, opportunityAdvanced, revised };
}

export const quotationService = {
    /**
     * List rows (the shape `list` returns) for the given ids, in no particular order and regardless of row-level
     * access: global search shows every matching record to every user.
     */
    async listByIds(ids: string[]): Promise<QuotationDto[]> {
        if (ids.length === 0) return [];
        const rows = await prisma.quotation.findMany({ where: { id: { in: ids }, isDeleted: false }, include });
        return rows.map(toQuotationDto);
    },

    /** Lean rows (`QuotationListDto`, no line items) unless `withLineItems=true` asks for full ones. */
    async list(query: unknown, user: AuthUser): Promise<PaginatedResult<QuotationDto | QuotationListDto>> {
        const page = parsePagination(query, QUOTATION_SORT_FIELDS);
        const filters = quotationListQuerySchema.parse(query ?? {});

        const where: Prisma.QuotationWhereInput = { isDeleted: false, AND: [buildAccessScopeWhere(user, 'assignedTo', 'quotations', 'view')] };
        if (filters.quoteStage?.length) where.quoteStage = { in: filters.quoteStage };
        if (filters.opportunityId) where.opportunityId = filters.opportunityId;
        if (filters.organizationId) where.organizationId = filters.organizationId;
        if (filters.contactId) where.contactId = filters.contactId;
        if (filters.productId) where.lineItems = { some: { productId: filters.productId } };
        if (filters.assignedTo) where.assignedTo = filters.assignedTo;
        if (filters.mine) where.assignedTo = user.username;
        if (filters.createdWithinDays) where.createdAt = { gte: daysAgo(filters.createdWithinDays) };
        if (page.search) {
            const code = codeSearchPrefix(page.search, 'QT');
            if (code) where.OR = [{ quotationCode: { startsWith: code } }];
            else where.OR = [
                { quotationCode: { contains: page.search } },
                { organizationName: { contains: page.search } },
                { contact: { contains: page.search } },
            ];
        }

        const window = { where, orderBy: [page.orderBy, { id: 'asc' as const }], skip: page.skip, take: page.take };
        const [total, data] = await Promise.all([
            prisma.quotation.count({ where }),
            filters.withLineItems
                ? prisma.quotation.findMany({ ...window, include }).then((rows) => rows.map(toQuotationDto))
                : prisma.quotation.findMany({ ...window, include: quotationListInclude }).then((rows) => rows.map(toQuotationListDto)),
        ]);
        return { data, total, page: page.page, limit: page.limit };
    },

    async getById(id: string, user: AuthUser): Promise<QuotationDto> {
        const row = await prisma.quotation.findFirst({ where: { id, isDeleted: false }, include });
        if (!row) throw notFound();
        assertRecordAccess(user, row, 'quotations', 'view');
        await recentViewsService.record(user.id, 'quotations', id);
        return toQuotationDto(row);
    },

    async create(body: unknown, user: AuthUser): Promise<QuotationDto> {
        const input = quotationInputSchema.parse(body);
        if (input.opportunityId) {
            // Create Quote is an action on the opportunity (it moves its stage): Edit on that opportunity (CRM-489).
            const opportunity = await prisma.opportunity.findFirst({ where: { id: input.opportunityId, isDeleted: false }, select: { assignedTo: true, createdBy: true } });
            if (opportunity) assertRecordAccess(user, opportunity, 'opportunities', 'edit');
            // Create Quote needs a complete opportunity: address, a line item, its required fields (CRM-279).
            await assertOpportunityQuoteReady(input.opportunityId);
        }
        const fieldConfig = await loadModuleFieldConfig('quotations');
        input.customFields = checkModulePayload(fieldConfig, asPayload(body), input.customFields, { notApplicableKeys: QUOTATION_FORM_SERVER_SET_FIELDS, clearInto: input });
        assertNotInPast(quotationPastChecks(input));
        await applyQuotationCurrency(input, { linesWritten: true });
        assertTotalsMatch(asRecord(body), calculateLineItems(input.lineItems, { lumpSumDiscount: input.lumpSumDiscount, roundOff: input.roundOff, gstType: await quotationGstType(input) }).totals);
        const followProductCategory = followsProductCategory(fieldConfig);

        const { quotation, opportunityAdvanced } = await runInTransaction((tx) => createQuotationRecord(tx, input, user, { followProductCategory }));
        await Promise.all([
            cacheService.invalidateEntityCaches('quotations'),
            ...(opportunityAdvanced ? [cacheService.invalidateEntityCaches('opportunities')] : []),
        ]);
        return quotation;
    },

    /** Partial update; totals sent in the patch must match the (possibly new) line items. */
    async update(id: string, patch: Record<string, unknown>, user: AuthUser): Promise<QuotationDto> {
        const fieldConfig = await loadModuleFieldConfig('quotations');
        const updated = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'quotation', [id]);
            const existing = await tx.quotation.findFirst({ where: { id, isDeleted: false }, include });
            if (!existing) throw notFound();
            assertRecordAccess(user, existing, 'quotations', 'edit');
            await assertNotAwaitingApproval(tx, 'quotations', [id]);

            const before = toQuotationDto(existing);
            // An older version stays as it was sent (CRM-237): only its owner may change.
            if (await quotationSuperseded(tx, existing)) assertOnlyOwnerChanged(before, patch);
            const merged: Record<string, unknown> = mergePatch(before, patch);
            const input = quotationInputSchema.parse(merged);
            // Quote Stage is set only by the stage rules (CRM-246): an edit keeps the stored stage, whatever it sends.
            input.quoteStage = existing.quoteStage;
            input.customFields = checkModulePayload(fieldConfig, merged, input.customFields, {
                submittedKeys: new Set(Object.keys(patch)),
                previousCustomFields: before.customFields,
                notApplicableKeys: QUOTATION_FORM_SERVER_SET_FIELDS,
                clearInto: input,
            });
            assertNotInPast(quotationPastChecks(input, before));
            // A new currency converts and re-prices the lines on the form: they are written again with it (CRM-291).
            const linesWritten = 'lineItems' in patch || input.currency !== before.currency;
            await applyQuotationCurrency(input, { linesWritten, previousCurrency: before.currency });
            const gstType = await quotationGstType(input);
            const options = { lumpSumDiscount: input.lumpSumDiscount, roundOff: input.roundOff, gstType };
            assertTotalsMatch(patch, calculateLineItems(input.lineItems, options).totals);
            // The lines follow the Product Category (CRM-253), as on an opportunity: a selected category without a line
            // goes when the edit sends the lines (CRM-191), and the lines must fit the categories (CRM-173).
            const followCategory = followsProductCategory(fieldConfig);
            const removedProductCategories = linesWritten ? await dropUnusedProductCategories(tx, input, followCategory) : [];
            const categoryRule = followCategory ? { before: before.productCategory } : undefined;
            const lines = linesWritten ? await prepareQuotationLines(tx, id, input, {}, categoryRule) : null;
            if (lines) input.lineItems = lines.items;
            // Product Category changed without the lines: the saved lines must still fit it.
            else if (categoryRule && 'productCategory' in patch) {
                const saved = await tx.quotationLineItem.findMany({ where: { quotationId: id }, select: { productId: true } });
                await assertLineItemsInCategories(tx, input.lineItems, { selected: input.productCategory ?? [], before: categoryRule.before }, linkedProductIds(saved));
            }
            if (lines || 'lumpSumDiscount' in patch) {
                assertLumpSumWithinTotal(input.lineItems, input.lumpSumDiscount);
                // Discount policy (SAL-03): only what this edit raised counts against the saver's limits.
                await assertDiscountPolicy(
                    tx,
                    'quotations',
                    user,
                    { lineItems: input.lineItems, lumpSumDiscount: input.lumpSumDiscount, exchangeRate: quotationLinePricing(input).exchangeRate },
                    { lineItems: before.lineItems, lumpSumDiscount: before.lumpSumDiscount, exchangeRate: quotationLinePricing({ currency: before.currency, exchangeRate: before.exchangeRate ?? undefined }).exchangeRate },
                );
            }
            const computed = calculateLineItems(input.lineItems, options);

            const links = await resolveLinks(tx, input, existing);
            const assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { previous: existing.assignedTo, actor: user })) ?? existing.assignedTo;
            await tx.quotation.update({
                where: { id },
                data: {
                    ...(await resolveAddressPlaces(tx, 'quotation', toQuotationData({ ...input, assignedTo }, links, computed.totals, gstType))),
                    // The form's Product Category (CRM-253); an edit that doesn't send it re-copies on a new opportunity.
                    ...('productCategory' in patch || removedProductCategories.length > 0
                        ? { productCategoryJson: stringifyStringArray(input.productCategory ?? []) }
                        : await opportunityCategories(tx, links, existing)),
                    ...(await organizationGst(tx, links, existing)),
                    updatedBy: user.username,
                },
            });
            if (lines) await replaceLineItems(tx, id, computed, lines.knownProductIds);

            const after = toQuotationDto(await tx.quotation.findUniqueOrThrow({ where: { id }, include }));
            const changes = diffRecords(before, after);
            if (Object.keys(changes).length > 0) {
                await auditService.record(tx, { entityType: 'Quotation', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
            }
            return removedProductCategories.length > 0 ? { ...after, removedProductCategories } : after;
        });

        await cacheService.invalidateEntityCaches('quotations');
        return updated;
    },

    async remove(id: string, user: AuthUser): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'quotation', [id]);
            const existing = await tx.quotation.findFirst({ where: { id, isDeleted: false }, select: OWNER_SELECT });
            if (!existing) throw notFound();
            assertRecordAccess(user, existing, 'quotations', 'delete');
            await assertNotAwaitingApproval(tx, 'quotations', [id]);
            await tx.quotation.update({ where: { id }, data: softDeleteData(user) });
            await auditService.record(tx, { entityType: 'Quotation', entityId: id, action: 'DELETE', changedBy: user.username });
        });
        await cacheService.invalidateEntityCaches('quotations');
    },

    /**
     * Restore from Admin › Audit Log: brings back a deleted quotation.
     * Writes a RESTORE entry pointing at the DELETE it reverses (`revertsId`).
     */
    async restore(id: string, user: AuthUser, revertsId?: string): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'quotation', [id]);
            assertDeletedRow(await tx.quotation.findUnique({ where: { id }, select: { isDeleted: true } }), 'Quotation');
            await tx.quotation.update({ where: { id }, data: restoreData(user) });
            await auditService.record(tx, { entityType: 'Quotation', entityId: id, action: 'RESTORE', changedBy: user.username, revertsId });
        });
        await cacheService.invalidateEntityCaches('quotations');
    },

    async bulkRemove(ids: string[], user: AuthUser): Promise<BulkDeleteResult> {
        const result = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'quotation', ids);
            const live = await tx.quotation.findMany({ where: { id: { in: ids }, isDeleted: false }, select: { id: true, ...OWNER_SELECT } });
            for (const row of live) assertRecordAccess(user, row, 'quotations', 'delete');
            await assertNotAwaitingApproval(tx, 'quotations', live.map((row) => row.id));
            const liveIds = live.map((row) => row.id);
            if (liveIds.length > 0) {
                await tx.quotation.updateMany({ where: { id: { in: liveIds } }, data: softDeleteData(user) });
                await auditService.recordMany(
                    tx,
                    liveIds.map((entityId) => ({ entityType: 'Quotation' as const, entityId, action: 'DELETE' as const, changedBy: user.username })),
                );
            }
            return { deleted: liveIds.length, ids: liveIds, notFound: ids.filter((id) => !liveIds.includes(id)) };
        });

        if (result.deleted > 0) await cacheService.invalidateEntityCaches('quotations');
        return result;
    },
};

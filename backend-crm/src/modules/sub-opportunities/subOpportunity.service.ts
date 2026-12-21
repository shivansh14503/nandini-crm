import { StatusCodes } from 'http-status-codes';
import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { PaginatedResult } from '../../utils/apiResponse.js';
import { HttpError } from '../../utils/httpError.js';
import { fromOptionalDateOnly } from '../../utils/mappers.js';
import { parsePagination } from '../../utils/pagination.js';
import { generateSubOpportunityCode } from '../document-series/documentSeries.service.js';
import { enforceDuplicateRules } from '../duplicates/duplicate.engine.js';
import { assertRecordAccess, buildAccessScopeWhere, canAccessRecord } from '../shared/accessControl.js';
import { ackChanges } from '../shared/duplicateAudit.js';
import { lineItemAmounts } from '../shared/lineItemMath.js';
import { assertActionApproved, assertNotAwaitingApproval } from '../approvals/approval.lock.js';
import { lockRecords, runInTransaction } from '../shared/transactions.js';
import { opportunityInclude } from '../opportunities/opportunity.service.js';
import { toOpportunityDto } from '../opportunities/opportunity.mapper.js';
import {
    billingSummary,
    billsRestOfParent,
    buildSubLines,
    CLOSED_WON,
    IN_PROCESS,
    isBillableStage,
    lineBilling,
    overParentMessage,
    subOpportunityTotals,
    toSubOpportunityStatus,
    type LineBilling,
    type RequestedLine,
} from './subOpportunity.billing.js';
import { closeParentWhenFullyBilled, type ParentClosedWon } from './subOpportunity.closeParent.js';
import { asRequested, computedData, computeSubOpportunity, loadBillingParent, loadSiblings, writeSubLines } from './subOpportunity.core.js';
import {
    detailsOf,
    parseFrozenDetails,
    toSubOpportunityDto,
    toSubOpportunityListDto,
    type OpportunityBillingDto,
    type ParentSummaryRow,
    type SubOpportunityDto,
    type SubOpportunityListDto,
    type SubOpportunityPreviewDto,
} from './subOpportunity.mapper.js';
import {
    SUB_OPPORTUNITY_SORT_FIELDS,
    subOpportunityCreateSchema,
    subOpportunityCloseWonSchema,
    subOpportunityListQuerySchema,
    subOpportunityPreviewSchema,
    subOpportunityUpdateSchema,
} from './subOpportunity.validator.js';

/**
 * Sub-opportunities (CRM-472, plan CRM-389): invoices raised against part of an opportunity's line items. Access is the
 * role's own Sub-opportunities permissions (CRM-639), at the parent's owner and creator (a sub-opportunity has no owner of
 * its own), so Own / Group look at the parent; the parent's details are shown, never
 * edited; only the lines (trimmed), Invoice No and Invoice Date are the user's, and only while In Process. Status:
 * In Process → Closed Won (invoice raised); never deleted (CRM-618) or cancelled (CRM-624).
 */

const notFound = () => HttpError.notFound('Sub-opportunity not found');
const parentNotFound = () => HttpError.notFound('Opportunity not found');

export const PARENT_SUMMARY_SELECT = { id: true, opportunityCode: true, organizationName: true, organizationId: true, assignedTo: true, createdBy: true, isDeleted: true } as const;
const SUB_INCLUDE = { lineItems: { orderBy: { sortOrder: 'asc' as const } } } as const;

export const NOT_BILLABLE = 'NOT_BILLABLE';
export const NOT_IN_PROCESS = 'NOT_IN_PROCESS';

export const billedInFullMessage = 'This opportunity is billed in full with its own Invoice No, so it has no sub-opportunities.';
export const stageNotBillableMessage = 'Sub-opportunities can be made only while the opportunity is at Sales Stage PO or Advance Received.';
export const nothingLeftMessage = 'Everything on this opportunity is already billed.';
const notInProcessMessage = (status: string) => `This sub-opportunity is ${status}, so it can't be changed.`;

type ParentRow = Prisma.OpportunityGetPayload<{ include: typeof opportunityInclude }>;

async function loadParent(tx: TransactionClient | typeof prisma, opportunityId: string): Promise<ParentRow> {
    const parent = await tx.opportunity.findFirst({ where: { id: opportunityId, isDeleted: false }, include: opportunityInclude });
    if (!parent) throw parentNotFound();
    return parent;
}

/** Why no sub-opportunity can be made now ('' when one can). */
function whyNotBillable(parent: ParentRow, leftOnAnyLine: boolean): string {
    if ((parent.invoiceNo ?? '').trim() !== '') return billedInFullMessage;
    if (!isBillableStage(parent.salesStage)) return stageNotBillableMessage;
    if (!leftOnAnyLine) return nothingLeftMessage;
    return '';
}

/** An In Process one's own fields a request may set: Invoice No / Date ('' or null clears them). */
function invoiceFields(body: Record<string, unknown>, input: { invoiceNo?: string; invoiceDate?: string }) {
    return {
        ...('invoiceNo' in body ? { invoiceNo: input.invoiceNo ?? null } : {}),
        ...('invoiceDate' in body ? { invoiceDate: fromOptionalDateOnly(input.invoiceDate) } : {}),
    };
}

/** The record with the parent's details: live while In Process (or cancelled before Closed Won), frozen once Closed Won. */
async function toDto(tx: TransactionClient | typeof prisma, id: string): Promise<SubOpportunityDto> {
    const row = await tx.subOpportunity.findUniqueOrThrow({ where: { id }, include: SUB_INCLUDE });
    const parent = await tx.opportunity.findUniqueOrThrow({ where: { id: row.opportunityId }, include: opportunityInclude });
    const details = parseFrozenDetails(row.frozenDetailsJson) ?? detailsOf(toOpportunityDto(parent));
    return toSubOpportunityDto(row, parent, details);
}

/** Audit snapshot of a sub-opportunity (its own fields and lines; the parent's details are on the parent's trail). */
function auditSnapshot(dto: SubOpportunityDto) {
    const { details: _details, ...own } = dto;
    return own;
}

/** Loads a sub-opportunity for a write, with its parent locked and the caller's Sub-opportunities Edit checked on it. */
async function loadForWrite(tx: TransactionClient, id: string, user: AuthUser) {
    const found = await tx.subOpportunity.findFirst({ where: { id, isDeleted: false }, select: { opportunityId: true } });
    if (!found) throw notFound();
    // The parent's lock serialises every write that bills its lines (other sub-opportunities, the parent's own save).
    await lockRecords(tx, 'opportunity', [found.opportunityId]);
    const row = await tx.subOpportunity.findFirst({ where: { id, isDeleted: false }, include: SUB_INCLUDE });
    if (!row) throw notFound();
    const parent = await loadParent(tx, row.opportunityId);
    assertRecordAccess(user, parent, 'sub-opportunities', 'edit');
    return { row, parent };
}

function assertInProcess(status: string): void {
    const current = toSubOpportunityStatus(status);
    if (current !== IN_PROCESS) throw new HttpError(notInProcessMessage(current), StatusCodes.CONFLICT, { code: NOT_IN_PROCESS });
}

export const subOpportunityService = {
    /**
     * GET /opportunities/:id/billing: the parent's Billing summary, its sub-opportunities and whether one can be made. The
     * summary is the opportunity's; its sub-opportunities are listed only to a role that may open them (CRM-639).
     */
    async billing(opportunityId: string, user: AuthUser): Promise<OpportunityBillingDto> {
        const parent = await loadParent(prisma, opportunityId);
        assertRecordAccess(user, parent, 'opportunities', 'view');
        const subs = canAccessRecord(user, parent, 'sub-opportunities', 'view')
            ? await prisma.subOpportunity.findMany({ where: { opportunityId, isDeleted: false }, orderBy: { sequence: 'desc' } })
            : [];
        const siblings = await loadSiblings(prisma, opportunityId);
        const billingParent = await loadBillingParent(prisma, parent);
        const summary = billingSummary({ grandTotal: billingParent.grandTotal, invoiceNo: parent.invoiceNo ?? '', lines: billingParent.lines }, siblings);
        const reason = whyNotBillable(parent, summary.lines.some((line) => line.left > 0));
        return { ...summary, canCreate: reason === '', reason, subOpportunities: subs.map((row) => toSubOpportunityListDto(row, parent)) };
    },

    /**
     * POST /opportunities/:id/sub-opportunities/preview: the parent's lines with what is left of each, and what a
     * sub-opportunity billing the lines sent comes to (lines, Summary Breakdown, what a save would refuse). Nothing is
     * saved or locked: the save checks everything again.
     */
    async preview(opportunityId: string, body: unknown, user: AuthUser): Promise<SubOpportunityPreviewDto> {
        const input = subOpportunityPreviewSchema.parse(body ?? {});
        const parent = await loadParent(prisma, opportunityId);
        // The editor's preview, for making or editing one: Sub-opportunities Edit on this parent.
        assertRecordAccess(user, parent, 'sub-opportunities', 'edit');
        const billingParent = await loadBillingParent(prisma, parent);
        const siblings = await loadSiblings(prisma, opportunityId, input.subOpportunityId);
        const billing = lineBilling(billingParent.lines, siblings);
        const { lines, issues } = buildSubLines(billingParent.lines, billing, input.lineItems);
        const { totals, overBy } = subOpportunityTotals(lines, billingParent, siblings, billsRestOfParent(billing, lines));
        return {
            parentLines: billingParent.lines.map((line) => {
                const left = billing.get(line.id) as LineBilling;
                return { ...line, billBy: left.billBy, ordered: left.ordered, billed: left.billed, left: left.left, serialsLeft: left.serialsLeft };
            }),
            lineItems: lines.map((line) => ({ ...line, productId: line.productId ?? '', ...lineItemAmounts(line) })),
            ...totals,
            gstType: billingParent.gstType,
            roundOff: billingParent.roundOff,
            issues: overBy > 0 ? [...issues, { path: ['lineItems'], message: overParentMessage(overBy) }] : issues,
        };
    },

    /**
     * POST /opportunities/:id/sub-opportunities: an In Process one billing the lines sent (every line still left, at what
     * is left, when none are sent). 409 NOT_BILLABLE when the parent is billed in full, not at a billable stage, or fully billed.
     */
    async create(opportunityId: string, body: unknown, user: AuthUser): Promise<SubOpportunityDto> {
        const input = subOpportunityCreateSchema.parse(body ?? {});
        const id = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'opportunity', [opportunityId]);
            const parent = await loadParent(tx, opportunityId);
            // Create (the route) and Sub-opportunities Edit on this parent: the new one opens In Process for editing (CRM-639).
            assertRecordAccess(user, parent, 'sub-opportunities', 'edit');
            const billingParent = await loadBillingParent(tx, parent);
            const siblings = await loadSiblings(tx, opportunityId);
            const billing = lineBilling(billingParent.lines, siblings);
            const reason = whyNotBillable(parent, [...billing.values()].some((line) => line.left > 0));
            if (reason) throw new HttpError(reason, StatusCodes.CONFLICT, { code: NOT_BILLABLE });

            const requested: RequestedLine[] =
                input.lineItems ??
                billingParent.lines.flatMap((line): RequestedLine[] => {
                    const left = billing.get(line.id);
                    if (!left || left.left <= 0) return [];
                    return [left.billBy === 'amount' ? { parentLineItemId: line.id, amount: left.left } : { parentLineItemId: line.id, quantity: left.left }];
                });
            const computed = await computeSubOpportunity(tx, billingParent, siblings, requested);
            // Duplicate rules (CRM-477): an Invoice No is used once across opportunities and sub-opportunities.
            const { acknowledged } = await enforceDuplicateRules(tx, { module: 'sub-opportunities', trigger: 'create', values: { invoiceNo: input.invoiceNo } }, user);
            const last = await tx.subOpportunity.findFirst({ where: { opportunityId }, orderBy: { sequence: 'desc' }, select: { sequence: true } });
            const sequence = (last?.sequence ?? 0) + 1;
            const row = await tx.subOpportunity.create({
                data: {
                    subOpportunityCode: await generateSubOpportunityCode(tx, parent.opportunityCode, sequence),
                    opportunityId,
                    sequence,
                    status: IN_PROCESS,
                    invoiceNo: input.invoiceNo ?? null,
                    invoiceDate: fromOptionalDateOnly(input.invoiceDate),
                    roundOff: billingParent.roundOff,
                    gstType: billingParent.gstType,
                    ...computedData(computed),
                    createdBy: user.username,
                },
            });
            await writeSubLines(tx, row.id, computed.lines, { isNew: true });
            const dto = await toDto(tx, row.id);
            await auditService.record(tx, { entityType: 'SubOpportunity', entityId: row.id, action: 'CREATE', changedBy: user.username, changes: { ...auditSnapshot(dto), ...ackChanges(acknowledged) } });
            await auditService.record(tx, {
                entityType: 'Opportunity',
                entityId: opportunityId,
                action: 'UPDATE',
                changedBy: user.username,
                changes: { subOpportunity: { from: null, to: row.subOpportunityCode } },
            });
            return row.id;
        });
        await cacheService.invalidateEntityCaches('opportunities');
        return toDto(prisma, id);
    },

    /** GET /sub-opportunities: the list, at the role's Sub-opportunities View (on the parent's owner and creator). */
    async list(query: unknown, user: AuthUser): Promise<PaginatedResult<SubOpportunityListDto>> {
        const page = parsePagination(query, SUB_OPPORTUNITY_SORT_FIELDS);
        const filters = subOpportunityListQuerySchema.parse(query ?? {});
        const where: Prisma.SubOpportunityWhereInput = { isDeleted: false, AND: [{ opportunity: { isDeleted: false, AND: [buildAccessScopeWhere(user, 'assignedTo', 'sub-opportunities', 'list')] } }] };
        if (filters.status?.length) where.status = { in: filters.status };
        if (filters.opportunityId) where.opportunityId = filters.opportunityId;
        if (page.search) {
            where.OR = [
                { subOpportunityCode: { contains: page.search } },
                { invoiceNo: { contains: page.search } },
                { opportunity: { opportunityCode: { contains: page.search } } },
                { opportunity: { organizationName: { contains: page.search } } },
            ];
        }
        const [total, rows] = await Promise.all([
            prisma.subOpportunity.count({ where }),
            prisma.subOpportunity.findMany({
                where,
                orderBy: [page.orderBy, { id: 'asc' as const }],
                skip: page.skip,
                take: page.take,
                include: { opportunity: { select: PARENT_SUMMARY_SELECT } },
            }),
        ]);
        return { data: rows.map((row) => toSubOpportunityListDto(row, row.opportunity as ParentSummaryRow)), total, page: page.page, limit: page.limit };
    },

    async getById(id: string, user: AuthUser): Promise<SubOpportunityDto> {
        const row = await prisma.subOpportunity.findFirst({ where: { id, isDeleted: false }, select: { opportunityId: true } });
        if (!row) throw notFound();
        const parent = await prisma.opportunity.findFirst({ where: { id: row.opportunityId, isDeleted: false }, select: PARENT_SUMMARY_SELECT });
        if (!parent) throw notFound();
        assertRecordAccess(user, parent, 'sub-opportunities', 'view');
        return toDto(prisma, id);
    },

    /**
     * The record as `getById` returns it, plus its parent's organization and contact ids at the top level, where
     * workflow conditions and merge fields reach related records by id (CRM-640). The ids follow the details shown
     * (frozen once Closed Won).
     */
    async getForRules(id: string, user: AuthUser): Promise<SubOpportunityDto & { organizationId: string; contactId: string }> {
        const dto = await subOpportunityService.getById(id, user);
        return { ...dto, organizationId: dto.details?.organizationId ?? '', contactId: dto.details?.contactId ?? '' };
    },

    /** PATCH /sub-opportunities/:id (In Process only): its lines, Invoice No and Invoice Date. */
    async update(id: string, body: Record<string, unknown>, user: AuthUser): Promise<SubOpportunityDto> {
        const input = subOpportunityUpdateSchema.parse(body ?? {});
        await runInTransaction(async (tx) => {
            const { row, parent } = await loadForWrite(tx, id, user);
            assertInProcess(row.status);
            await assertNotAwaitingApproval(tx, 'sub-opportunities', [id]);
            const before = await toDto(tx, id);
            const billingParent = await loadBillingParent(tx, parent);
            const requested = input.lineItems ?? asRequested(row.lineItems);
            const computed = await computeSubOpportunity(tx, billingParent, await loadSiblings(tx, parent.id, id), requested);
            const invoice = invoiceFields(body, input);
            const { acknowledged } =
                'invoiceNo' in invoice
                    ? await enforceDuplicateRules(tx, { module: 'sub-opportunities', trigger: 'update', recordId: id, values: { invoiceNo: invoice.invoiceNo }, previous: { invoiceNo: row.invoiceNo } }, user)
                    : { acknowledged: [] };
            await tx.subOpportunity.update({
                where: { id },
                data: {
                    ...computedData(computed),
                    roundOff: billingParent.roundOff,
                    gstType: billingParent.gstType,
                    ...invoice,
                    updatedBy: user.username,
                },
            });
            await writeSubLines(tx, id, computed.lines);
            const changes = { ...diffRecords(auditSnapshot(before), auditSnapshot(await toDto(tx, id))), ...ackChanges(acknowledged) };
            if (Object.keys(changes).length > 0) await auditService.record(tx, { entityType: 'SubOpportunity', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
        });
        await cacheService.invalidateEntityCaches('opportunities');
        return toDto(prisma, id);
    },

    /**
     * POST /sub-opportunities/:id/close-won: In Process → Closed Won (its invoice is raised). Needs Invoice No and Invoice
     * Date (sent, or already saved). The lines and totals are worked out once more against the parent as it is now, and
     * the parent's details are frozen as they are. Once that leaves nothing of the parent to bill, the built-in rule
     * `subOpportunity.closeParentWhenBilled` moves the parent to Closed Won (CRM-661): `parentClosedWon` says how it went.
     */
    async markClosedWon(id: string, body: Record<string, unknown>, user: AuthUser): Promise<SubOpportunityDto & { parentClosedWon?: ParentClosedWon }> {
        const input = subOpportunityCloseWonSchema.parse(body ?? {});
        // Not approved: closed as won only once it is, when its approval process holds that (CRM-653).
        await assertActionApproved('sub-opportunities', id, 'closedWon');
        await runInTransaction(async (tx) => {
            const { row, parent } = await loadForWrite(tx, id, user);
            assertInProcess(row.status);
            await assertNotAwaitingApproval(tx, 'sub-opportunities', [id]);
            const before = await toDto(tx, id);
            const invoiceNo = 'invoiceNo' in body ? input.invoiceNo : (row.invoiceNo ?? undefined);
            const invoiceDate = 'invoiceDate' in body ? input.invoiceDate : before.invoiceDate || undefined;
            const issues = [
                ...(invoiceNo ? [] : [{ path: ['invoiceNo'], message: 'Invoice No is required to mark it as Closed Won.' }]),
                ...(invoiceDate ? [] : [{ path: ['invoiceDate'], message: 'Invoice Date is required to mark it as Closed Won.' }]),
            ];
            if (issues.length > 0) throw HttpError.badRequest(issues[0].message, issues);
            const { acknowledged } = await enforceDuplicateRules(tx, { module: 'sub-opportunities', trigger: 'update', recordId: id, values: { invoiceNo }, previous: { invoiceNo: row.invoiceNo } }, user);
            const billingParent = await loadBillingParent(tx, parent);
            const computed = await computeSubOpportunity(tx, billingParent, await loadSiblings(tx, parent.id, id), asRequested(row.lineItems));
            await tx.subOpportunity.update({
                where: { id },
                data: {
                    ...computedData(computed),
                    roundOff: billingParent.roundOff,
                    gstType: billingParent.gstType,
                    status: CLOSED_WON,
                    invoiceNo: invoiceNo ?? null,
                    invoiceDate: fromOptionalDateOnly(invoiceDate),
                    closedWonAt: new Date(),
                    closedWonBy: user.username,
                    frozenDetailsJson: JSON.stringify(detailsOf(toOpportunityDto(parent))),
                    updatedBy: user.username,
                },
            });
            await writeSubLines(tx, id, computed.lines);
            const changes = { ...diffRecords(auditSnapshot(before), auditSnapshot(await toDto(tx, id))), ...ackChanges(acknowledged) };
            await auditService.record(tx, { entityType: 'SubOpportunity', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
        });
        await cacheService.invalidateEntityCaches('opportunities');
        const saved = await toDto(prisma, id);
        let parentClosedWon: ParentClosedWon | null = null;
        try {
            parentClosedWon = await closeParentWhenFullyBilled(saved, async () => ({ ...saved }), user);
        } catch (err) {
            // The sub-opportunity is Closed Won either way; the opportunity can still be moved by hand.
            logger.error({ subOpportunityId: id, err: (err as Error).message }, 'Moving the opportunity to Closed Won after its last sub-opportunity failed');
        }
        return parentClosedWon ? { ...saved, parentClosedWon } : saved;
    },
};

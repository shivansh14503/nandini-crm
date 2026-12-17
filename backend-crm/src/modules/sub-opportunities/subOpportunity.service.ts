import { StatusCodes } from 'http-status-codes';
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
import { assertRecordAccess, buildAccessScopeWhere } from '../shared/accessControl.js';
import { ackChanges } from '../shared/duplicateAudit.js';
import { lineItemAmounts } from '../shared/lineItemMath.js';
import { lockRecords, runInTransaction, softDeleteData } from '../shared/transactions.js';
import { opportunityInclude } from '../opportunities/opportunity.service.js';
import { toOpportunityDto } from '../opportunities/opportunity.mapper.js';
import {
    billingSummary,
    billsRestOfParent,
    buildSubLines,
    CANCELLED,
    DRAFT,
    INVOICED,
    isBillableStage,
    lineBilling,
    overParentMessage,
    subOpportunityTotals,
    toSubOpportunityStatus,
    type LineBilling,
    type RequestedLine,
} from './subOpportunity.billing.js';
import { asRequested, computedData, computeSubOpportunity, loadSiblings, toBillingParent, writeSubLines } from './subOpportunity.core.js';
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
    subOpportunityCancelSchema,
    subOpportunityCreateSchema,
    subOpportunityInvoiceSchema,
    subOpportunityListQuerySchema,
    subOpportunityPreviewSchema,
    subOpportunityUpdateSchema,
} from './subOpportunity.validator.js';

/**
 * Sub-opportunities (CRM-472, plan CRM-389): invoices raised against part of an opportunity's line items. Access follows
 * the parent (the Opportunities permissions and the parent's row-level access); the parent's details are shown, never
 * edited; only the lines (trimmed), Invoice No and Invoice Date are the user's, and only while Draft.
 */

const notFound = () => HttpError.notFound('Sub-opportunity not found');
const parentNotFound = () => HttpError.notFound('Opportunity not found');

export const PARENT_SUMMARY_SELECT = { id: true, opportunityCode: true, organizationName: true, organizationId: true, assignedTo: true, createdBy: true, isDeleted: true } as const;
const SUB_INCLUDE = { lineItems: { orderBy: { sortOrder: 'asc' as const } } } as const;

export const NOT_BILLABLE = 'NOT_BILLABLE';
export const NOT_DRAFT = 'NOT_DRAFT';

export const billedInFullMessage = 'This opportunity is billed in full with its own Invoice No, so it has no sub-opportunities.';
export const stageNotBillableMessage = 'Sub-opportunities can be made once the opportunity is at Sales Stage PO, Advance Received or Closed Won.';
export const nothingLeftMessage = 'Everything on this opportunity is already billed.';
const notDraftMessage = (status: string) => `This sub-opportunity is ${status}, so it can't be changed.`;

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

/** A Draft's own fields a request may set: Invoice No / Date ('' or null clears them). */
function invoiceFields(body: Record<string, unknown>, input: { invoiceNo?: string; invoiceDate?: string }) {
    return {
        ...('invoiceNo' in body ? { invoiceNo: input.invoiceNo ?? null } : {}),
        ...('invoiceDate' in body ? { invoiceDate: fromOptionalDateOnly(input.invoiceDate) } : {}),
    };
}

/** The record with the parent's details: live while Draft (or cancelled before being invoiced), frozen once invoiced. */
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

/** Loads a sub-opportunity for a write, with its parent locked and the caller's access to the parent checked. */
async function loadForWrite(tx: TransactionClient, id: string, user: AuthUser, action: 'edit' | 'delete') {
    const found = await tx.subOpportunity.findFirst({ where: { id, isDeleted: false }, select: { opportunityId: true } });
    if (!found) throw notFound();
    // The parent's lock serialises every write that bills its lines (other sub-opportunities, the parent's own save).
    await lockRecords(tx, 'opportunity', [found.opportunityId]);
    const row = await tx.subOpportunity.findFirst({ where: { id, isDeleted: false }, include: SUB_INCLUDE });
    if (!row) throw notFound();
    const parent = await loadParent(tx, row.opportunityId);
    assertRecordAccess(user, parent, 'opportunities', action);
    return { row, parent };
}

function assertDraft(status: string): void {
    const current = toSubOpportunityStatus(status);
    if (current !== DRAFT) throw new HttpError(notDraftMessage(current), StatusCodes.CONFLICT, { code: NOT_DRAFT });
}

export const subOpportunityService = {
    /** GET /opportunities/:id/billing: the parent's Billing summary, its sub-opportunities and whether one can be made. */
    async billing(opportunityId: string, user: AuthUser): Promise<OpportunityBillingDto> {
        const parent = await loadParent(prisma, opportunityId);
        assertRecordAccess(user, parent, 'opportunities', 'view');
        const subs = await prisma.subOpportunity.findMany({ where: { opportunityId, isDeleted: false }, orderBy: { sequence: 'desc' } });
        const siblings = await loadSiblings(prisma, opportunityId);
        const billingParent = toBillingParent(parent);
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
        assertRecordAccess(user, parent, 'opportunities', 'view');
        const billingParent = toBillingParent(parent);
        const siblings = await loadSiblings(prisma, opportunityId, input.subOpportunityId);
        const billing = lineBilling(billingParent.lines, siblings);
        const { lines, issues } = buildSubLines(billingParent.lines, billing, input.lineItems);
        const { totals, overBy } = subOpportunityTotals(lines, billingParent, siblings, billsRestOfParent(billing, lines));
        return {
            parentLines: billingParent.lines.map((line) => {
                const left = billing.get(line.id) as LineBilling;
                return { ...line, ordered: left.ordered, billed: left.billed, left: left.left, serialsLeft: left.serialsLeft };
            }),
            lineItems: lines.map((line) => ({ ...line, productId: line.productId ?? '', ...lineItemAmounts(line) })),
            ...totals,
            gstType: billingParent.gstType,
            roundOff: billingParent.roundOff,
            issues: overBy > 0 ? [...issues, { path: ['lineItems'], message: overParentMessage(overBy) }] : issues,
        };
    },

    /**
     * POST /opportunities/:id/sub-opportunities: a Draft billing the lines sent (every line still left, at what is left,
     * when none are sent). 409 NOT_BILLABLE when the parent is billed in full, not at a billable stage, or fully billed.
     */
    async create(opportunityId: string, body: unknown, user: AuthUser): Promise<SubOpportunityDto> {
        const input = subOpportunityCreateSchema.parse(body ?? {});
        const id = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'opportunity', [opportunityId]);
            const parent = await loadParent(tx, opportunityId);
            // Billing a part of the opportunity is an action on it: Edit on this opportunity (CRM-489).
            assertRecordAccess(user, parent, 'opportunities', 'edit');
            const billingParent = toBillingParent(parent);
            const siblings = await loadSiblings(tx, opportunityId);
            const billing = lineBilling(billingParent.lines, siblings);
            const reason = whyNotBillable(parent, [...billing.values()].some((line) => line.left > 0));
            if (reason) throw new HttpError(reason, StatusCodes.CONFLICT, { code: NOT_BILLABLE });

            const requested: RequestedLine[] =
                input.lineItems ??
                billingParent.lines.flatMap((line) => {
                    const left = billing.get(line.id)?.left ?? 0;
                    return left > 0 ? [{ parentLineItemId: line.id, quantity: left }] : [];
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
                    status: DRAFT,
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

    /** GET /sub-opportunities: the ones whose parent the user can see. */
    async list(query: unknown, user: AuthUser): Promise<PaginatedResult<SubOpportunityListDto>> {
        const page = parsePagination(query, SUB_OPPORTUNITY_SORT_FIELDS);
        const filters = subOpportunityListQuerySchema.parse(query ?? {});
        const where: Prisma.SubOpportunityWhereInput = { isDeleted: false, AND: [{ opportunity: { isDeleted: false, AND: [buildAccessScopeWhere(user, 'assignedTo', 'opportunities', 'view')] } }] };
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
        assertRecordAccess(user, parent, 'opportunities', 'view');
        return toDto(prisma, id);
    },

    /** PATCH /sub-opportunities/:id (Draft only): its lines, Invoice No and Invoice Date. */
    async update(id: string, body: Record<string, unknown>, user: AuthUser): Promise<SubOpportunityDto> {
        const input = subOpportunityUpdateSchema.parse(body ?? {});
        await runInTransaction(async (tx) => {
            const { row, parent } = await loadForWrite(tx, id, user, 'edit');
            assertDraft(row.status);
            const before = await toDto(tx, id);
            const billingParent = toBillingParent(parent);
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
     * POST /sub-opportunities/:id/invoice: Draft → Invoiced. Needs Invoice No and Invoice Date (sent, or already saved).
     * The lines and totals are worked out once more against the parent as it is now, and the parent's details are
     * frozen as they are printed.
     */
    async markInvoiced(id: string, body: Record<string, unknown>, user: AuthUser): Promise<SubOpportunityDto> {
        const input = subOpportunityInvoiceSchema.parse(body ?? {});
        await runInTransaction(async (tx) => {
            const { row, parent } = await loadForWrite(tx, id, user, 'edit');
            assertDraft(row.status);
            const before = await toDto(tx, id);
            const invoiceNo = 'invoiceNo' in body ? input.invoiceNo : (row.invoiceNo ?? undefined);
            const invoiceDate = 'invoiceDate' in body ? input.invoiceDate : before.invoiceDate || undefined;
            const issues = [
                ...(invoiceNo ? [] : [{ path: ['invoiceNo'], message: 'Invoice No is required to mark it as invoiced.' }]),
                ...(invoiceDate ? [] : [{ path: ['invoiceDate'], message: 'Invoice Date is required to mark it as invoiced.' }]),
            ];
            if (issues.length > 0) throw HttpError.badRequest(issues[0].message, issues);
            const { acknowledged } = await enforceDuplicateRules(tx, { module: 'sub-opportunities', trigger: 'update', recordId: id, values: { invoiceNo }, previous: { invoiceNo: row.invoiceNo } }, user);
            const billingParent = toBillingParent(parent);
            const computed = await computeSubOpportunity(tx, billingParent, await loadSiblings(tx, parent.id, id), asRequested(row.lineItems));
            await tx.subOpportunity.update({
                where: { id },
                data: {
                    ...computedData(computed),
                    roundOff: billingParent.roundOff,
                    gstType: billingParent.gstType,
                    status: INVOICED,
                    invoiceNo: invoiceNo ?? null,
                    invoiceDate: fromOptionalDateOnly(invoiceDate),
                    invoicedAt: new Date(),
                    invoicedBy: user.username,
                    frozenDetailsJson: JSON.stringify(detailsOf(toOpportunityDto(parent))),
                    updatedBy: user.username,
                },
            });
            await writeSubLines(tx, id, computed.lines);
            const changes = { ...diffRecords(auditSnapshot(before), auditSnapshot(await toDto(tx, id))), ...ackChanges(acknowledged) };
            await auditService.record(tx, { entityType: 'SubOpportunity', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
        });
        await cacheService.invalidateEntityCaches('opportunities');
        return toDto(prisma, id);
    },

    /** POST /sub-opportunities/:id/cancel: Invoiced → Cancelled, with a reason; its lines can be billed again. */
    async cancel(id: string, body: unknown, user: AuthUser): Promise<SubOpportunityDto> {
        const input = subOpportunityCancelSchema.parse(body ?? {});
        await runInTransaction(async (tx) => {
            const { row, parent } = await loadForWrite(tx, id, user, 'edit');
            const status = toSubOpportunityStatus(row.status);
            if (status !== INVOICED) {
                const message = status === DRAFT ? "A Draft isn't cancelled: delete it instead." : 'This sub-opportunity is already cancelled.';
                throw new HttpError(message, StatusCodes.CONFLICT, { code: NOT_DRAFT });
            }
            await tx.subOpportunity.update({
                where: { id },
                data: { status: CANCELLED, cancellationReason: input.cancellationReason, cancelledAt: new Date(), cancelledBy: user.username, updatedBy: user.username },
            });
            await auditService.record(tx, {
                entityType: 'SubOpportunity',
                entityId: id,
                action: 'UPDATE',
                changedBy: user.username,
                changes: { status: { from: INVOICED, to: CANCELLED }, cancellationReason: { from: null, to: input.cancellationReason } },
            });
            await auditService.record(tx, {
                entityType: 'Opportunity',
                entityId: parent.id,
                action: 'UPDATE',
                changedBy: user.username,
                changes: { subOpportunityCancelled: { from: null, to: row.subOpportunityCode } },
            });
        });
        await cacheService.invalidateEntityCaches('opportunities');
        return toDto(prisma, id);
    },

    /** DELETE /sub-opportunities/:id: a Draft only (soft delete; its lines are free again). */
    async remove(id: string, user: AuthUser): Promise<void> {
        await runInTransaction(async (tx) => {
            const { row } = await loadForWrite(tx, id, user, 'delete');
            const status = toSubOpportunityStatus(row.status);
            if (status !== DRAFT) {
                throw new HttpError(`This sub-opportunity is ${status}, so it can't be deleted.${status === INVOICED ? ' Cancel it instead.' : ''}`, StatusCodes.CONFLICT, {
                    code: NOT_DRAFT,
                });
            }
            await tx.subOpportunity.update({ where: { id }, data: softDeleteData(user) });
            await auditService.record(tx, { entityType: 'SubOpportunity', entityId: id, action: 'DELETE', changedBy: user.username });
        });
        await cacheService.invalidateEntityCaches('opportunities');
    },
};

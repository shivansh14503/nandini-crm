import { StatusCodes } from 'http-status-codes';
import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { PaginatedResult } from '../../utils/apiResponse.js';
import { HttpError } from '../../utils/httpError.js';
import { decimalToNumber, fromOptionalDateOnly } from '../../utils/mappers.js';
import { parsePagination } from '../../utils/pagination.js';
import { generateSubOpportunityCode } from '../document-series/documentSeries.service.js';
import { assertRecordAccess, buildAccessScopeWhere, canAccessRecord } from '../shared/accessControl.js';
import { lineItemAmounts } from '../shared/lineItemMath.js';
import { assertActionApproved, assertNotAwaitingApproval } from '../approvals/approval.lock.js';
import { assertDeletedRow, lockRecords, restoreData, runInTransaction, softDeleteData, type BulkDeleteResult } from '../shared/transactions.js';
import { opportunityInclude } from '../opportunities/opportunity.service.js';
import { CLOSED_LOST_STAGE } from '../opportunities/opportunity.validator.js';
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
import { dealHeldFromBilling } from './subOpportunity.dealApproval.js';
import { asRequested, computedData, computeSubOpportunity, loadBillingParent, loadSiblings, writeSubLines, type BillingParent } from './subOpportunity.core.js';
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
 * In Process → Closed Won (invoice raised). Deleting one (CRM-693, either status) moves it to the recycle bin and frees
 * what it billed on its opportunity; it comes back only while the opportunity can still take it (`restore`).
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

/** Why a deleted one can't come back to its opportunity ('' when it can, its lines aside). */
export function whyNotRestorable(parent: Pick<ParentRow, 'isDeleted' | 'opportunityCode' | 'invoiceNo' | 'salesStage'>): string {
    if (parent.isDeleted) return `Its opportunity ${parent.opportunityCode} is deleted. Restore the opportunity first.`;
    if ((parent.invoiceNo ?? '').trim() !== '') return billedInFullMessage;
    if (parent.salesStage.trim() === CLOSED_LOST_STAGE) return "Its opportunity is Closed Lost, so it can't have sub-opportunities.";
    return '';
}

export const pricesChangedMessage = "The opportunity's prices changed since this invoice was raised, so it can't be restored as it was.";

/** Whether the opportunity's lines still give a Closed Won one's Grand Total (its Round Off may differ by up to ₹1). */
export const sameInvoiceTotal = (now: number, invoiced: number): boolean => Math.abs(now - invoiced) <= 1;

/** The record with its parent's organization and contact ids at the top level (`getForRules`). */
const withLinkedIds = (dto: SubOpportunityDto) => ({ ...dto, organizationId: dto.details?.organizationId ?? '', contactId: dto.details?.contactId ?? '' });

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

/** Loads a sub-opportunity for a write, with its parent locked and the caller's Sub-opportunities `action` checked on it. */
async function loadForWrite(tx: TransactionClient, id: string, user: AuthUser, action: 'edit' | 'delete' = 'edit') {
    const found = await tx.subOpportunity.findFirst({ where: { id, isDeleted: false }, select: { opportunityId: true } });
    if (!found) throw notFound();
    // The parent's lock serialises every write that bills its lines (other sub-opportunities, the parent's own save).
    await lockRecords(tx, 'opportunity', [found.opportunityId]);
    const row = await tx.subOpportunity.findFirst({ where: { id, isDeleted: false }, include: SUB_INCLUDE });
    if (!row) throw notFound();
    const parent = await loadParent(tx, row.opportunityId);
    assertRecordAccess(user, parent, 'sub-opportunities', action);
    return { row, parent };
}

function assertInProcess(status: string): void {
    const current = toSubOpportunityStatus(status);
    if (current !== IN_PROCESS) throw new HttpError(notInProcessMessage(current), StatusCodes.CONFLICT, { code: NOT_IN_PROCESS });
}

/**
 * Creates an In Process sub-opportunity in the caller's transaction and returns its id: from the opportunity's Create
 * Sub-opportunity and from an import row (imports/builders/subOpportunities.ts). Bills the lines `pick` returns from what
 * is left of the parent's, or every line still left when it returns none.
 */
export async function createSubOpportunityRecord(
    tx: TransactionClient,
    opportunityId: string,
    input: { invoiceNo?: string; invoiceDate?: string },
    user: AuthUser,
    pick: (parent: BillingParent, billing: ReadonlyMap<string, LineBilling>) => readonly RequestedLine[] | undefined,
): Promise<string> {
    await lockRecords(tx, 'opportunity', [opportunityId]);
    const parent = await loadParent(tx, opportunityId);
    // Create (the route) and Sub-opportunities Edit on this parent: the new one opens In Process for editing (CRM-639).
    assertRecordAccess(user, parent, 'sub-opportunities', 'edit');
    const billingParent = await loadBillingParent(tx, parent);
    const siblings = await loadSiblings(tx, opportunityId);
    const billing = lineBilling(billingParent.lines, siblings);
    const reason = whyNotBillable(parent, [...billing.values()].some((line) => line.left > 0));
    if (reason) throw new HttpError(reason, StatusCodes.CONFLICT, { code: NOT_BILLABLE });

    const requested: readonly RequestedLine[] =
        pick(billingParent, billing) ??
        billingParent.lines.flatMap((line): RequestedLine[] => {
            const left = billing.get(line.id);
            if (!left || left.left <= 0) return [];
            return [left.billBy === 'amount' ? { parentLineItemId: line.id, amount: left.left } : { parentLineItemId: line.id, quantity: left.left }];
        });
    const computed = await computeSubOpportunity(tx, billingParent, siblings, requested);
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
    await auditService.record(tx, { entityType: 'SubOpportunity', entityId: row.id, action: 'CREATE', changedBy: user.username, changes: auditSnapshot(dto) });
    await noteOnParent(tx, opportunityId, { from: null, to: row.subOpportunityCode }, user);
    return row.id;
}

/** The opportunity's own trail says which sub-opportunity was made, deleted or restored. */
async function noteOnParent(tx: TransactionClient, opportunityId: string, subOpportunity: { from: string | null; to: string | null }, user: AuthUser): Promise<void> {
    await auditService.record(tx, { entityType: 'Opportunity', entityId: opportunityId, action: 'UPDATE', changedBy: user.username, changes: { subOpportunity } });
}

/** Moves one sub-opportunity to the recycle bin, with its DELETE entry and the note on its opportunity's trail. */
async function deleteOne(tx: TransactionClient, row: { id: string; opportunityId: string; subOpportunityCode: string }, user: AuthUser): Promise<void> {
    await tx.subOpportunity.update({ where: { id: row.id }, data: softDeleteData(user) });
    await auditService.record(tx, { entityType: 'SubOpportunity', entityId: row.id, action: 'DELETE', changedBy: user.username });
    await noteOnParent(tx, row.opportunityId, { from: row.subOpportunityCode, to: null }, user);
}

/** What Mark as Closed Won did besides saving the sub-opportunity. */
export interface ClosedWonResult extends SubOpportunityDto {
    /** It billed the last of its opportunity: how that one's move to Closed Won went. */
    parentClosedWon?: ParentClosedWon;
    /** Still In Process: its opportunity was sent for approval and has to be approved first. */
    parentSentForApproval?: true;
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
        const id = await runInTransaction((tx) => createSubOpportunityRecord(tx, opportunityId, input, user, () => input.lineItems));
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
        return withLinkedIds(await subOpportunityService.getById(id, user));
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
            const changes = diffRecords(auditSnapshot(before), auditSnapshot(await toDto(tx, id)));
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
     *
     * A parent that needs approval to be Closed Won needs it first (CRM-700, subOpportunity.dealApproval.ts): 409
     * APPROVAL_REQUIRED with the reasons. With `sendForApproval` the parent is sent instead, and this one stays In Process
     * with the Invoice No and Date sent (`parentSentForApproval`).
     */
    async markClosedWon(id: string, body: Record<string, unknown>, user: AuthUser): Promise<ClosedWonResult> {
        const input = subOpportunityCloseWonSchema.parse(body ?? {});
        // Not approved: closed as won only once it is, when its approval process holds that (CRM-653).
        await assertActionApproved('sub-opportunities', id, 'closedWon');
        const sent = await runInTransaction(async (tx) => {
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
            const invoice = { invoiceNo: invoiceNo ?? null, invoiceDate: fromOptionalDateOnly(invoiceDate) };
            const auditChanges = async () => {
                const changes = diffRecords(auditSnapshot(before), auditSnapshot(await toDto(tx, id)));
                if (Object.keys(changes).length > 0) await auditService.record(tx, { entityType: 'SubOpportunity', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
            };
            const held = await dealHeldFromBilling(tx, toOpportunityDto(parent), before, user, body?.sendForApproval === true);
            if (held) {
                await tx.subOpportunity.update({ where: { id }, data: { ...invoice, updatedBy: user.username } });
                await auditChanges();
                return held.send();
            }
            const billingParent = await loadBillingParent(tx, parent);
            const computed = await computeSubOpportunity(tx, billingParent, await loadSiblings(tx, parent.id, id), asRequested(row.lineItems));
            await tx.subOpportunity.update({
                where: { id },
                data: {
                    ...computedData(computed),
                    roundOff: billingParent.roundOff,
                    gstType: billingParent.gstType,
                    status: CLOSED_WON,
                    ...invoice,
                    closedWonAt: new Date(),
                    closedWonBy: user.username,
                    frozenDetailsJson: JSON.stringify(detailsOf(toOpportunityDto(parent))),
                    updatedBy: user.username,
                },
            });
            await writeSubLines(tx, id, computed.lines);
            await auditChanges();
            return null;
        });
        await cacheService.invalidateEntityCaches('opportunities');
        if (sent) {
            await sent.finish();
            // Decided at once (its steps found nobody to ask): approved, it goes on; rejected, the answer says so.
            return sent.waiting ? { ...(await toDto(prisma, id)), parentSentForApproval: true } : subOpportunityService.markClosedWon(id, {}, user);
        }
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

    /**
     * DELETE /sub-opportunities/:id (CRM-693): to the recycle bin, In Process or Closed Won. What it billed can be billed
     * again on its opportunity, whose Sales Stage stays as it is.
     */
    async remove(id: string, user: AuthUser): Promise<void> {
        await runInTransaction(async (tx) => {
            const { row } = await loadForWrite(tx, id, user, 'delete');
            await assertNotAwaitingApproval(tx, 'sub-opportunities', [id]);
            await deleteOne(tx, row, user);
        });
        await cacheService.invalidateEntityCaches('opportunities');
    },

    /** POST /sub-opportunities/bulk-delete: the live ones among `ids`, all or none (403 when one is out of reach). */
    async bulkRemove(ids: string[], user: AuthUser): Promise<BulkDeleteResult> {
        const result = await runInTransaction(async (tx) => {
            const found = await tx.subOpportunity.findMany({ where: { id: { in: ids }, isDeleted: false }, select: { opportunityId: true } });
            await lockRecords(tx, 'opportunity', [...new Set(found.map((row) => row.opportunityId))]);
            const live = await tx.subOpportunity.findMany({
                where: { id: { in: ids }, isDeleted: false },
                select: { id: true, opportunityId: true, subOpportunityCode: true, opportunity: { select: { assignedTo: true, createdBy: true } } },
            });
            for (const row of live) assertRecordAccess(user, row.opportunity, 'sub-opportunities', 'delete');
            const liveIds = live.map((row) => row.id);
            await assertNotAwaitingApproval(tx, 'sub-opportunities', liveIds);
            for (const row of live) await deleteOne(tx, row, user);
            return { deleted: liveIds.length, ids: liveIds, notFound: ids.filter((id) => !liveIds.includes(id)) };
        });
        if (result.deleted > 0) await cacheService.invalidateEntityCaches('opportunities');
        return result;
    },

    /**
     * Restore from Admin › Recycle bin or Audit Log, only while the opportunity can still take it: it is live, not
     * Closed Lost, not billed in full with its own Invoice No, and what the sub-opportunity bills is still left on its
     * lines. An In Process one takes the opportunity's current prices; a Closed Won one comes back exactly as invoiced, so
     * it is refused when those prices no longer give its Grand Total. Writes a RESTORE entry (`revertsId`: the DELETE).
     */
    async restore(id: string, user: AuthUser, revertsId?: string): Promise<void> {
        await runInTransaction(async (tx) => {
            const found = await tx.subOpportunity.findUnique({ where: { id }, select: { opportunityId: true } });
            if (found) await lockRecords(tx, 'opportunity', [found.opportunityId]);
            const row = assertDeletedRow(await tx.subOpportunity.findUnique({ where: { id }, include: SUB_INCLUDE }), 'Sub-opportunity');
            const parent = await tx.opportunity.findUniqueOrThrow({ where: { id: row.opportunityId }, include: opportunityInclude });
            const refused = whyNotRestorable(parent);
            if (refused) throw new HttpError(refused, StatusCodes.CONFLICT, { code: NOT_BILLABLE });
            const billingParent = await loadBillingParent(tx, parent);
            const computed = await computeSubOpportunity(tx, billingParent, await loadSiblings(tx, parent.id, id), asRequested(row.lineItems));
            const status = toSubOpportunityStatus(row.status);
            if (status === CLOSED_WON) {
                if (!sameInvoiceTotal(computed.totals.grandTotal, decimalToNumber(row.grandTotal))) {
                    throw new HttpError(pricesChangedMessage, StatusCodes.CONFLICT, { code: NOT_BILLABLE });
                }
                await tx.subOpportunity.update({ where: { id }, data: restoreData(user) });
            } else {
                await tx.subOpportunity.update({
                    where: { id },
                    data: { ...restoreData(user), status, ...computedData(computed), roundOff: billingParent.roundOff, gstType: billingParent.gstType },
                });
                await writeSubLines(tx, id, computed.lines);
            }
            await auditService.record(tx, { entityType: 'SubOpportunity', entityId: id, action: 'RESTORE', changedBy: user.username, revertsId });
            await noteOnParent(tx, parent.id, { from: null, to: row.subOpportunityCode }, user);
        });
        await cacheService.invalidateEntityCaches('opportunities');
    },

    /** A deleted one as `getForRules` returns a live one, for workflow rules on "Deleted" (no access check: rules only). */
    async deletedForRules(id: string): Promise<Record<string, unknown> | null> {
        const row = await prisma.subOpportunity.findUnique({ where: { id }, select: { id: true } });
        return row ? withLinkedIds(await toDto(prisma, id)) : null;
    },
};

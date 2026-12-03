import { prisma, type TransactionClient } from '../../config/prisma.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { decimalToNumber, toIso } from '../../utils/mappers.js';
import { stringList } from '../../validators/common.js';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { asPayload, validateModulePayload } from '../form-configs/customFieldValidator.js';
import { assertRecordAccess, buildAccessScopeWhere } from '../shared/accessControl.js';
import { assertTotalsMatch, calculateLineItems } from '../shared/lineItems.js';
import { quotationGstType } from '../shared/lineItemGst.js';
import { lockRecords, runInTransaction } from '../shared/transactions.js';
import { assertNotInPast } from '../../validators/notInPast.js';
import { MAX_CODE_LENGTH } from '../document-series/documentSeries.format.js';
import type { QuotationDto } from './quotation.mapper.js';
import { createQuotationRecord, QUOTATION_SERVER_SET_FIELDS, type QuotationRevisionPlan } from './quotation.service.js';
import { loadQuoteStageConfig, NOT_REVISABLE_QUOTE_STAGE_RULES, quotationSuperseded, type QuoteStageConfig } from './quotation.stageRules.js';
import { quotationInputSchema } from './quotation.validator.js';

/**
 * Quotation revisions (Jira CRM-235 / CRM-236 / CRM-237 / CRM-206 / CRM-250).
 *
 *  • "Revise Quotation" makes a new quotation from the latest version: numbered `<original code>-R1`, `-R2`… (the
 *    original's number, whatever version is revised), linked to the version it revises (`revisionOfId`) and to the
 *    chain's original (`revisionRootId`). It starts at Draft and the version it revises moves to Revised (with the
 *    opportunity's other quotations, as any new quotation does, CRM-102).
 *  • Only the latest version can be revised: not one that a live quotation already revises, nor one at the Revised,
 *    Confirmed or Closed Lost stage. Older versions stay as they were sent (the update refuses changes to them).
 *  • The revision stays on the same opportunity. Its Product Category is the one picked on the revise form (editable
 *    there, CRM-206); the opportunity is never changed by it (data flows opportunity → quotation only).
 *  • Anyone whose role may create quotations and who can view the quotation may revise it (no Edit needed).
 */

const notFound = () => HttpError.notFound('Quotation not found');

const revisionCode = (originalCode: string, revisionNumber: number) => `${originalCode}-R${revisionNumber}`;

/** Why this quotation can't be revised, or null when it can. */
export async function revisionBlocker(
    tx: Pick<TransactionClient, 'quotation' | 'dropdownCategory'>,
    quotation: { id: string; quoteStage: string },
    config: QuoteStageConfig,
): Promise<string | null> {
    if (await quotationSuperseded(tx, quotation, config)) return 'This quotation has already been revised. Revise its latest version instead.';
    const closed = NOT_REVISABLE_QUOTE_STAGE_RULES.map((rule) => config.byRule.get(rule)).filter((v): v is string => Boolean(v));
    if (closed.includes(quotation.quoteStage)) return `A quotation at ${quotation.quoteStage} can't be revised.`;
    return null;
}

/** Product Category sent on the revise form (same rules as the opportunity's field). */
const productCategorySchema = stringList('Product Category', 30, L.option).default([]);

function bodyProductCategory(body: unknown): string[] {
    const value = body && typeof body === 'object' ? (body as Record<string, unknown>).productCategory : undefined;
    return productCategorySchema.parse(value ?? []);
}

export interface QuotationVersionDto {
    id: string;
    quotationCode: string;
    revisionNumber: number;
    quoteStage: string;
    grandTotal: number;
    currency: string;
    createdAt: string;
    createdBy: string;
}

export const quotationRevisionService = {
    /** POST /quotations/:id/revise: the new version (body: the revise form, as for a new quotation). */
    async revise(id: string, body: unknown, user: AuthUser): Promise<QuotationDto> {
        const input = quotationInputSchema.parse(body);
        input.customFields = await validateModulePayload('quotations', asPayload(body), input.customFields, { notApplicableKeys: QUOTATION_SERVER_SET_FIELDS });
        const productCategory = bodyProductCategory(body);

        const { quotation, opportunityAdvanced } = await runInTransaction(async (tx) => {
            // The version being revised is locked first, so two revisions of it can't both pass the "latest" check.
            await lockRecords(tx, 'quotation', [id]);
            const source = await tx.quotation.findFirst({
                where: { id, isDeleted: false },
                select: { id: true, quotationCode: true, quoteStage: true, opportunityId: true, revisionRootId: true, assignedTo: true, createdBy: true },
            });
            if (!source) throw notFound();
            assertRecordAccess(user, source, 'quotations', 'view');
            const blocker = await revisionBlocker(tx, source, await loadQuoteStageConfig(tx));
            if (blocker) throw new HttpError(blocker, 409, { code: 'QUOTATION_NOT_REVISABLE' });

            // The revision stays on the same opportunity.
            input.opportunityId = source.opportunityId ?? undefined;
            const rootId = source.revisionRootId ?? source.id;
            const chain = await tx.quotation.findMany({
                where: { OR: [{ id: rootId }, { revisionRootId: rootId }] },
                select: { id: true, quotationCode: true, revisionNumber: true },
            });
            const original = chain.find((row) => row.id === rootId)?.quotationCode ?? source.quotationCode;
            // Numbers are never reused, not even those of deleted versions (their numbers stay taken).
            let revisionNumber = Math.max(0, ...chain.map((row) => row.revisionNumber)) + 1;
            while ((await tx.quotation.count({ where: { quotationCode: revisionCode(original, revisionNumber) } })) > 0) revisionNumber++;
            const code = revisionCode(original, revisionNumber);
            if (code.length > MAX_CODE_LENGTH) throw HttpError.conflict(`The revision number "${code}" is too long.`);

            assertNotInPast([
                { kind: 'date', path: 'quotationDate', label: 'Quotation Date', value: input.quotationDate },
                { kind: 'date', path: 'validUntil', label: 'Valid Until', value: input.validUntil },
            ]);
            const gstType = await quotationGstType(input);
            assertTotalsMatch(
                body && typeof body === 'object' ? (body as Record<string, unknown>) : {},
                calculateLineItems(input.lineItems, { lumpSumDiscount: input.lumpSumDiscount, roundOff: input.roundOff, gstType }).totals,
            );

            const plan: QuotationRevisionPlan = { code, revisionOfId: source.id, revisionRootId: rootId, revisionNumber, productCategory };
            // The revision may keep the revised version's assignee, as a quotation made from an opportunity keeps its (SEC-07).
            return createQuotationRecord(tx, input, user, { inheritedAssignee: source.assignedTo }, {}, plan);
        });

        await Promise.all([
            cacheService.invalidateEntityCaches('quotations'),
            ...(opportunityAdvanced ? [cacheService.invalidateEntityCaches('opportunities')] : []),
        ]);
        return quotation;
    },

    /** GET /quotations/:id/versions: every live version of the quotation's chain the user may view, oldest first. */
    async versions(id: string, user: AuthUser): Promise<QuotationVersionDto[]> {
        const quotation = await prisma.quotation.findFirst({
            where: { id, isDeleted: false },
            select: { id: true, revisionRootId: true, assignedTo: true, createdBy: true },
        });
        if (!quotation) throw notFound();
        assertRecordAccess(user, quotation, 'quotations', 'view');
        const rootId = quotation.revisionRootId ?? quotation.id;
        const rows = await prisma.quotation.findMany({
            where: { isDeleted: false, OR: [{ id: rootId }, { revisionRootId: rootId }], AND: [buildAccessScopeWhere(user, 'assignedTo', 'quotations', 'view')] },
            orderBy: [{ revisionNumber: 'asc' }, { createdAt: 'asc' }],
            select: { id: true, quotationCode: true, revisionNumber: true, quoteStage: true, grandTotal: true, currency: true, createdAt: true, createdBy: true },
        });
        return rows.map((row) => ({
            id: row.id,
            quotationCode: row.quotationCode,
            revisionNumber: row.revisionNumber,
            quoteStage: row.quoteStage,
            grandTotal: decimalToNumber(row.grandTotal),
            currency: row.currency,
            createdAt: toIso(row.createdAt),
            createdBy: row.createdBy,
        }));
    },
};

import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { optionalDate, optionalLongText, optionalText, requiredLongText } from '../../validators/common.js';
import { SUB_OPPORTUNITY_STATUSES } from './subOpportunity.billing.js';

const MAX_LINES = 200;

const billedPart = (label: string) =>
    z.coerce
        .number({ error: `${label} must be a number.` })
        .refine(Number.isFinite, { message: `${label} must be a number.` })
        .refine((value) => value > 0, { message: `${label} must be more than 0.` })
        .optional();

/**
 * One line of a sub-opportunity: the parent line it bills and how much of it (CRM-472): a `quantity` of a line split
 * by quantity, an `amount` of its Gross Amount for one split by amount (a Service, CRM-614). Which one the line needs
 * is checked against the parent line.
 */
export const subOpportunityLineSchema = z.object({
    parentLineItemId: z.string({ error: 'Pick a line of the opportunity.' }).trim().min(1, { message: 'Pick a line of the opportunity.' }).max(50),
    quantity: billedPart('Quantity'),
    amount: billedPart('Amount'),
    /** A line whose parent has several serials: the ones picked for this invoice (comma separated). */
    tallySerialNo: optionalText('Tally Serial No', 1000),
    description: optionalLongText(),
    note: optionalLongText(),
});

const lineList = z.array(subOpportunityLineSchema).max(MAX_LINES, { message: `At most ${MAX_LINES} line items are allowed.` });

/** POST /opportunities/:id/sub-opportunities: no `lineItems` = every line still left to bill, at what is left. */
export const subOpportunityCreateSchema = z.object({
    lineItems: lineList.optional(),
    invoiceNo: optionalText('Invoice No', L.shortCode),
    invoiceDate: optionalDate('Invoice Date'),
});

/** PATCH /sub-opportunities/:id (In Process only): the lines, Invoice No and Invoice Date; nothing else is the user's. */
export const subOpportunityUpdateSchema = z.object({
    lineItems: lineList.optional(),
    invoiceNo: optionalText('Invoice No', L.shortCode),
    invoiceDate: optionalDate('Invoice Date'),
});

/**
 * POST /opportunities/:id/sub-opportunities/preview: what a sub-opportunity with these lines comes to, nothing saved.
 * `subOpportunityId`: the one being edited (its own lines don't count as billed).
 */
export const subOpportunityPreviewSchema = z.object({
    // A quantity or amount being typed (empty, 0, above what is left) is a line problem the preview reports, not a refused request.
    lineItems: z
        .array(subOpportunityLineSchema.extend({ quantity: z.coerce.number().catch(0).optional(), amount: z.coerce.number().catch(0).optional() }))
        .max(MAX_LINES, { message: `At most ${MAX_LINES} line items are allowed.` })
        .default([]),
    subOpportunityId: z.string().trim().max(50).optional(),
});

/** POST /sub-opportunities/:id/close-won: Invoice No and Date may come with it; both are needed by then. */
export const subOpportunityCloseWonSchema = z.object({
    invoiceNo: optionalText('Invoice No', L.shortCode),
    invoiceDate: optionalDate('Invoice Date'),
});

/** POST /sub-opportunities/:id/cancel: a reason is required (long text, no limit). */
export const subOpportunityCancelSchema = z.object({
    cancellationReason: requiredLongText('Cancellation Reason'),
});

export const SUB_OPPORTUNITY_SORT_FIELDS = ['createdAt', 'updatedAt', 'subOpportunityCode', 'status', 'invoiceNo', 'invoiceDate', 'grandTotal'] as const;

const csv = (value: unknown) => (typeof value === 'string' ? value.split(',').map((s) => s.trim()).filter(Boolean) : value);

export const subOpportunityListQuerySchema = z.object({
    status: z.preprocess(csv, z.array(z.enum(SUB_OPPORTUNITY_STATUSES)).optional()),
    opportunityId: z.string().trim().max(50).optional(),
});

export type SubOpportunityCreateInput = z.infer<typeof subOpportunityCreateSchema>;
export type SubOpportunityPreviewInput = z.infer<typeof subOpportunityPreviewSchema>;
export type SubOpportunityUpdateInput = z.infer<typeof subOpportunityUpdateSchema>;

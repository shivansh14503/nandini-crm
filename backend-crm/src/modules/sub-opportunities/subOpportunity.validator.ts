import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { optionalDate, optionalLongText, optionalText, requiredLongText } from '../../validators/common.js';
import { SUB_OPPORTUNITY_STATUSES } from './subOpportunity.billing.js';

const MAX_LINES = 200;

/** One line of a sub-opportunity: the parent line it bills and how much of it (CRM-472). */
export const subOpportunityLineSchema = z.object({
    parentLineItemId: z.string({ error: 'Pick a line of the opportunity.' }).trim().min(1, { message: 'Pick a line of the opportunity.' }).max(50),
    quantity: z.coerce
        .number({ error: 'Quantity must be a number.' })
        .refine(Number.isFinite, { message: 'Quantity must be a number.' })
        .refine((value) => value > 0, { message: 'Quantity must be more than 0.' }),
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

/** PATCH /sub-opportunities/:id (Draft only): the lines, Invoice No and Invoice Date; nothing else is the user's. */
export const subOpportunityUpdateSchema = z.object({
    lineItems: lineList.optional(),
    invoiceNo: optionalText('Invoice No', L.shortCode),
    invoiceDate: optionalDate('Invoice Date'),
});

/**
 * POST /opportunities/:id/sub-opportunities/preview: what a sub-opportunity with these lines comes to, nothing saved.
 * `subOpportunityId`: the Draft being edited (its own lines don't count as billed).
 */
export const subOpportunityPreviewSchema = z.object({
    // A quantity being typed (empty, 0, above what is left) is a line problem the preview reports, not a refused request.
    lineItems: z
        .array(subOpportunityLineSchema.extend({ quantity: z.coerce.number().catch(0) }))
        .max(MAX_LINES, { message: `At most ${MAX_LINES} line items are allowed.` })
        .default([]),
    subOpportunityId: z.string().trim().max(50).optional(),
});

/** POST /sub-opportunities/:id/invoice: Invoice No and Date may come with it; both are needed by then. */
export const subOpportunityInvoiceSchema = z.object({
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

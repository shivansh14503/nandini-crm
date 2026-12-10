import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../config/fieldLimits';
import { SMALL_COMMISSION_LIMIT } from '../types/opportunity.types';
import { isRecordFile } from '../types/recordFile.types';
import { customFieldsSchema, optionalDescription, optionalLongText, optionalString, optionalText, requiredString, requiredText, zodAmount, zodEmailOptional, zodIfscOptional, zodPanOptional, zodPhoneOptional } from './common';
import { lineItemListSchema } from './lineItem.schema';
import { GST_TYPES } from '@/lib/line-items/lineItemMath';

/** Same line items as quotations (Jira CRM-111): see lineItem.schema.ts. An opportunity needs at least one too. */
export const opportunityLineItemsSchema = lineItemListSchema({ required: true, record: 'opportunity' });

/**
 * Only locked fields are required here (docs/field-locking-policy.md); the rest are required by the form
 * configuration, which useRhfForm applies on top of this schema.
 */
export const opportunityFormSchema = z.object({
    // Basic Details
    productCategory: z.array(z.string()).default([]),
    contact: requiredText('Contact Person', L.personName),
    contactId: optionalString,
    organizationName: requiredText('Organization Name', L.organizationName),
    organizationId: optionalString,
    contactNumber: zodPhoneOptional,
    contactEmail: zodEmailOptional,
    // Shown and required for Lead Source CA / Reference; Partner Company for Partner (starting Field Rules, CRM-410).
    referredBy: optionalString,
    referredById: optionalString,
    partnerCompany: optionalString,
    type: optionalString,
    salesStage: requiredString('Sales Stage'),
    // Typed as text; shown, required and capped at Actual (Before Tax) by the form's Field Rules (CRM-387/388).
    advanceAmount: z.preprocess((v) => (v === null || v === undefined ? '' : String(v)), z.string().trim())
        .refine((v) => v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0), { message: 'Enter an Advance Amount of 0 or more.' })
        .optional(),
    leadSource: optionalString,
    leadGivenBy: optionalString,
    nextFollowupDate: optionalString,
    nextFollowupTime: optionalString,
    followupType: optionalString.default('Call'),
    customerResponse: optionalString,
    remarks: optionalDescription('Remarks'),
    description: optionalLongText,
    assignedTo: requiredString('Assigned Representative'),

    // Billing Details
    invoiceNo: optionalText('Invoice No', L.shortCode),
    invoiceDate: optionalString,

    // Commission Details
    commission: optionalString,
    // Typed as text; shown, required and above 0 while Commission is Yes (starting Field Rules).
    commissionAmount: z.preprocess((v) => (v === null || v === undefined ? '' : String(v)), z.string().trim()).optional(),
    commissionType: optionalString,
    // The commission payee's bank details (shown and required for Commission Type Other by a Field Rule), with the Organization form's formats.
    accountName: optionalText('Account Name', L.organizationName),
    accountNo: optionalText('Account No', L.bankAccount),
    bankName: optionalText('Bank Name', L.personName),
    ifscCode: zodIfscOptional,
    panNumber: zodPanOptional,

    // Documentation: shown (the file required) while Add Document is Yes, Yes and locked at Sales Stage PO (Field Rules).
    addDocument: optionalString.default('No'),
    documentNo: optionalText('Document No', L.shortCode),
    documentDate: optionalString,
    // The uploaded file (`{ id, fileName, … }`), or null.
    documentFile: z.custom<{ id: string; fileName: string; mimeType: string; sizeBytes: number; url: string } | null>((v) => v === null || v === undefined || isRecordFile(v)).nullish(),

    // Line Items (no currency: it is set per quotation)
    lineItems: opportunityLineItemsSchema.default([]),
    lumpSumDiscount: zodAmount.default(0),
    // Round Off checkbox: on by default.
    roundOff: z.boolean().default(true),
    totalAmount: zodAmount.default(0),
    totalDiscount: zodAmount.default(0),
    subtotal: zodAmount.default(0),
    actualBeforeTax: zodAmount.default(0),
    totalTax: zodAmount.default(0),
    // Set by the API from the company and customer states.
    gstType: z.enum(GST_TYPES).nullish(),
    // Signed: the Grand Total can round down.
    roundOffAmount: z.coerce.number().default(0),
    grandTotal: zodAmount.default(0),

    /** Admin-defined custom field values (validated against the form configuration by useRhfForm). */
    customFields: customFieldsSchema,
});

export type OpportunityFormSchemaType = z.infer<typeof opportunityFormSchema>;

/** The Commission Amount as a number; 0 when empty or not a number. */
function commissionAmountOf(value: number | string | null | undefined): number {
    const amount = value === null || value === undefined || value === '' ? 0 : Number(value);
    return Number.isFinite(amount) ? amount : 0;
}

/** Whether a Commission Type is worked out: Commission Yes with an amount above 0. */
export function hasCommission(values: { commission?: string; commissionAmount?: number | string | null }): boolean {
    return values.commission === 'Yes' && commissionAmountOf(values.commissionAmount) > 0;
}

/** Commission Type a commission of this amount starts on: Self up to 1,000, Other above. */
export function defaultCommissionType(amount: number | string | null | undefined): 'Self' | 'Other' {
    return commissionAmountOf(amount) > SMALL_COMMISSION_LIMIT ? 'Other' : 'Self';
}

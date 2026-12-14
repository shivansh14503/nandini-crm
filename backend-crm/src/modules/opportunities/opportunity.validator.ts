import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import {
    optionalLongText,
    booleanQuery,
    createdWithinDaysQuery,
    csvQuery,
    customFieldsSchema,
    enumWithDefault,
    optionalEnum,
    optionalDate,
    optionalDescription,
    optionalEmail,
    optionalIfsc,
    optionalPan,
    optionalPhone,
    optionalText,
    requiredPersonName,
    requiredText,
    requiredUpperText,
    optionalUpperText,
    stringList,
} from '../../validators/common.js';
import { lineItemListSchema, roundOffSchema } from '../shared/lineItems.js';

/** Commission Amounts up to this default to Commission Type Self; larger ones to Other. */
export const SMALL_COMMISSION_LIMIT = 1000;
export const COMMISSION_TYPES = ['Self', 'Other'] as const;

/** Whether these values take a Commission Type: Commission Yes with an amount. */
export function hasCommission(input: { commission?: string; commissionAmount?: number }): boolean {
    return input.commission === 'Yes' && Number(input.commissionAmount) > 0;
}

/** Commission Type a commission of this amount starts on: Self up to 1,000, Other above. */
export function defaultCommissionType(amount: number | undefined): (typeof COMMISSION_TYPES)[number] {
    return Number(amount) > SMALL_COMMISSION_LIMIT ? 'Other' : 'Self';
}

export const CLOSED_SALES_STAGES = ['Closed Won', 'Closed Lost'] as const;
export const QUOTE_SALES_STAGE = 'Proposal/Price Quote';
/** Upload Doc: the id of an uploaded RecordFile, sent as the id or as the file object the API returns (`{ id, … }`). */
const documentFileRef = z.preprocess(
    (v) => {
        if (v && typeof v === 'object' && 'id' in v) v = (v as { id?: unknown }).id;
        return v === '' || v === undefined ? null : v;
    },
    z.string({ error: 'Upload Doc must be an uploaded file.' }).trim().max(50).nullable(),
);

/**
 * `OpportunityFormData` rules from frontend-crm/src/validations/opportunity.schema.ts. Only locked fields
 * (docs/field-locking-policy.md) are required here; the rest are enforced from the form configuration.
 */
export const opportunityInputSchema = z.object({
    opportunityName: optionalText('Opportunity Name', L.organizationName),
    productCategory: stringList('Product Category', 30, L.option).default([]),
    contact: requiredPersonName('Contact Person', L.personName),
    contactId: optionalText('Contact', 50),
    organizationName: requiredUpperText('Organization Name', L.organizationName),
    organizationId: optionalText('Organization', 50),
    contactNumber: optionalPhone('Contact Number'),
    contactEmail: optionalEmail,
    // Shown and required by the form's field rules for Lead Source CA / Reference (Referred By) and Partner (CRM-410).
    // Referred By is a Referral: its id, and its name (resolved by shared/referredBy.ts).
    referredBy: optionalText('Referred By', L.organizationName),
    referredById: optionalText('Referred By', 50),
    partnerCompany: optionalUpperText('Partner Company', L.organizationName),
    type: optionalText('Type', L.option),
    salesStage: requiredText('Sales Stage', L.option),
    /** Advance received (CRM-387): shown, required and checked by the form's field rules (Form Builder › Field Rules). */
    advanceAmount: z.preprocess(
        (v) => (v === '' || v === null || v === undefined ? undefined : v),
        z.coerce.number({ error: 'Advance Amount must be a number.' }).min(0, { message: 'Advance Amount cannot be negative.' }).optional(),
    ),
    leadSource: optionalText('Lead Source', L.option),
    leadGivenBy: optionalText('Lead Given By', L.organizationName),
    nextFollowupDate: optionalDate('Next Followup Date'),
    nextFollowupTime: optionalText('Next Followup Time', 20),
    followupType: optionalText('Followup Type', L.option),
    customerResponse: optionalText('Customer Response', L.option),
    remarks: optionalDescription('Remarks'),
    description: optionalLongText(),
    assignedTo: requiredText('Assigned Representative', L.username),

    // Tally Serial No is on each line item since CRM-390 (opportunity.tallySerials.ts); a sent `tallySerialNo` is ignored.
    invoiceNo: optionalText('Invoice No', L.shortCode),
    invoiceDate: optionalDate('Invoice Date'),
    // Blank stays blank (CRM-495): a new record starts on the admin's default (opportunity.defaults.ts), and an edit
    // never turns a Commission nobody picked into No.
    commission: optionalEnum('Commission', ['Yes', 'No']),
    /** Required (above 0) when Commission is Yes; dropped when No. */
    commissionAmount: z.preprocess(
        (v) => (v === '' || v === null || v === undefined ? undefined : v),
        z.coerce.number({ error: 'Commission Amount must be a number.' }).min(0, { message: 'Commission Amount cannot be negative.' }).optional(),
    ),
    /** Self / Other while Commission is Yes. Not editable: the stored type always comes from the amount (defaultCommissionType). */
    commissionType: z.preprocess(
        (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
        z.enum(COMMISSION_TYPES, { error: 'Commission Type must be Self or Other.' }).optional(),
    ),
    // The commission payee's bank details (Commission Type Other), with the Organization form's rules.
    accountName: optionalText('Account Name', L.organizationName),
    accountNo: optionalText('Account No', L.bankAccount),
    bankName: optionalText('Bank Name', L.personName),
    ifscCode: optionalIfsc,
    panNumber: optionalPan,
    addDocument: enumWithDefault('Add Document', ['Yes', 'No'], 'No'),
    // The document's details and file, kept while Add Document is Yes (the field rules show and require them).
    documentNo: optionalText('Document No', L.shortCode),
    documentDate: optionalDate('Document Date'),
    documentFile: documentFileRef.default(null),

    // Line items (no currency: it is set per quotation, Jira CRM-111).
    lineItems: lineItemListSchema.default([]),
    lumpSumDiscount: z.coerce.number({ error: 'Lump Sum Discount must be a number.' }).min(0, { message: 'Lump Sum Discount cannot be negative.' }).default(0),
    // Summary Breakdown's Round Off checkbox (on unless sent false). GST type and the totals are computed, never taken.
    roundOff: roundOffSchema,

    customFields: customFieldsSchema,
});

export type OpportunityInput = z.infer<typeof opportunityInputSchema>;

export const opportunityListQuerySchema = z.object({
    salesStage: csvQuery,
    /** e.g. `excludeSalesStage=Closed Won,Closed Lost` for the Open tab. */
    excludeSalesStage: csvQuery,
    organizationId: z.string().trim().max(50).optional(),
    contactId: z.string().trim().max(50).optional(),
    /** Opportunities with a line item for this product. */
    productId: z.string().trim().max(50).optional(),
    assignedTo: z.string().trim().max(L.username).optional(),
    /** Only opportunities assigned to the signed-in user ("My Deals"). */
    mine: booleanQuery,
    /** e.g. `minGrandTotal=100000` for the High Value tab. */
    minGrandTotal: z.coerce.number().min(0).optional(),
    nextFollowupDate: optionalDate('Next Followup Date'),
    createdWithinDays: createdWithinDaysQuery,
    /**
     * Rows with their full line items (`withLineItems=true`). Default: lean rows (CRM-159) that carry each line's
     * product only (`lineItemProducts`); the record's lines come with `GET /:id`.
     */
    withLineItems: booleanQuery,
});

export const OPPORTUNITY_SORT_FIELDS = [
    'createdAt',
    'updatedAt',
    'opportunityCode',
    'opportunityName',
    'organizationName',
    'contact',
    'salesStage',
    'nextFollowupDate',
    'grandTotal',
    'assignedTo',
] as const;

import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import {
    optionalFormattedText,
    optionalLongText,
    booleanQuery,
    createdWithinDaysQuery,
    csvQuery,
    customFieldsSchema,
    optionalEmail,
    optionalPhone,
    optionalPostalCode,
    optionalText,
    optionalUpperText,
    refinePostalCodeForCountry,
    requiredDate,
    requiredPersonName,
    requiredText,
    stringList,
    textWithDefault,
} from '../../validators/common.js';
import { requiredLineItemListSchema, roundOffSchema } from '../shared/lineItems.js';
import { BASE_CURRENCY, toCurrencyCode } from '../currencies/currency.catalog.js';
import { exchangeRateSchema } from '../currencies/currencies.setting.js';

/**
 * The built-in Quote Stages (QUOTE_STAGES in frontend-crm/src/types/quotation.types.ts). An admin may rename them
 * (CRM-239): the stage rules find them by `quoteStageRule` (quotation.stageRules.ts), not by these names.
 */
export const QUOTE_STAGES = ['Draft', 'Negotiation', 'Confirmed', 'On Hold', 'Closed Lost', 'Revised'] as const;
/** `status` accepts QuotationStatus or a QuoteStage (frontend type `QuotationStatus | QuoteStage`). */
const STATUS_VALUES = ['Draft', 'Sent', 'Accepted', 'Rejected', 'Negotiation', 'Delivered', 'On Hold', 'Confirmed', 'Closed Accepted', 'Closed Lost', 'Closed Dead'] as const;

/** Legacy aliases on `QuotationFormData`; the first key of each pair is stored. */
export const QUOTATION_ALIAS_PAIRS: [canonical: string, alias: string][] = [
    ['quotationDate', 'quoteDate'],
];

function normalizeAliases(value: unknown): unknown {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    const input = { ...(value as Record<string, unknown>) };
    for (const [canonical, alias] of QUOTATION_ALIAS_PAIRS) {
        input[canonical] = input[canonical] || input[alias] || undefined;
    }
    return input;
}

/** `QuotationFormData` rules from frontend-crm/src/validations/quotation.schema.ts. */
export const quotationInputSchema = z.preprocess(
    normalizeAliases,
    z
        .object({
            // Overview
            // Set by the server only (quotation.stageRules, CRM-246): a sent value is accepted and then ignored.
            quoteStage: textWithDefault('Quote Stage', 30, 'Draft'),
            quotationDate: requiredDate('Quotation Date'),
            validUntil: requiredDate('Valid Until Date'),
            remarks: optionalLongText(),
            // Terms, payment terms and validation period are admin-relaxable (form configuration enforces them).
            termsAndCondition: optionalText('Terms & Condition', L.option),
            termsAndConditionDescription: optionalFormattedText(),
            assignedTo: requiredText('Assigned Representative', L.username),
            company: requiredText('Company', L.option),
            validationPeriod: optionalText('Validation Period', 30),
            otherRef: optionalText('Other Ref.', L.shortText),
            paymentTerms: optionalText('Payment Terms', L.option),
            paymentTermsDescription: optionalFormattedText(),
            preparedFor: requiredText('Prepared For', L.organizationName),
            // Same field as the opportunity's (CRM-253): editable on every quotation form, and the lines follow it.
            // Not sent (imports, older API clients): a new quotation copies its opportunity's.
            productCategory: stringList('Product Category', 30, L.option).optional(),

            // Line items
            // The quotation's currency (Jira CRM-111: set per quotation, not on the opportunity), stored as its ISO code
            // (CRM-291); a name or a label saved before (`US Dollar: $`) is read as its code. Not sent: INR.
            currency: z
                .string({ error: 'Currency must be text.' })
                .trim()
                .max(30)
                .nullish()
                .transform((value, ctx) => {
                    const code = toCurrencyCode(value);
                    if (!code) ctx.addIssue({ code: 'custom', message: 'Pick a currency from the list.' });
                    return code ?? BASE_CURRENCY;
                }),
            // Rupees for one unit of the currency (CRM-291). INR always saves 1; another currency needs one
            // (quotationExchangeRate), except quotations saved before rates existed, which may keep none.
            exchangeRate: z.preprocess((value) => (value === '' || value === null ? undefined : value), exchangeRateSchema().optional()),
            lineItems: requiredLineItemListSchema,
            lumpSumDiscount: z.coerce.number({ error: 'Lump Sum Discount must be a number.' }).min(0, { message: 'Lump Sum Discount cannot be negative.' }).default(0),
            // Summary Breakdown's Round Off checkbox (on unless sent false). GST type and the totals are computed, never taken.
            roundOff: roundOffSchema,

            // Customer & address
            organizationName: optionalUpperText('Organization', L.organizationName),
            organizationId: optionalText('Organization', 50),
            contact: requiredPersonName('Contact', L.personName),
            contactId: optionalText('Contact', 50),
            contactNumber: optionalPhone('Contact Number'),
            mailingName: optionalText('Mailing Name', L.organizationName),
            // Read-only (CRM-207): the server copies the organization's GST Number over whatever is sent, so it isn't checked here.
            gstNumber: optionalText('GST Number', L.gstNumber),
            contactEmail: optionalEmail,

            billingAddress: requiredText('Street / Billing Address', L.address),
            billingCity: requiredText('City', L.shortText),
            billingState: requiredText('State / Region', L.shortText),
            billingPostalCode: optionalPostalCode,
            billingCountry: optionalText('Country', L.shortText),

            shippingAddress: optionalText('Shipping Street', L.address),
            shippingCity: optionalText('Shipping City', L.shortText),
            shippingState: optionalText('Shipping State', L.shortText),
            shippingPostalCode: optionalPostalCode,
            shippingCountry: optionalText('Shipping Country', L.shortText),
            copyAddressFromBilling: z.boolean().default(true),

            // Linked context & legacy fields
            opportunityId: optionalText('Opportunity', 50),
            status: optionalText('Status', 30),
            quotationSubject: optionalText('Quotation Subject', L.title),
            notes: optionalLongText(),
            termsAndConditions: optionalLongText(),

            customFields: customFieldsSchema,
        })
        .superRefine((quote, ctx) => {
            refinePostalCodeForCountry(ctx, 'billingPostalCode', quote.billingPostalCode, quote.billingCountry, true);
            if (!quote.copyAddressFromBilling) {
                // An empty shipping country falls back to the billing country (as in the frontend schema).
                refinePostalCodeForCountry(ctx, 'shippingPostalCode', quote.shippingPostalCode, quote.shippingCountry || quote.billingCountry);
            }
            if (quote.validUntil < quote.quotationDate) {
                ctx.addIssue({ code: 'custom', path: ['validUntil'], message: 'Valid Until cannot be before the Quotation Date.' });
            }
        }),
);

export type QuotationInput = z.infer<typeof quotationInputSchema>;

export const quotationListQuerySchema = z.object({
    status: csvQuery,
    quoteStage: csvQuery,
    opportunityId: z.string().trim().max(50).optional(),
    organizationId: z.string().trim().max(50).optional(),
    /** Quotations for one contact. */
    contactId: z.string().trim().max(50).optional(),
    /** Quotations with a line item for this product. */
    productId: z.string().trim().max(50).optional(),
    assignedTo: z.string().trim().max(L.username).optional(),
    /** Only quotations assigned to the signed-in user. */
    mine: booleanQuery,
    createdWithinDays: createdWithinDaysQuery,
    /** Rows with their full line items (`withLineItems=true`). Default: lean rows without them (CRM-159). */
    withLineItems: booleanQuery,
});

export const QUOTATION_SORT_FIELDS = [
    'createdAt',
    'updatedAt',
    'quotationCode',
    'organizationName',
    'quotationDate',
    'validUntil',
    'grandTotal',
    'quoteStage',
    'status',
] as const;

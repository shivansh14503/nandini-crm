import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import {
    optionalLongText,
    booleanQuery,
    createdWithinDaysQuery,
    csvQuery,
    customFieldsSchema,
    optionalEmail,
    optionalGst,
    optionalPhone,
    optionalPercentString,
    optionalPostalCode,
    optionalText,
    optionalUpperText,
    refinePostalCodeForCountry,
    requiredDate,
    requiredPersonName,
    requiredText,
    textWithDefault,
} from '../../validators/common.js';
import { requiredLineItemListSchema, roundOffSchema } from '../shared/lineItems.js';

/** QUOTE_STAGES from frontend-crm/src/types/quotation.types.ts: the only stages (Jira CRM-102). */
export const QUOTE_STAGES = ['Draft', 'Negotiation', 'On Hold'] as const;

/** The Payment Terms option that asks for % on Advance and % on Deployment (Jira CRM-98; a system option). */
export const CUSTOM_PAYMENT_TERMS = 'Custom';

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

/**
 * Payment Terms Custom asks for % on Advance and % on Deployment, which add up to 100 (Jira CRM-98). Same rules as
 * `customPaymentIssues` in frontend-crm/src/validations/quotation.schema.ts.
 */
export function customPaymentIssues(quote: { paymentTerms?: string; advancePercent?: string; deploymentPercent?: string }): { path: string[]; message: string }[] {
    if (quote.paymentTerms !== CUSTOM_PAYMENT_TERMS) return [];
    const issues: { path: string[]; message: string }[] = [];
    if (quote.advancePercent === undefined) issues.push({ path: ['advancePercent'], message: '% on Advance is required for Custom payment terms.' });
    if (quote.deploymentPercent === undefined) issues.push({ path: ['deploymentPercent'], message: '% on Deployment is required for Custom payment terms.' });
    if (issues.length === 0 && Math.round((Number(quote.advancePercent) + Number(quote.deploymentPercent)) * 100) !== 10000) {
        issues.push({ path: ['deploymentPercent'], message: '% on Advance and % on Deployment must add up to 100.' });
    }
    return issues;
}

/** `QuotationFormData` rules from frontend-crm/src/validations/quotation.schema.ts. */
export const quotationInputSchema = z.preprocess(
    normalizeAliases,
    z
        .object({
            // Overview
            quotationTitle: requiredText('Quotation Title', L.title),
            // Admin-customizable (quote_stage); the system stages keep their meaning.
            quoteStage: textWithDefault('Quote Stage', 30, 'Draft'),
            quotationDate: requiredDate('Quotation Date'),
            validUntil: requiredDate('Valid Until Date'),
            remarks: optionalLongText(),
            // Terms, payment terms and validation period are admin-relaxable (form configuration enforces them).
            termsAndCondition: optionalText('Terms & Condition', L.option),
            termsAndConditionDescription: optionalLongText(),
            assignedTo: requiredText('Assigned Representative', L.username),
            opportunity: requiredText('Opportunity', L.organizationName),
            company: requiredText('Company', L.option),
            validationPeriod: optionalText('Validation Period', 30),
            paymentTerms: optionalText('Payment Terms', L.option),
            // Payment Terms Custom only: both required and adding up to 100 (cleared for any other option).
            advancePercent: optionalPercentString('% on Advance'),
            deploymentPercent: optionalPercentString('% on Deployment'),
            paymentTermsDescription: optionalLongText(),
            // The username of the user it is prepared by (Jira CRM-96).
            preparedFor: requiredText('Prepared For', L.organizationName),

            // Line items
            // The quotation's currency (Jira CRM-111: set per quotation, not on the opportunity).
            currency: optionalText('Currency', 30),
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
            gstNumber: optionalGst,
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
            for (const issue of customPaymentIssues(quote)) ctx.addIssue({ code: 'custom', ...issue });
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
    'quotationTitle',
    'organizationName',
    'quotationDate',
    'validUntil',
    'grandTotal',
    'quoteStage',
    'status',
] as const;

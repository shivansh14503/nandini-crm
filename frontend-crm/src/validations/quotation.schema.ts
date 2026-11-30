import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../config/fieldLimits';
import { configurableOption, customFieldsSchema, optionalLongText, optionalString, optionalText, refinePostalCodeForCountry, requiredString, requiredText, zodAmount, zodEmailOptional, zodGstOptional, zodPhoneOptional, zodPostalCode, zodPostalCodeOptional } from './common';
import { lineItemListSchema } from './lineItem.schema';
import { GST_TYPES } from '@/lib/line-items/lineItemMath';
import { CUSTOM_PAYMENT_TERMS } from '@/types/quotation.types';

/** Same line items as opportunities (Jira CRM-111): see lineItem.schema.ts. A quotation needs at least one. */
export const quotationLineItemsSchema = lineItemListSchema({ required: true, record: 'quotation' });

const PERCENT_PATTERN = /^\d+(\.\d{1,2})?$/;

/**
 * Payment Terms Custom asks for % on Advance and % on Deployment (0–100, up to 2 decimals) that add up to 100 (Jira
 * CRM-98). Same rules as `customPaymentIssues` in backend-crm/src/modules/quotations/quotation.validator.ts.
 */
export function customPaymentIssues(data: { paymentTerms?: string; advancePercent?: string; deploymentPercent?: string }): { path: string[]; message: string }[] {
    if (data.paymentTerms !== CUSTOM_PAYMENT_TERMS) return [];
    const issues: { path: string[]; message: string }[] = [];
    const check = (key: 'advancePercent' | 'deploymentPercent', label: string) => {
        const value = (data[key] ?? '').trim();
        if (!value) issues.push({ path: [key], message: `${label} is required for Custom payment terms.` });
        else if (!PERCENT_PATTERN.test(value) || Number(value) > 100) issues.push({ path: [key], message: `${label} must be a percentage from 0 to 100.` });
    };
    check('advancePercent', '% on Advance');
    check('deploymentPercent', '% on Deployment');
    if (issues.length === 0 && Math.round((Number(data.advancePercent) + Number(data.deploymentPercent)) * 100) !== 10000) {
        issues.push({ path: ['deploymentPercent'], message: '% on Advance and % on Deployment must add up to 100.' });
    }
    return issues;
}

export const quotationFormSchema = z.object({
    // ── Tab 1: Overview ───────────────────────────────────────────
    quotationTitle: requiredText('Quotation Title', L.title),
    // Admin-customizable (quote_stage).
    quoteStage: configurableOption('Quote Stage', 'Draft'),
    quotationDate: requiredString('Quotation Date'),
    validUntil: requiredString('Valid Until Date'),
    remarks: optionalLongText,
    // Terms, Payment Terms and Validation Period are required by the form configuration (admin-relaxable).
    termsAndCondition: optionalString,
    termsAndConditionDescription: optionalLongText,
    assignedTo: requiredString('Assigned Representative'),

    opportunity: requiredString('Opportunity'),
    company: requiredString('Company'),
    validationPeriod: optionalString,
    paymentTerms: optionalString,
    // Payment Terms Custom only: both required, adding up to 100 (customPaymentIssues).
    advancePercent: optionalString,
    deploymentPercent: optionalString,
    paymentTermsDescription: optionalLongText,
    // The user it is prepared by picks their own name (Jira CRM-96): a username, as Assigned to.
    preparedFor: requiredString('Prepared For'),

    // ── Tab 2: Line Items ─────────────────────────────────────────
    currency: optionalString.default('Indian Rupee: ₹'),
    lineItems: quotationLineItemsSchema,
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

    // ── Tab 3: Address Information ────────────────────────────────
    organizationName: optionalText('Organization Name', L.organizationName),
    organizationId: optionalString,
    contact: requiredText('Contact', L.personName),
    contactId: optionalString,
    contactNumber: zodPhoneOptional,
    mailingName: optionalText('Mailing Name', L.organizationName),
    gstNumber: zodGstOptional,
    contactEmail: zodEmailOptional,

    billingAddress: requiredText('Street / Billing Address', L.address),
    billingCity: requiredText('City', L.shortText),
    billingState: requiredText('State / Region', L.shortText),
    billingPostalCode: zodPostalCode,
    billingCountry: requiredString('Country').default('India'),

    shippingAddress: optionalText('Shipping Street', L.address),
    shippingCity: optionalText('Shipping City', L.shortText),
    shippingState: optionalText('Shipping State', L.shortText),
    shippingPostalCode: zodPostalCodeOptional,
    shippingCountry: optionalString,
    copyAddressFromBilling: z.boolean().default(true),

    // ── Context & Compatibility Aliases ───────────────────────────
    opportunityId: optionalString,
    opportunityCode: optionalString,
    status: optionalString,
    quoteDate: optionalString,
    quotationSubject: optionalText('Quotation Subject', L.title),
    notes: optionalLongText,
    termsAndConditions: optionalLongText,

    /** Admin-defined custom field values (validated against the form configuration by useRhfForm). */
    customFields: customFieldsSchema,
}).superRefine((data, ctx) => {
    for (const issue of customPaymentIssues(data)) ctx.addIssue({ code: 'custom', ...issue });
    refinePostalCodeForCountry(ctx, 'billingPostalCode', data.billingPostalCode, data.billingCountry, true);
    // An empty shipping country falls back to the billing country.
    refinePostalCodeForCountry(ctx, 'shippingPostalCode', data.shippingPostalCode, data.shippingCountry || data.billingCountry);
});

export type QuotationFormSchemaType = z.infer<typeof quotationFormSchema>;

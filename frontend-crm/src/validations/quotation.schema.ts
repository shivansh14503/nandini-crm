import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../config/fieldLimits';
import { configurableOption, customFieldsSchema, optionalLongText, optionalString, optionalText, refinePostalCodeForCountry, requiredString, requiredText, zodAmount, zodEmailOptional, zodGstOptional, zodPhoneOptional, zodPostalCode, zodPostalCodeOptional } from './common';
import { lineItemListSchema } from './lineItem.schema';
import { GST_TYPES } from '@/lib/line-items/lineItemMath';

/** Same line items as opportunities (Jira CRM-111): see lineItem.schema.ts. A quotation needs at least one. */
export const quotationLineItemsSchema = lineItemListSchema({ required: true, record: 'quotation' });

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
    otherRef: optionalText('Other Ref.', L.shortText),
    paymentTerms: optionalString,
    paymentTermsDescription: optionalLongText,
    preparedFor: requiredString('Prepared For'),
    // Read-only: copied from the opportunity by the server (CRM-190).
    productCategory: z.array(z.string()).optional(),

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
    refinePostalCodeForCountry(ctx, 'billingPostalCode', data.billingPostalCode, data.billingCountry, true);
    // An empty shipping country falls back to the billing country.
    refinePostalCodeForCountry(ctx, 'shippingPostalCode', data.shippingPostalCode, data.shippingCountry || data.billingCountry);
    // Same rule as the API (quotation.validator.ts), shown inline instead of as a failed save. ISO dates compare as text.
    if (data.quotationDate && data.validUntil && data.validUntil < data.quotationDate) {
        ctx.addIssue({ code: 'custom', path: ['validUntil'], message: 'Valid Until cannot be before the Quotation Date.' });
    }
});

export type QuotationFormSchemaType = z.infer<typeof quotationFormSchema>;

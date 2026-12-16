import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../config/fieldLimits';
import { configurableOption, customFieldsSchema, optionalLongText, optionalString, optionalText, refinePostalCodeForCountry, requiredString, requiredText, zodAmount, zodEmailOptional, zodPhoneOptional, zodPostalCode, zodPostalCodeOptional } from './common';
import { lineItemListSchema } from './lineItem.schema';
import { GST_TYPES } from '@/lib/line-items/lineItemMath';
import { BASE_CURRENCY, chargesGst, currencyCodeOf, MAX_EXCHANGE_RATE, rateDecimals, roundRate } from '@/lib/currencies';

/** Same line items as opportunities (Jira CRM-111): see lineItem.schema.ts. A quotation needs at least one. */
export const quotationLineItemsSchema = lineItemListSchema({ required: true, record: 'quotation' });

export const quotationFormSchema = z.object({
    // ── Tab 1: Overview ───────────────────────────────────────────
    // Set by the server only (CRM-246); the form shows it locked.
    quoteStage: configurableOption('Quote Stage', 'Draft'),
    quotationDate: requiredString('Quotation Date'),
    validUntil: requiredString('Valid Until Date'),
    // Terms, Payment Terms and Validation Period are required by the form configuration (admin-relaxable).
    termsAndCondition: optionalString,
    termsAndConditionDescription: optionalLongText,
    assignedTo: requiredString('Assigned Representative'),

    company: requiredString('Company'),
    validationPeriod: optionalString,
    paymentTerms: optionalString,
    paymentTermsDescription: optionalLongText,
    preparedFor: requiredString('Prepared For'),
    // Starts as the opportunity's; editable, and the line items follow it (CRM-253). Required by the form configuration.
    productCategory: z.array(z.string()).default([]),

    // ── Tab 2: Line Items ─────────────────────────────────────────
    // An ISO code (CRM-291); rupees when none is picked.
    currency: optionalString.default(BASE_CURRENCY),
    // Rupees for one unit of the currency (CRM-291): 1 for INR, required for any other currency.
    exchangeRate: z.number().nullish(),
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
    // Read-only (CRM-207): the organization's GST Number, checked where the organization is saved.
    gstNumber: optionalString,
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
    const rateIssue = chargesGst(data.currency) ? null : exchangeRateIssue(data.exchangeRate, currencyCodeOf(data.currency));
    if (rateIssue) ctx.addIssue({ code: 'custom', path: ['exchangeRate'], message: rateIssue });
});

/** What is wrong with a typed exchange rate (rupees for one unit of `code`), or null. Same limits as the API. */
export function exchangeRateIssue(rate: number | null | undefined, code: string): string | null {
    if (rate === null || rate === undefined || !Number.isFinite(rate) || rate <= 0) return `Enter the exchange rate: rupees for 1 ${code}.`;
    if (rate > MAX_EXCHANGE_RATE) return 'Exchange Rate is too large.';
    if (roundRate(rate) !== rate) return `Exchange Rate can have at most ${rateDecimals(rate)} decimals.`;
    return null;
}

export type QuotationFormSchemaType = z.infer<typeof quotationFormSchema>;

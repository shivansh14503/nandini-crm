/**
 * Quotation form defaults: the address and customer fields a new quotation or a revision takes from its opportunity's
 * organization and contact. Kept out of services/quotation.service.ts so the Quotations list doesn't load the state
 * lists of the address master (code review P6).
 */
import type { Opportunity } from '@/types/opportunity.types';
import type { ExtendedOrganization } from '@/types/organization.types';
import type { Contact } from '@/types/contact.types';
import type { QuotationFormData, QuotationLineItem } from '@/types/quotation.types';
import { DEFAULT_CURRENCY, toGstType, toLineItem, toRoundOff, totalsOf } from '@/lib/line-items';
import { TERMS_TEMPLATE_DESCRIPTIONS, PAYMENT_TERMS_DESCRIPTIONS } from '@/types/quotation.types';
import { DEFAULT_COUNTRY_CODE } from '@/data/countryMaster';
import { normalizeLegacyStateName } from '@/data/addressMaster';
import { normalizeCountryValue } from '@/utils/address';
import { businessToday } from '@/utils/businessClock';
import { addDays, isDay } from '@/utils/zonedTime';

/** Billing / shipping address for a quote, taken from the opportunity's organization (loaded by the caller). */
export function resolveQuoteAddress(org?: ExtendedOrganization): {
    hasCompleteAddress: boolean;
    billingStreet: string;
    billingCity: string;
    billingState: string;
    billingPostalCode: string;
    billingCountry: string;
    shippingStreet: string;
    shippingCity: string;
    shippingState: string;
    shippingPostalCode: string;
    shippingCountry: string;
} {
    const billingStreet = (org?.billingAddress || '').trim();
    const billingCity = (org?.billingCity || '').trim();
    const billingCountry = normalizeCountryValue(org?.billingCountry);
    const billingState = normalizeLegacyStateName(org?.billingState, billingCountry);
    const billingPostalCode = (org?.billingPostalCode || '').trim();

    const shippingStreet = (org?.shippingAddress || billingStreet).trim();
    const shippingCity = (org?.shippingCity || billingCity).trim();
    const shippingCountry = normalizeCountryValue(org?.shippingCountry || billingCountry);
    const shippingState = normalizeLegacyStateName(org?.shippingState || billingState, shippingCountry);
    const shippingPostalCode = (org?.shippingPostalCode || billingPostalCode).trim();

    const hasCompleteAddress = Boolean(
        billingStreet && billingCity && billingState && billingPostalCode
    );

    return {
        hasCompleteAddress,
        billingStreet,
        billingCity,
        billingState,
        billingPostalCode,
        billingCountry,
        shippingStreet,
        shippingCity,
        shippingState,
        shippingPostalCode,
        shippingCountry,
    };
}

/** Valid Until: the Quotation Date plus the validation period (30 days without one), in whole calendar days. '' without a date. */
export function validUntilFor(quotationDate: string | undefined, validationPeriod: string | undefined): string {
    const from = (quotationDate ?? '').slice(0, 10);
    return isDay(from) ? addDays(from, parseInt(validationPeriod || '30', 10) || 30) : '';
}

/**
 * Pre-populates Quotation form defaults from a source Opportunity and its linked Account/Contact.
 */
export function buildQuotationDefaultsFromOpportunity(
    opportunity: Opportunity,
    organization?: ExtendedOrganization,
    contact?: Contact
): QuotationFormData {
    const addr = resolveQuoteAddress(organization);
    const today = businessToday();

    // The opportunity's lines, as they are (same fields on both); none starts the quote on one empty line.
    const mappedLineItems: QuotationLineItem[] = (opportunity.lineItems ?? []).map((item) => toLineItem({ ...item }));


    return {
        // Tab 1: Overview
        quoteStage: 'Draft',
        quotationDate: today,
        validUntil: addDays(today, 30),
        termsAndCondition: 'Standard Terms & Conditions',
        termsAndConditionDescription: TERMS_TEMPLATE_DESCRIPTIONS['Standard Terms & Conditions'],
        assignedTo: opportunity.assignedTo || '',

        company: 'Nandini Infosystems',
        validationPeriod: '30 Days',
        paymentTerms: '50% Advance & 50% on Delivery',
        paymentTermsDescription: PAYMENT_TERMS_DESCRIPTIONS['50% Advance & 50% on Delivery'],
        preparedFor: '',
        // Shown read-only; the server copies it from the opportunity when the quotation is saved.
        productCategory: opportunity.productCategory ?? [],

        // Tab 2: Line Items
        // Opportunities have no currency (₹); the quotation's can be changed on its Line Items tab.
        currency: DEFAULT_CURRENCY,
        exchangeRate: 1,
        lineItems: mappedLineItems,
        lumpSumDiscount: opportunity.lumpSumDiscount || 0,
        roundOff: toRoundOff(opportunity.roundOff),
        // The opportunity's GST split until the quotation's own address is checked (the Line Items editor does it).
        gstType: toGstType(opportunity.gstType),
        // Recomputed from the lines, exactly as the API checks them.
        ...totalsOf(mappedLineItems, { lumpSumDiscount: opportunity.lumpSumDiscount || 0, roundOff: opportunity.roundOff, gstType: opportunity.gstType }),

        // Tab 3: Address Information
        organizationName: opportunity.organizationName,
        organizationId: opportunity.organizationId || organization?.id,
        contact: opportunity.contact,
        contactId: opportunity.contactId || contact?.id,
        contactNumber: opportunity.contactNumber || contact?.mobile || '',
        mailingName: organization?.mailingName || opportunity.organizationName,
        gstNumber: organization?.gstNumber || '',
        contactEmail: opportunity.contactEmail || contact?.emailAddress?.[0]?.email || '',

        billingAddress: addr.billingStreet,
        billingCity: addr.billingCity,
        billingState: addr.billingState || '',
        billingPostalCode: addr.billingPostalCode,
        billingCountry: addr.billingCountry || DEFAULT_COUNTRY_CODE,

        shippingAddress: addr.shippingStreet,
        shippingCity: addr.shippingCity,
        shippingState: addr.shippingState || '',
        shippingPostalCode: addr.shippingPostalCode,
        shippingCountry: addr.shippingCountry || DEFAULT_COUNTRY_CODE,
        // The address is the organization's own billing and shipping address (shipping falls back to billing above).
        copyAddressFromBilling: false,

        // Aliases / Context
        opportunityId: opportunity.id,
        opportunityCode: opportunity.opportunityCode,
        quoteDate: today,
    };
}

/**
 * A revision's customer fields as its organization and contact are now (CRM-349): a quotation keeps a copy of them,
 * so a new version takes the records' current values instead of the copy the version it revises was saved with.
 * Only what the records hold: no organization (or contact) record leaves its fields as they were, and the address is
 * taken only when the organization has a complete one (otherwise the form keeps the quotation's, editable).
 */
export function currentCustomerValues(organization?: ExtendedOrganization | null, contact?: Contact | null): Partial<QuotationFormData> {
    const values: Partial<QuotationFormData> = {};
    if (organization) {
        values.organizationName = organization.organizationName;
        values.mailingName = organization.organizationName;
        values.gstNumber = organization.gstNumber?.trim() ?? '';
        const addr = resolveQuoteAddress(organization);
        if (addr.hasCompleteAddress) {
            Object.assign(values, {
                billingAddress: addr.billingStreet,
                billingCity: addr.billingCity,
                billingState: addr.billingState,
                billingPostalCode: addr.billingPostalCode,
                billingCountry: addr.billingCountry || DEFAULT_COUNTRY_CODE,
                shippingAddress: addr.shippingStreet,
                shippingCity: addr.shippingCity,
                shippingState: addr.shippingState,
                shippingPostalCode: addr.shippingPostalCode,
                shippingCountry: addr.shippingCountry || DEFAULT_COUNTRY_CODE,
                copyAddressFromBilling: false,
            } satisfies Partial<QuotationFormData>);
        }
    }
    if (contact) {
        values.contact = contact.name;
        if (contact.mobile) values.contactNumber = contact.mobile;
        const email = (contact.emailAddress?.find((e) => e.isPrimary) ?? contact.emailAddress?.[0])?.email;
        if (email) values.contactEmail = email;
    }
    return values;
}

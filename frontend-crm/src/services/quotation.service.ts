import type { Opportunity } from '../types/opportunity.types';
import type { ExtendedOrganization } from '../types/organization.types';
import type { Contact } from '../types/contact.types';
import type { Quotation, QuotationFormData, QuotationLineItem, QuotationVersion } from '../types/quotation.types';
import { DEFAULT_CURRENCY, toGstType, toLineItem, toRoundOff, totalsOf } from '../lib/line-items';
import { TERMS_TEMPLATE_DESCRIPTIONS, PAYMENT_TERMS_DESCRIPTIONS } from '../types/quotation.types';
import { createCrudService } from './base.service';
import { apiClient } from './apiClient';
import type { ApiResponse } from '../types/api.types';
import { createListQueryApi, type ListQuery, type ListSummary, type ListSummaryQuery, type ListView } from './listQuery.service';
import { DEFAULT_COUNTRY_CODE, normalizeLegacyStateName } from '../data/addressMaster';
import { normalizeCountryValue } from '../utils/address';
import { notifyCrmUpdate } from './crmSync';

/** Quick view pill of the Quotations list (`'all'` = none); the quote stage lives on the stage cards. */
export type QuotationListPill = 'high_value' | 'my_quotes';
/** The Quotations list has no built-in buckets: its cards are the quote stage scorecard (sent as `card`). */
export type QuotationListBucket = never;
export type QuotationListQuery = ListQuery<QuotationListPill, QuotationListBucket>;
export type QuotationListView = ListView<QuotationListPill, QuotationListBucket>;
export type QuotationListSummaryQuery = ListSummaryQuery<QuotationListPill>;
export type QuotationListSummary = ListSummary<QuotationListPill>;

const baseQuotationService = createCrudService<Quotation, QuotationFormData, Partial<QuotationFormData>>('/api/quotations');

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
    const billingStreet = (org?.billingStreet || org?.billingAddress || '').trim();
    const billingCity = (org?.billingCity || '').trim();
    const billingCountry = normalizeCountryValue(org?.billingCountry);
    const billingState = normalizeLegacyStateName(org?.billingState, billingCountry);
    const billingPostalCode = (org?.billingPostalCode || '').trim();

    const shippingStreet = (org?.shippingStreet || org?.shippingAddress || billingStreet).trim();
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

/**
 * Pre-populates Quotation form defaults from a source Opportunity and its linked Account/Contact.
 */
export function buildQuotationDefaultsFromOpportunity(
    opportunity: Opportunity,
    organization?: ExtendedOrganization,
    contact?: Contact
): QuotationFormData {
    const addr = resolveQuoteAddress(organization);
    const today = new Date().toISOString().split('T')[0];
    const validityDate = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];

    // The opportunity's lines, as they are (same fields on both); none starts the quote on one empty line.
    const mappedLineItems: QuotationLineItem[] = (opportunity.lineItems ?? []).map((item) => toLineItem({ ...item }));


    return {
        // Tab 1: Overview
        quoteStage: 'Draft',
        quotationDate: today,
        validUntil: validityDate,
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
        status: 'Draft',
        quoteDate: today,
        quotationSubject: '',
        notes: opportunity.remarks || '',
        termsAndConditions: TERMS_TEMPLATE_DESCRIPTIONS['Standard Terms & Conditions'],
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

/**
 * Creates a quotation for an opportunity. The API advances the opportunity to "Proposal/Price Quote" in the same
 * transaction (unless it is already closed), so the opportunity's cache is refreshed too.
 */
export async function createQuotationFromOpportunity(opportunityId: string, values: QuotationFormData): Promise<Quotation> {
    const quotation = await baseQuotationService.create({ ...values, opportunityId });
    notifyCrmUpdate('/api/opportunities', opportunityId);
    return quotation;
}

/**
 * "Revise Quotation" (Jira CRM-235): saves `values` as the next version of quotation `id` (`<original>-R<n>`). The
 * API moves `id` to Revised and may advance the opportunity, so both caches refresh.
 */
export async function reviseQuotation(id: string, values: QuotationFormData): Promise<Quotation> {
    const res = await apiClient.post<ApiResponse<Quotation>>(`/api/quotations/${encodeURIComponent(id)}/revise`, values);
    notifyCrmUpdate('/api/quotations', undefined, res.data);
    notifyCrmUpdate('/api/quotations', id);
    if (res.data.opportunityId) notifyCrmUpdate('/api/opportunities', res.data.opportunityId);
    return res.data;
}

/** Every version of quotation `id`'s revision chain the user may view, oldest first. */
export async function getQuotationVersions(id: string): Promise<QuotationVersion[]> {
    const res = await apiClient.get<ApiResponse<QuotationVersion[]>>(`/api/quotations/${encodeURIComponent(id)}/versions`);
    return res.data;
}

export const quotationService = {
    ...baseQuotationService,
    /** Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids, /count, /rows). */
    ...createListQueryApi<Quotation, QuotationListPill, QuotationListBucket>('/api/quotations'),
    buildQuotationDefaultsFromOpportunity,
    createQuotationFromOpportunity,
    resolveQuoteAddress,
    currentCustomerValues,
    revise: reviseQuotation,
    versions: getQuotationVersions,
};

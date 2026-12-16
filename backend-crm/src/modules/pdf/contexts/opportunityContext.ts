import { prisma } from '../../../config/prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { joinSerials, splitSerials } from '../../opportunities/opportunity.tallySerials.js';
import { HttpError } from '../../../utils/httpError.js';
import { decimalToNumber, parseCustomFields, parseStringArray, text } from '../../../utils/mappers.js';
import type { AuthUser } from '../../../types/user.types.js';
import { assertRecordAccess } from '../../shared/accessControl.js';
import { lineItemsInclude } from '../../shared/lineItems.js';
import { toDiscountType, toGstType } from '../../shared/lineItemMath.js';
import { shownNumberModules } from '../../document-series/documentSeries.service.js';
import { companyService } from '../../company-settings/company.service.js';
import { BASE_CURRENCY } from '../../currencies/currency.catalog.js';
import type { PdfContext, PdfSampleKey } from '../pdf.types.js';
import { SAMPLE_QUOTATION, sampleQuotationSource } from '../sampleContext.js';
import { ownerName, type ContextBuildInput, type PdfModuleAdapter, type RecordMeta, type PdfRecordAccess } from './contextTypes.js';
import { assembleQuotationContext, issuerBranding, sampleCustomValues, type QuotationSource } from './quotationContext.js';
import {
    amountValue,
    dateValue,
    formatRecordValues,
    latestOf,
    listValue,
    NO_ADDRESS,
    SAMPLE_BANK_ACCOUNTS,
    wallClockValue,
    type RecordValue,
} from './recordContext.js';

/**
 * OPPORTUNITY context (CRM-442): an opportunity prints like a quotation without terms (its products as line items, the
 * same totals, GST and amount in words, in rupees) from the principal company, with its own values under `opportunity`.
 * Its organization's GST Number and addresses print with the Customer; each line also carries its Tally Serial No.
 */

export interface OpportunitySource {
    /** The quotation-shaped part: company, customer, addresses, sales person, line items and totals. */
    base: QuotationSource;
    values: Record<string, RecordValue>;
}

/** The quotation's own fields an opportunity doesn't have: blank, so nothing prints them. */
const NO_QUOTATION_FIELDS = { code: '', subject: '', date: null, validUntil: null, stage: '', opportunityCode: '', preparedFor: '', otherRef: '', validationPeriod: '', issuingCompany: '', remarks: '' };
const NO_TERMS = { paymentTerms: '', paymentTermsDescription: '', termsAndCondition: '', termsAndConditionDescription: '' };

export function assembleOpportunityContext(source: OpportunitySource, input: ContextBuildInput): PdfContext {
    const { quotation: _quotation, raw: quotationRaw, ...ctx } = assembleQuotationContext(source.base, input);
    const { record, raw } = formatRecordValues('opportunity', source.base.id, source.values, input.formats);
    // Only the totals' and custom fields' raw values (the quotation's own dates are blank here).
    const kept = Object.fromEntries(Object.entries(quotationRaw ?? {}).filter(([path]) => !path.startsWith('quotation.') && !path.startsWith('record.')));
    return { ...ctx, record, opportunity: record, raw: { ...kept, ...raw } };
}

// ─── Database loader ────────────────────────────────────────────────────────────

const notFound = () => HttpError.notFound('Opportunity not found');

export const LINE_PRODUCT_COLUMNS = { productCode: true, hsnCode: true, productCategory: true, type: true, manufacturer: true, customDataJson: true } as const;

async function loadRecordMeta(recordId: string, user: AuthUser, access: PdfRecordAccess = 'view'): Promise<RecordMeta> {
    const row = await prisma.opportunity.findFirst({
        where: { id: recordId, isDeleted: false },
        select: { id: true, opportunityCode: true, opportunityName: true, organizationName: true, contact: true, updatedAt: true, assignedTo: true, createdBy: true, organization: { select: { updatedAt: true } } },
    });
    if (!row) throw notFound();
    assertRecordAccess(user, row, 'opportunities', access);
    const [shown, products, owner, principal] = await Promise.all([
        shownNumberModules(),
        // The Product columns print the catalog's current values, so editing a line's product changes the PDF too.
        prisma.product.aggregate({ where: { opportunityLineItems: { some: { opportunityId: row.id } } }, _max: { updatedAt: true } }),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: { signatureAssetKey: true, fullName: true } }) : null,
        companyService.principalIssuer(),
    ]);
    const number = shown.has('opportunity') ? row.opportunityCode : '';
    const who = row.organizationName || row.contact;
    return {
        id: row.id,
        updatedAt: latestOf(row.updatedAt, row.organization?.updatedAt, products._max.updatedAt),
        fileName: { number, customer: who, organization: row.organizationName ?? '', contact: row.contact ?? '', title: row.opportunityName ?? '', owner: ownerName(row.assignedTo, owner) },
        title: [number, row.opportunityName, who].filter(Boolean).join(' · ') || 'Opportunity',
        branding: issuerBranding(principal),
        ...(owner?.signatureAssetKey ? { signatureAssetKey: owner.signatureAssetKey } : {}),
    };
}

/** What an opportunity's PDF reads of it: its lines (with their products) and its organization's addresses. */
export const OPPORTUNITY_SOURCE_INCLUDE = {
    lineItems: { ...lineItemsInclude, include: { product: { select: LINE_PRODUCT_COLUMNS } } },
    organization: {
        select: {
            mailingName: true,
            gstNumber: true,
            copyAddressFromBilling: true,
            billingAddress: true,
            billingStreet: true,
            billingCity: true,
            billingState: true,
            billingPostalCode: true,
            billingCountry: true,
            shippingAddress: true,
            shippingStreet: true,
            shippingCity: true,
            shippingState: true,
            shippingPostalCode: true,
            shippingCountry: true,
        },
    },
} satisfies Prisma.OpportunityInclude;

export type OpportunitySourceRow = Prisma.OpportunityGetPayload<{ include: typeof OPPORTUNITY_SOURCE_INCLUDE }>;

async function loadSource(recordId: string): Promise<OpportunitySource> {
    const row = await prisma.opportunity.findFirst({ where: { id: recordId, isDeleted: false }, include: OPPORTUNITY_SOURCE_INCLUDE });
    if (!row) throw notFound();
    return opportunitySourceOf(row);
}

/** The PDF source of a loaded opportunity (also what a sub-opportunity prints its parent's details from, CRM-474). */
export async function opportunitySourceOf(row: OpportunitySourceRow): Promise<OpportunitySource> {
    const [shown, user, issuer] = await Promise.all([
        shownNumberModules(),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: { username: true, fullName: true, phone: true, email: true, signatureAssetKey: true } }) : null,
        companyService.principalIssuer(),
    ]);
    const org = row.organization;
    const billing = org
        ? { street: text(org.billingStreet || org.billingAddress), city: text(org.billingCity), state: text(org.billingState), postalCode: text(org.billingPostalCode), country: text(org.billingCountry) }
        : NO_ADDRESS;
    return {
        base: {
            id: row.id,
            ...NO_QUOTATION_FIELDS,
            issuer,
            currency: BASE_CURRENCY,
            exchangeRate: 1,
            organizationName: row.organizationName,
            mailingName: text(org?.mailingName),
            gstNumber: text(org?.gstNumber),
            contactName: row.contact,
            contactMobile: text(row.contactNumber),
            contactEmail: text(row.contactEmail),
            billing,
            shipping: !org
                ? NO_ADDRESS
                : org.copyAddressFromBilling
                  ? billing
                  : { street: text(org.shippingStreet || org.shippingAddress), city: text(org.shippingCity), state: text(org.shippingState), postalCode: text(org.shippingPostalCode), country: text(org.shippingCountry) },
            salesPerson: {
                username: row.assignedTo,
                fullName: user?.fullName || row.assignedTo,
                phone: text(user?.phone),
                email: text(user?.email),
                signatureAssetKey: text(user?.signatureAssetKey),
            },
            totals: {
                totalAmount: decimalToNumber(row.totalAmount),
                totalDiscount: decimalToNumber(row.totalDiscount),
                lumpSumDiscount: decimalToNumber(row.lumpSumDiscount),
                subtotal: decimalToNumber(row.subtotal),
                actualBeforeTax: decimalToNumber(row.actualBeforeTax),
                gstType: toGstType(row.gstType),
                totalTax: decimalToNumber(row.totalTax),
                roundOff: row.roundOff,
                roundOffAmount: decimalToNumber(row.roundOffAmount),
                grandTotal: decimalToNumber(row.grandTotal),
            },
            terms: NO_TERMS,
            lineItems: row.lineItems.map((item) => ({
                product: item.product
                    ? {
                          productCode: shown.has('product') ? item.product.productCode : '',
                          hsnCode: text(item.product.hsnCode),
                          productCategory: text(item.product.productCategory),
                          type: text(item.product.type),
                          manufacturer: text(item.product.manufacturer),
                          customValues: parseCustomFields(item.product.customDataJson),
                      }
                    : null,
                productName: item.productName,
                description: text(item.description),
                note: text(item.note),
                quantity: decimalToNumber(item.quantity),
                rate: decimalToNumber(item.rate),
                grossAmount: decimalToNumber(item.grossAmount),
                discount: decimalToNumber(item.discount),
                discountType: toDiscountType(item.discountType),
                discountAmount: decimalToNumber(item.discountAmount),
                taxRate: item.taxRate,
                taxableAmount: decimalToNumber(item.taxableAmount),
                tallySerialNo: joinSerials(splitSerials(item.tallySerialNo)),
            })),
            customValues: parseCustomFields(row.customDataJson),
        },
        values: {
            opportunityCode: shown.has('opportunity') ? row.opportunityCode : '',
            // A sub-opportunity's own number (CRM-474); blank on the opportunity itself.
            subOpportunityCode: '',
            opportunityName: text(row.opportunityName),
            createdAt: dateValue(row.createdAt),
            organizationName: row.organizationName,
            contact: row.contact,
            contactNumber: text(row.contactNumber),
            contactEmail: text(row.contactEmail),
            type: text(row.type),
            leadSource: text(row.leadSource),
            referredBy: text(row.referredBy),
            partnerCompany: text(row.partnerCompany),
            leadGivenBy: text(row.leadGivenBy),
            salesStage: row.salesStage,
            actualBeforeTax: amountValue(decimalToNumber(row.actualBeforeTax)),
            advanceAmount: amountValue(row.advanceAmount === null ? null : decimalToNumber(row.advanceAmount)),
            followupType: text(row.followupType),
            customerResponse: text(row.customerResponse),
            nextFollowupDate: wallClockValue(row.nextFollowupDate, text(row.nextFollowupTime)),
            productCategory: listValue(parseStringArray(row.productCategoryJson)),
            remarks: text(row.remarks),
            description: text(row.description),
            invoiceNo: text(row.invoiceNo),
            invoiceDate: dateValue(row.invoiceDate),
        },
    };
}

export async function buildOpportunityPdfContext(recordId: string, input: ContextBuildInput): Promise<PdfContext> {
    return assembleOpportunityContext(await loadSource(recordId), input);
}

// ─── Preview samples ────────────────────────────────────────────────────────────

const SAMPLE_SERIALS = ['765432109', '765432110', '', '765432111'];

/** The opportunity's values; `sparse` keeps only its number, stage and customer. */
function sampleValues(sample: PdfSampleKey, actualBeforeTax: number): Record<string, RecordValue> {
    const values: Record<string, RecordValue> = {
        opportunityCode: 'OP-00117',
        subOpportunityCode: '',
        opportunityName: 'Tally renewal and cloud move',
        createdAt: dateValue('2026-11-05'),
        organizationName: SAMPLE_QUOTATION.organizationName,
        contact: SAMPLE_QUOTATION.contactName,
        contactNumber: SAMPLE_QUOTATION.contactMobile,
        contactEmail: SAMPLE_QUOTATION.contactEmail,
        type: 'New Business',
        leadSource: 'Reference',
        referredBy: '',
        partnerCompany: '',
        leadGivenBy: '',
        salesStage: 'Proposal',
        actualBeforeTax: amountValue(actualBeforeTax),
        advanceAmount: amountValue(null),
        followupType: 'Call',
        customerResponse: 'Reviewing the proposal',
        nextFollowupDate: wallClockValue('2026-11-24', '11:30'),
        productCategory: listValue(['Tally Prime', 'Tally on Cloud']),
        remarks: 'Customer wants the cloud move done before the year-end closing.',
        description: '',
        invoiceNo: '',
        invoiceDate: dateValue(null),
    };
    if (sample !== 'sparse') return values;
    const keep = ['opportunityCode', 'createdAt', 'organizationName', 'contact', 'salesStage', 'actualBeforeTax'];
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, keep.includes(key) ? value : typeof value === 'string' ? '' : value]));
}

/**
 * The sample quotation's lines and totals as an opportunity (in rupees, without terms), each line with a serial and its
 * product showing `productValues` in its custom fields.
 */
export function sampleOpportunitySource(customValues: Record<string, unknown>, productValues: Record<string, unknown>, sample: PdfSampleKey): OpportunitySource {
    const lineItems = SAMPLE_QUOTATION.lineItems.map((item) => ({ ...item, product: item.product ? { ...item.product, customValues: productValues } : null }));
    // An opportunity is always in rupees: the `foreign` sample is the standard one.
    const quote = sampleQuotationSource({ ...SAMPLE_QUOTATION, lineItems, customValues: {} }, sample === 'foreign' ? 'standard' : sample);
    const base: QuotationSource = {
        ...quote,
        ...NO_QUOTATION_FIELDS,
        currency: BASE_CURRENCY,
        exchangeRate: 1,
        bankAccounts: sample === 'noBank' || sample === 'sparse' ? [] : SAMPLE_BANK_ACCOUNTS,
        terms: NO_TERMS,
        lineItems: quote.lineItems.map((line, i) => ({ ...line, tallySerialNo: sample === 'sparse' ? '' : (SAMPLE_SERIALS[i % SAMPLE_SERIALS.length] ?? '') })),
        customValues: sample === 'sparse' ? {} : customValues,
    };
    return { base, values: sampleValues(sample, base.totals.actualBeforeTax) };
}

export function buildSampleOpportunityContext(input: ContextBuildInput, sample: PdfSampleKey = 'standard'): PdfContext {
    return assembleOpportunityContext(sampleOpportunitySource(sampleCustomValues(input.customFields), sampleCustomValues(input.productCustomFields), sample), input);
}

export const opportunityPdfAdapter = {
    auditEntityType: 'Opportunity',
    fileNameDocument: 'OPPORTUNITY',
    loadRecordMeta,
    buildContext: buildOpportunityPdfContext,
    buildSampleContext: buildSampleOpportunityContext,
} satisfies PdfModuleAdapter;

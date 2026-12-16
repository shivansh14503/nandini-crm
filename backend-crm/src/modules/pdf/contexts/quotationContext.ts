import { prisma } from '../../../config/prisma.js';
import { HttpError } from '../../../utils/httpError.js';
import { decimalToNumber, parseCustomFields, text } from '../../../utils/mappers.js';
import type { AuthUser } from '../../../types/user.types.js';
import { assertRecordAccess } from '../../shared/accessControl.js';
import { lineItemsInclude } from '../../shared/lineItems.js';
import { GST_TYPE_LABELS, lineItemSummary, lineItemTaxes, parseTaxRate, roundMoney, summaryTaxLines, sumTax, toDiscountType, toGstType, type GstType, type LineItemTax } from '../../shared/lineItemMath.js';
import { shownNumberModules } from '../../document-series/documentSeries.service.js';
import { groupingLocale, type DisplayFormats } from '../../company-formats/core/displayFormats.js';
import { companyService, type BankAccountDto, type IssuerDetails } from '../../company-settings/company.service.js';
import type { CustomFieldMeta } from '../fieldRegistry.js';
import { amountInWords, dayOf, formatCurrency, formatDate, formatDateTime, formatNumber } from '../format.js';
import { BASE_CURRENCY, chargesGst, currencyCodeOf, currencyLabel, rateDecimals } from '../../currencies/currency.catalog.js';
import type { PdfAddress, PdfContext, PdfGstRate, PdfLineItem } from '../pdf.types.js';
import type { IssuerBranding } from '../document/branding.js';
import type { RawFieldValue } from '../document/fieldFormat.js';
import { ownerName, type ContextBuildInput, type PdfModuleAdapter, type RecordMeta, type PdfRecordAccess } from './contextTypes.js';

/**
 * QUOTATION context. `assembleQuotationContext` is pure (plain source DTO in, plain context out) and is
 * shared by the database loader below and the sample context used for previews without a record.
 */

/** The Product Catalog row a line item is linked to (what its Product columns print). */
export interface QuotationLineProduct {
    /** Blank while product numbers aren't shown (no Document Series for products). */
    productCode: string;
    hsnCode: string;
    productCategory: string;
    type: string;
    manufacturer: string;
    customValues: Record<string, unknown>;
}

export interface QuotationSourceLineItem {
    /** Null / missing for a typed product that isn't in the catalog. */
    product?: QuotationLineProduct | null;
    productName: string;
    description: string;
    note: string;
    quantity: number;
    rate: number;
    grossAmount: number;
    discount: number;
    /** `percentage` (the default) or `amount`. */
    discountType?: string;
    discountAmount: number;
    taxRate: string;
    taxableAmount: number;
    /** An opportunity line's Tally Serial No (CRM-390); quotation lines have none. */
    tallySerialNo?: string;
}

export interface QuotationSource {
    id: string;
    code: string;
    subject: string;
    date: Date | string | null;
    validUntil: Date | string | null;
    stage: string;
    opportunityCode: string;
    preparedFor: string;
    otherRef: string;
    validationPeriod: string;
    issuingCompany: string;
    /**
     * The details of the company the quotation is issued from (Admin › Company Details, Jira CRM-195); null/absent
     * when its Issuing Company is none of our companies. Filled fields print instead of the template's company details.
     */
    issuer?: IssuerDetails | null;
    /** Bank accounts printed when there is no issuer (the template preview's sample accounts). */
    bankAccounts?: BankAccountDto[];
    /** ISO code (`INR`, `USD`; CRM-291). */
    currency: string;
    /** Rupees for one unit of the currency (1 for INR); null when not recorded (older quotations). */
    exchangeRate: number | null;
    remarks: string;
    organizationName: string;
    mailingName: string;
    gstNumber: string;
    contactName: string;
    contactMobile: string;
    contactEmail: string;
    billing: Omit<PdfAddress, 'full'>;
    shipping: Omit<PdfAddress, 'full'>;
    /** `signatureAssetKey`: the sales person's signature image (My Profile, CRM-428); '' when none. */
    salesPerson: { fullName: string; phone: string; email: string; username: string; signatureAssetKey: string };
    totals: {
        totalAmount: number;
        totalDiscount: number;
        lumpSumDiscount: number;
        /** Total Taxable Amount. */
        subtotal: number;
        actualBeforeTax: number;
        /** IGST / CGST_SGST as saved; null = plain GST. */
        gstType: GstType | null;
        totalTax: number;
        roundOff: boolean;
        roundOffAmount: number;
        grandTotal: number;
    };
    terms: { paymentTerms: string; paymentTermsDescription: string; termsAndCondition: string; termsAndConditionDescription: string };
    lineItems: QuotationSourceLineItem[];
    customValues: Record<string, unknown>;
}

export function buildAddress(parts: Omit<PdfAddress, 'full'>): PdfAddress {
    const cityLine = [parts.city, parts.state].filter(Boolean).join(', ');
    const cityWithPin = [cityLine, parts.postalCode].filter(Boolean).join(' - ');
    const full = [parts.street, cityWithPin, parts.country].filter((p) => p && p.trim()).join('\n');
    return { ...parts, full };
}

export function formatCustomValue(value: unknown, fieldType: string, currency: string, formats: DisplayFormats): string {
    if (value === null || value === undefined) return '';
    if (Array.isArray(value)) return value.map((v) => String(v)).join(', ');
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (fieldType === 'date') return formatDate(value, formats);
    if (fieldType === 'amount') return formatCurrency(value, currency, formats);
    if (fieldType === 'number') return formatNumber(value, 2, formats);
    if (fieldType === 'percentage') return `${formatNumber(value, 2, formats)}%`;
    if (fieldType === 'checkbox') return value === 'true' || value === 1 ? 'Yes' : 'No';
    // A "Record link" value prints the linked record's name (CRM-395).
    if (fieldType === 'recordlink') return typeof value === 'object' && typeof (value as { label?: unknown }).label === 'string' ? (value as { label: string }).label : '';
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
}


/** One printable bank account (`company.bankAccounts[]`, `company.bank.*`): blank fields are ''. */
export type PdfBankAccount = Omit<BankAccountDto, 'id' | 'isActive'>;

const BLANK_BANK: PdfBankAccount = { accountName: '', bankName: '', accountNo: '', ifscCode: '', typeOfAccount: '', bankAddress: '', upiId: '', swiftCode: '', isDefault: false };

/**
 * The issuing company's active bank accounts (Jira CRM-350): `bankAccounts` in order for the Bank Details block, and
 * `bank` = the default account for the Company Bank fields (blank when there is none).
 */
export function bankContext(accounts: readonly BankAccountDto[]): { bankAccounts: PdfBankAccount[]; bank: PdfBankAccount } {
    const list = accounts
        .filter((a) => a.isActive)
        .map(({ id: _id, isActive: _active, ...rest }) => rest);
    return { bankAccounts: list, bank: list.find((a) => a.isDefault) ?? list[0] ?? BLANK_BANK };
}

export function assembleQuotationContext(source: QuotationSource, input: ContextBuildInput): PdfContext {
    const currency = currencyCodeOf(source.currency);
    const { formats } = input;
    const money = (value: number) => formatCurrency(value, currency, formats);
    const number = (value: number) => formatNumber(value, 2, formats);
    // Only quotations in rupees charge GST (CRM-291): in another currency the GST column and rows are left out.
    const gst = chargesGst(currency);

    const t = source.totals;
    // Each line's share of the GST, adding up exactly to the totals' (none in another currency).
    const lineTaxes: LineItemTax[] = gst ? lineItemTaxes(source.lineItems, { lumpSumDiscount: t.lumpSumDiscount, gstType: t.gstType }) : [];
    const rateText = (percent: number) => `${Number(percent.toFixed(4))}%`;
    const moneyOrDash = (value: number) => (value ? money(value) : '-');

    const lineItems: PdfLineItem[] = source.lineItems.map((item, index) => {
        const tax = lineTaxes[index] ?? { igst: 0, cgst: 0, sgst: 0, tax: 0 };
        const rate = parseTaxRate(item.taxRate);
        const split = gst && t.gstType === 'CGST_SGST';
        const product = item.product ?? null;
        const productCustom: Record<string, string> = {};
        for (const field of input.productCustomFields) {
            // Product amounts are in rupees whatever the quotation's currency.
            productCustom[field.fieldKey] = product ? formatCustomValue(product.customValues[field.fieldKey], field.fieldType, BASE_CURRENCY, formats) : '';
        }
        return {
            srNo: index + 1,
            productName: item.productName,
            description: item.description,
            note: item.note,
            quantity: item.quantity,
            quantityFormatted: number(item.quantity),
            rate: item.rate,
            rateFormatted: money(item.rate),
            grossAmount: item.grossAmount,
            grossAmountFormatted: money(item.grossAmount),
            discount: item.discount,
            discountType: toDiscountType(item.discountType),
            discountAmount: item.discountAmount,
            // A percentage shows as `10%`, an amount as the money it takes off the line.
            discountFormatted: !item.discount ? '-' : toDiscountType(item.discountType) === 'amount' ? money(item.discountAmount) : `${number(item.discount)}%`,
            discountAmountFormatted: moneyOrDash(item.discountAmount),
            taxRate: item.taxRate,
            taxableAmount: item.taxableAmount,
            taxableAmountFormatted: money(item.taxableAmount),
            productCode: product?.productCode ?? '',
            hsnCode: product?.hsnCode ?? '',
            productCategory: product?.productCategory ?? '',
            productType: product?.type ?? '',
            manufacturer: product?.manufacturer ?? '',
            productCustom,
            tallySerialNo: item.tallySerialNo ?? '',
            gstAmount: tax.tax,
            gstAmountFormatted: gst ? moneyOrDash(tax.tax) : '',
            cgst: tax.cgst,
            cgstFormatted: gst ? moneyOrDash(tax.cgst) : '',
            sgst: tax.sgst,
            sgstFormatted: gst ? moneyOrDash(tax.sgst) : '',
            igst: tax.igst,
            igstFormatted: gst ? moneyOrDash(tax.igst) : '',
            cgstRate: split ? rateText(rate / 2) : '',
            sgstRate: split ? rateText(rate / 2) : '',
            igstRate: gst && !split ? rateText(rate) : '',
            amountWithGst: gst ? roundMoney(item.taxableAmount + tax.tax) : 0,
            amountWithGstFormatted: gst ? money(roundMoney(item.taxableAmount + tax.tax)) : '',
        };
    });

    // The GST rows ("Add: IGST", or "Add: CGST" and "Add: SGST", combined over every rate), recomputed from the saved lines with the saved options.
    const summary = lineItemSummary(source.lineItems, { lumpSumDiscount: t.lumpSumDiscount, roundOff: t.roundOff, gstType: t.gstType });
    const taxRows = gst ? summaryTaxLines(summary.taxes, t.gstType).map((line) => ({ ...line, amountFormatted: money(line.amount) })) : [];
    const signed = (value: number) => (value > 0 ? `+ ${money(value)}` : value < 0 ? `- ${money(-value)}` : money(0));
    // GST by rate, for Table blocks (CRM-371): the same per-rate figures the totals add up, split the same way.
    const splitTotals = t.gstType === 'CGST_SGST';
    const gstRates: PdfGstRate[] = gst
        ? summary.taxes.map((row) => ({
              taxRate: rateText(row.rate),
              taxableAmount: row.taxableValue,
              taxableAmountFormatted: money(row.taxableValue),
              cgstRate: splitTotals ? rateText(row.rate / 2) : '',
              cgst: row.cgst,
              cgstFormatted: splitTotals ? money(row.cgst) : '',
              sgstRate: splitTotals ? rateText(row.rate / 2) : '',
              sgst: row.sgst,
              sgstFormatted: splitTotals ? money(row.sgst) : '',
              igstRate: splitTotals ? '' : rateText(row.rate),
              igst: row.igst,
              igstFormatted: splitTotals ? '' : money(row.igst),
              gstAmount: row.tax,
              gstAmountFormatted: money(row.tax),
              amountWithGst: roundMoney(row.taxableValue + row.tax),
              amountWithGstFormatted: money(roundMoney(row.taxableValue + row.tax)),
          }))
        : [];
    const igst = sumTax(summary.taxes, 'igst');
    const cgst = sumTax(summary.taxes, 'cgst');
    const sgst = sumTax(summary.taxes, 'sgst');
    const totals = {
        ...t,
        totalAmountFormatted: money(t.totalAmount),
        totalDiscountFormatted: money(t.totalDiscount),
        lumpSumDiscountFormatted: money(t.lumpSumDiscount),
        subtotalFormatted: money(t.subtotal),
        actualBeforeTaxFormatted: money(t.actualBeforeTax),
        gstTypeLabel: t.gstType ? GST_TYPE_LABELS[t.gstType] : 'GST',
        taxes: t.totalTax,
        taxRows,
        igst,
        cgst,
        sgst,
        igstFormatted: money(igst),
        cgstFormatted: money(cgst),
        sgstFormatted: money(sgst),
        totalTaxFormatted: money(t.totalTax),
        roundOffAmountFormatted: signed(t.roundOffAmount),
        grandTotalFormatted: money(t.grandTotal),
        amountInWords: amountInWords(t.grandTotal, currency, formats),
        chargesGst: gst,
        hasDiscount: t.totalDiscount > 0,
        hasLumpSumDiscount: t.lumpSumDiscount > 0,
    };

    // Dates and numbers before formatting, by field path: what a field's own format options work from (CRM-418).
    const raw: Record<string, RawFieldValue> = {};
    const rawDate = (path: string, value: unknown) => {
        const day = dayOf(value);
        if (day) raw[path] = { kind: 'date', value: day };
    };
    for (const prefix of ['quotation', 'record']) {
        rawDate(`${prefix}.date`, source.date);
        rawDate(`${prefix}.validUntil`, source.validUntil);
    }
    for (const key of ['totalAmount', 'totalDiscount', 'lumpSumDiscount', 'subtotal', 'actualBeforeTax', 'totalTax', 'roundOffAmount', 'grandTotal'] as const) {
        raw[`totals.${key}Formatted`] = { kind: 'amount', value: t[key] };
    }
    Object.assign(raw, { 'totals.igstFormatted': { kind: 'amount', value: igst }, 'totals.cgstFormatted': { kind: 'amount', value: cgst }, 'totals.sgstFormatted': { kind: 'amount', value: sgst } });

    const custom: Record<string, string> = {};
    const customList: PdfContext['customList'] = [];
    for (const field of input.customFields) {
        const stored = source.customValues[field.fieldKey];
        const value = formatCustomValue(stored, field.fieldType, currency, formats);
        if (field.fieldType === 'date') rawDate(`custom.${field.fieldKey}`, stored);
        else if (value && (field.fieldType === 'amount' || field.fieldType === 'number' || field.fieldType === 'percentage') && Number.isFinite(Number(stored))) {
            raw[`custom.${field.fieldKey}`] = { kind: field.fieldType === 'amount' ? 'amount' : field.fieldType === 'percentage' ? 'percent' : 'number', value: Number(stored) };
        }
        custom[field.fieldKey] = value;
        if (value) customList.push({ key: field.fieldKey, label: field.label, value });
    }

    const quotation = {
        id: source.id,
        code: source.code,
        subject: source.subject,
        date: formatDate(source.date, formats),
        validUntil: formatDate(source.validUntil, formats),
        stage: source.stage,
        opportunityCode: source.opportunityCode,
        preparedFor: source.preparedFor,
        otherRef: source.otherRef,
        validationPeriod: source.validationPeriod,
        issuingCompany: source.issuingCompany,
        currency: currencyLabel(currency),
        currencyCode: currency,
        // `1 USD = ₹84.25`; blank for INR and for a rate that wasn't recorded (`hideIfEmpty` fields drop out).
        exchangeRate: gst || !source.exchangeRate ? '' : `1 ${currency} = ${formatCurrency(source.exchangeRate, BASE_CURRENCY, formats, rateDecimals(source.exchangeRate))}`,
        remarks: source.remarks,
    };

    const theme = input.theme;
    const issuer = source.issuer ?? null;
    return {
        company: {
            companyName: issuer?.companyName || theme.companyName || source.issuingCompany,
            companyAddress: issuer?.address || theme.companyAddress,
            companyPhone: issuer?.phone || theme.companyPhone,
            companyEmail: issuer?.email || theme.companyEmail,
            companyGstNumber: issuer?.gstNumber || theme.companyGstNumber,
            companyWebsite: issuer?.website || theme.companyWebsite,
            companyPan: issuer?.pan ?? '',
            companyState: issuer?.state ?? '',
            ...bankContext(issuer ? issuer.bankAccounts : (source.bankAccounts ?? [])),
            // The builder canvas lays the template's company details under these only when true (contextWithTheme).
            fromCompanyDetails: Boolean(issuer),
            ...(theme.logoAssetKey ? { logoAssetKey: theme.logoAssetKey } : {}),
            logoDataUri: input.logoDataUri,
        },
        record: quotation,
        quotation,
        customer: {
            organizationName: source.organizationName,
            mailingName: source.mailingName,
            displayName: source.mailingName || source.organizationName || source.contactName,
            gstNumber: source.gstNumber,
            contactName: source.contactName,
            contactMobile: source.contactMobile,
            contactEmail: source.contactEmail,
        },
        billing: buildAddress(source.billing),
        shipping: buildAddress(source.shipping),
        salesPerson: source.salesPerson,
        lineItems,
        totals,
        terms: source.terms,
        custom,
        customList,
        gstRates,
        currency,
        raw,
        meta: { generatedAt: formatDateTime(new Date(), input.timeZone, formats), generatedBy: input.generatedBy, numberLocale: groupingLocale(formats) },
    };
}

// ─── Database loader ────────────────────────────────────────────────────────────

const notFound = () => HttpError.notFound('Quotation not found');

/** What a line item's Product columns print of its catalog product (deleted products included: the line still names them). */
const LINE_PRODUCT_COLUMNS = { productCode: true, hsnCode: true, productCategory: true, type: true, manufacturer: true, customDataJson: true } as const;

/** The parts of a company's branding it has set. Pure. */
export function issuerBranding(issuer: Pick<IssuerDetails, 'logoAssetKey' | 'sealAssetKey' | 'brandColor'> | null): IssuerBranding | undefined {
    if (!issuer) return undefined;
    const branding: IssuerBranding = {
        ...(issuer.logoAssetKey ? { logoAssetKey: issuer.logoAssetKey } : {}),
        ...(issuer.sealAssetKey ? { sealAssetKey: issuer.sealAssetKey } : {}),
        ...(issuer.brandColor ? { brandColor: issuer.brandColor } : {}),
    };
    return Object.keys(branding).length > 0 ? branding : undefined;
}

async function loadRecordMeta(recordId: string, user: AuthUser, access: PdfRecordAccess = 'view'): Promise<RecordMeta> {
    const row = await prisma.quotation.findFirst({
        where: { id: recordId, isDeleted: false },
        select: {
            id: true,
            quotationCode: true,
            organizationName: true,
            contact: true,
            company: true,
            revisionNumber: true,
            updatedAt: true,
            assignedTo: true,
            createdBy: true,
            opportunityRecord: { select: { opportunityCode: true } },
        },
    });
    if (!row) throw notFound();
    assertRecordAccess(user, row, 'quotations', access);
    const [shown, products, salesPerson] = await Promise.all([
        shownNumberModules(),
        // The Product columns print the catalog's current values, so editing a line's product changes the PDF too.
        prisma.product.aggregate({ where: { quotationLineItems: { some: { quotationId: row.id } } }, _max: { updatedAt: true } }),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: { signatureAssetKey: true, fullName: true } }) : null,
    ]);
    // Numbers without an admin-added series stay in the backend.
    const code = shown.has('quotation') ? row.quotationCode : '';
    const revision = row.revisionNumber > 0 ? `R${row.revisionNumber}` : '';
    const productsUpdatedAt = products._max.updatedAt;
    return {
        id: row.id,
        updatedAt: productsUpdatedAt && productsUpdatedAt > row.updatedAt ? productsUpdatedAt : row.updatedAt,
        fileName: {
            number: code,
            // A revision's number is the original's with `-R<n>` (quotation.revisions.ts).
            baseNumber: revision && code.endsWith(`-${revision}`) ? code.slice(0, -revision.length - 1) : code,
            revision,
            opportunityNumber: shown.has('opportunity') ? (row.opportunityRecord?.opportunityCode ?? '') : '',
            customer: row.organizationName || row.contact || '',
            organization: row.organizationName ?? '',
            contact: row.contact ?? '',
            company: row.company ?? '',
            owner: ownerName(row.assignedTo, salesPerson),
        },
        title: [code, row.organizationName || row.contact].filter(Boolean).join(' · ') || 'Quotation',
        preferredTemplateIds: await companyService.quotationPdfTemplatesFor(row.company),
        branding: issuerBranding(await companyService.issuerFor(row.company)),
        ...(salesPerson?.signatureAssetKey ? { signatureAssetKey: salesPerson.signatureAssetKey } : {}),
    };
}

async function loadSource(recordId: string): Promise<QuotationSource> {
    const row = await prisma.quotation.findFirst({
        where: { id: recordId, isDeleted: false },
        include: { lineItems: { ...lineItemsInclude, include: { product: { select: LINE_PRODUCT_COLUMNS } } }, opportunityRecord: { select: { opportunityCode: true } } },
    });
    if (!row) throw notFound();
    const user = row.assignedTo
        ? await prisma.user.findUnique({ where: { username: row.assignedTo }, select: { username: true, fullName: true, phone: true, email: true, signatureAssetKey: true } })
        : null;

    const shown = await shownNumberModules();
    return {
        id: row.id,
        // Numbers without an admin-added series stay in the backend (blank, so `hideIfEmpty` fields drop out).
        code: shown.has('quotation') ? row.quotationCode : '',
        subject: text(row.quotationSubject),
        date: row.quotationDate,
        validUntil: row.validUntil,
        stage: row.quoteStage,
        opportunityCode: shown.has('opportunity') ? (row.opportunityRecord?.opportunityCode ?? '') : '',
        preparedFor: row.preparedFor,
        otherRef: text(row.otherRef),
        validationPeriod: text(row.validationPeriod),
        issuingCompany: row.company,
        issuer: await companyService.issuerFor(row.company),
        currency: row.currency,
        exchangeRate: row.exchangeRate === null ? null : decimalToNumber(row.exchangeRate),
        remarks: text(row.remarks),
        organizationName: text(row.organizationName),
        mailingName: text(row.mailingName),
        gstNumber: text(row.gstNumber),
        contactName: row.contact,
        contactMobile: text(row.contactNumber),
        contactEmail: text(row.contactEmail),
        billing: {
            street: row.billingAddress,
            city: row.billingCity,
            state: row.billingState,
            postalCode: row.billingPostalCode,
            country: row.billingCountry,
        },
        shipping: row.copyAddressFromBilling
            ? { street: row.billingAddress, city: row.billingCity, state: row.billingState, postalCode: row.billingPostalCode, country: row.billingCountry }
            : {
                  street: text(row.shippingAddress),
                  city: text(row.shippingCity),
                  state: text(row.shippingState),
                  postalCode: text(row.shippingPostalCode),
                  country: text(row.shippingCountry),
              },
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
        terms: {
            paymentTerms: text(row.paymentTerms),
            paymentTermsDescription: text(row.paymentTermsDescription),
            termsAndCondition: text(row.termsAndCondition),
            termsAndConditionDescription: text(row.termsAndConditionDescription || row.termsAndConditions),
        },
        lineItems: (row.lineItems ?? []).map((item) => ({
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
        })),
        customValues: parseCustomFields(row.customDataJson),
    };
}

/** Loads the quotation (404 when missing / soft-deleted) and assembles its PDF context. */
export async function buildQuotationPdfContext(recordId: string, input: ContextBuildInput): Promise<PdfContext> {
    return assembleQuotationContext(await loadSource(recordId), input);
}

export function sampleCustomValues(customFields: CustomFieldMeta[]): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    for (const field of customFields) {
        values[field.fieldKey] =
            field.fieldType === 'date' ? '2026-11-20' : field.fieldType === 'checkbox' ? true : ['number', 'amount', 'percentage'].includes(field.fieldType) ? 12 : `Sample ${field.label}`;
    }
    return values;
}

export const quotationPdfAdapter = {
    auditEntityType: 'Quotation',
    fileNameDocument: 'QUOTATION',
    loadRecordMeta,
    buildContext: buildQuotationPdfContext,
} satisfies Omit<PdfModuleAdapter, 'buildSampleContext'>;

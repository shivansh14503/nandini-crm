import type { Prisma } from '../../../generated/prisma/client.js';
import { formatWallClock, groupingLocale, type DisplayFormats } from '../../company-formats/core/displayFormats.js';
import type { BankAccountDto, IssuerDetails } from '../../company-settings/company.service.js';
import { BASE_CURRENCY } from '../../currencies/currency.catalog.js';
import type { RawFieldValue } from '../document/fieldFormat.js';
import { dayOf, formatCurrency, formatDate, formatDateTime, formatNumber, slugify } from '../format.js';
import type { PdfAddress, PdfContext, PdfSampleKey } from '../pdf.types.js';
import type { AuditEntityType } from '../../../services/audit.service.js';
import type { AuthUser } from '../../../types/user.types.js';
import type { ContextBuildInput, PdfModuleAdapter, PdfRecordAccess, RecordMeta } from './contextTypes.js';
import { bankContext, buildAddress, formatCustomValue, sampleCustomValues } from './quotationContext.js';

/**
 * The context of a record module without line items (CRM-442: leads, organizations, contacts, tickets, development
 * projects). Each module's loader turns its row into a `RecordSource` (values already in the record's own words); this
 * formats them the one way every module prints: dates and amounts in the company's display formats, lists joined,
 * yes / no as words, and the raw dates and amounts a field's own format options work from (CRM-418). Pure.
 */

/** One value of the record, before formatting. A plain string prints as it is. */
export type RecordValue =
    | string
    | { kind: 'date'; value: Date | string | null }
    /** A local date and time (`YYYY-MM-DDTHH:mm`), printed as the company writes both. */
    | { kind: 'wallClock'; value: string }
    /** Rupees (records without a currency of their own). */
    | { kind: 'amount'; value: number | null }
    | { kind: 'number'; value: number | null }
    | { kind: 'list'; value: readonly string[] }
    | { kind: 'yesNo'; value: boolean };

export const dateValue = (value: Date | string | null): RecordValue => ({ kind: 'date', value });
export const amountValue = (value: number | null): RecordValue => ({ kind: 'amount', value });
export const listValue = (value: readonly string[]): RecordValue => ({ kind: 'list', value });
export const yesNoValue = (value: boolean): RecordValue => ({ kind: 'yesNo', value });
export const numberValue = (value: number | null): RecordValue => ({ kind: 'number', value });

/** A local date and its optional time (`10:30`) as one value; a time it can't read prints after the date. */
export function wallClockValue(day: Date | string | null, time = ''): RecordValue {
    const date = dayOf(day);
    if (!date) return '';
    return { kind: 'wallClock', value: time ? `${date}T${time}` : date };
}

/** A user printed on the PDF (the record's owner): also `salesPerson`, so a Signature block's "record owner" prints theirs. */
export interface PdfPerson {
    username: string;
    fullName: string;
    phone: string;
    email: string;
    signatureAssetKey: string;
}

export const NO_PERSON: PdfPerson = { username: '', fullName: '', phone: '', email: '', signatureAssetKey: '' };
export const NO_ADDRESS: Omit<PdfAddress, 'full'> = { street: '', city: '', state: '', postalCode: '', country: '' };

export interface PdfCustomer {
    organizationName: string;
    mailingName: string;
    gstNumber: string;
    contactName: string;
    contactMobile: string;
    contactEmail: string;
}

export const NO_CUSTOMER: PdfCustomer = { organizationName: '', mailingName: '', gstNumber: '', contactName: '', contactMobile: '', contactEmail: '' };

export interface RecordSource {
    id: string;
    values: Record<string, RecordValue>;
    /** The principal company's details; null = the template's company details print. */
    issuer: IssuerDetails | null;
    /** Bank accounts printed when there is no issuer (the preview samples' accounts). */
    bankAccounts?: BankAccountDto[];
    customer: PdfCustomer;
    billing: Omit<PdfAddress, 'full'>;
    shipping: Omit<PdfAddress, 'full'>;
    owner: PdfPerson;
    customValues: Record<string, unknown>;
}

export interface RecordShape {
    /** Context key of the record's own values (`lead`, `ticket`), also printed as `record`. */
    alias: string;
    /** Context key of the owner (`assignedTo`, `developer`). */
    ownerAlias: string;
}

/**
 * The record's values as printed (`record`, also under its alias) and the raw dates and numbers behind them, by both
 * paths (`lead.nextFollowupDate`, `record.nextFollowupDate`).
 */
export function formatRecordValues(alias: string, id: string, values: Record<string, RecordValue>, formats: DisplayFormats): { record: Record<string, string>; raw: Record<string, RawFieldValue> } {
    const raw: Record<string, RawFieldValue> = {};
    const record: Record<string, string> = { id };

    for (const [key, value] of Object.entries(values)) {
        const paths = [`${alias}.${key}`, `record.${key}`];
        const setRaw = (rawValue: RawFieldValue) => paths.forEach((path) => (raw[path] = rawValue));
        if (typeof value === 'string') {
            record[key] = value;
            continue;
        }
        switch (value.kind) {
            case 'date': {
                record[key] = formatDate(value.value, formats);
                const day = dayOf(value.value);
                if (day) setRaw({ kind: 'date', value: day });
                break;
            }
            case 'wallClock': {
                const [day, time = ''] = value.value.split('T');
                const printed = time ? formatWallClock(value.value, formats, { legacyDate: 'DD MMM YYYY', legacyTime: 'HH:mm' }) : formatDate(day, formats);
                // A time it can't read (older free text) prints after the date as it is.
                record[key] = printed === value.value ? `${formatDate(day, formats)} ${time}`.trim() : printed;
                setRaw({ kind: 'date', value: day });
                break;
            }
            case 'amount':
                record[key] = value.value === null ? '' : formatCurrency(value.value, BASE_CURRENCY, formats);
                if (value.value !== null) setRaw({ kind: 'amount', value: value.value });
                break;
            case 'number':
                record[key] = value.value === null ? '' : formatNumber(value.value, 2, formats);
                if (value.value !== null) setRaw({ kind: 'number', value: value.value });
                break;
            case 'list':
                record[key] = value.value.filter(Boolean).join(', ');
                break;
            case 'yesNo':
                record[key] = value.value ? 'Yes' : 'No';
                break;
        }
    }

    return { record, raw };
}

export function assembleRecordContext(shape: RecordShape, source: RecordSource, input: ContextBuildInput): PdfContext {
    const { formats, theme } = input;
    const { record, raw } = formatRecordValues(shape.alias, source.id, source.values, formats);

    const custom: Record<string, string> = {};
    const customList: PdfContext['customList'] = [];
    for (const field of input.customFields) {
        const stored = source.customValues[field.fieldKey];
        const value = formatCustomValue(stored, field.fieldType, BASE_CURRENCY, formats);
        if (field.fieldType === 'date') {
            const day = dayOf(stored);
            if (day) raw[`custom.${field.fieldKey}`] = { kind: 'date', value: day };
        } else if (value && (field.fieldType === 'amount' || field.fieldType === 'number' || field.fieldType === 'percentage') && Number.isFinite(Number(stored))) {
            raw[`custom.${field.fieldKey}`] = { kind: field.fieldType === 'amount' ? 'amount' : field.fieldType === 'percentage' ? 'percent' : 'number', value: Number(stored) };
        }
        custom[field.fieldKey] = value;
        if (value) customList.push({ key: field.fieldKey, label: field.label, value });
    }

    const issuer = source.issuer;
    const customer = source.customer;
    return {
        company: {
            companyName: issuer?.companyName || theme.companyName,
            companyAddress: issuer?.address || theme.companyAddress,
            companyPhone: issuer?.phone || theme.companyPhone,
            companyEmail: issuer?.email || theme.companyEmail,
            companyGstNumber: issuer?.gstNumber || theme.companyGstNumber,
            companyWebsite: issuer?.website || theme.companyWebsite,
            companyPan: issuer?.pan ?? '',
            companyState: issuer?.state ?? '',
            ...bankContext(issuer ? issuer.bankAccounts : (source.bankAccounts ?? [])),
            fromCompanyDetails: Boolean(issuer),
            ...(theme.logoAssetKey ? { logoAssetKey: theme.logoAssetKey } : {}),
            logoDataUri: input.logoDataUri,
        },
        record,
        [shape.alias]: record,
        customer: { ...customer, displayName: customer.mailingName || customer.organizationName || customer.contactName },
        billing: buildAddress(source.billing),
        shipping: buildAddress(source.shipping),
        [shape.ownerAlias]: source.owner,
        salesPerson: source.owner,
        lineItems: [],
        totals: {},
        terms: {},
        custom,
        customList,
        currency: BASE_CURRENCY,
        raw,
        meta: { generatedAt: formatDateTime(new Date(), input.timeZone, formats), generatedBy: input.generatedBy, numberLocale: groupingLocale(formats) },
    };
}

// ─── Shared by the loaders ──────────────────────────────────────────────────────

/** `<number>_<who>` without an extension; `fallback` when both are blank. */
export function recordFileBaseName(number: string, who: string, fallback: string): string {
    const safeNumber = number.replace(/[^A-Za-z0-9_-]+/g, '-');
    return [safeNumber, slugify(who)].filter(Boolean).join('_') || fallback;
}

/** The latest of the dates given (what the PDF cache key needs: the record and the records it prints from). */
export const latestOf = (...dates: (Date | null | undefined)[]): Date => dates.filter((d): d is Date => Boolean(d)).reduce((a, b) => (b > a ? b : a));

/** The user's printable details (blank but the username when they're gone). */
export function personOf(username: string, user: { fullName: string | null; phone: string | null; email: string | null; signatureAssetKey: string | null } | null): PdfPerson {
    return {
        username,
        fullName: user?.fullName || username,
        phone: user?.phone ?? '',
        email: user?.email ?? '',
        signatureAssetKey: user?.signatureAssetKey ?? '',
    };
}

/** What `personOf` reads of a user. */
export const PERSON_SELECT = { fullName: true, phone: true, email: true, signatureAssetKey: true } as const;

/** First email of a record's EntityEmail list (primary first). */
export const FIRST_EMAIL = { select: { email: true }, orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }], take: 1 } satisfies Prisma.EntityEmailFindManyArgs;

// ─── Preview samples ────────────────────────────────────────────────────────────

export const SAMPLE_BANK_ACCOUNTS: BankAccountDto[] = [
    {
        id: 'sample-bank-1',
        accountName: 'Nandini Infosys Pvt. Ltd.',
        bankName: 'HDFC Bank',
        accountNo: '50200012345678',
        ifscCode: 'HDFC0001234',
        typeOfAccount: 'Current Account',
        bankAddress: 'Sector 14 Branch, Gurugram, Haryana - 122001',
        upiId: 'nandiniinfosys@hdfcbank',
        swiftCode: 'HDFCINBBXXX',
        isDefault: true,
        isActive: true,
    },
];

export const SAMPLE_CUSTOMER: PdfCustomer = {
    organizationName: 'Shree Ganesh Textiles Pvt. Ltd.',
    mailingName: 'Shree Ganesh Textiles Pvt. Ltd.',
    gstNumber: '24AAKCS1234M1Z9',
    contactName: 'Rakesh Mehta',
    contactMobile: '+91 98250 12345',
    contactEmail: 'rakesh.mehta@sgtextiles.example',
};

export const SAMPLE_BILLING: Omit<PdfAddress, 'full'> = { street: 'Plot 14, GIDC Industrial Estate, Phase II', city: 'Surat', state: 'Gujarat', postalCode: '394230', country: 'India' };
export const SAMPLE_SHIPPING: Omit<PdfAddress, 'full'> = { street: 'Godown 7, Sachin GIDC', city: 'Surat', state: 'Gujarat', postalCode: '394230', country: 'India' };
export const SAMPLE_OWNER: PdfPerson = { username: 'priya.sharma', fullName: 'Priya Sharma', phone: '+91 99099 88776', email: 'priya.sharma@nandini.example', signatureAssetKey: '' };

/** Blank of each kind: what the `sparse` sample leaves of a value. */
function blankOf(value: RecordValue): RecordValue {
    if (typeof value === 'string') return '';
    switch (value.kind) {
        case 'date':
            return { kind: 'date', value: null };
        case 'wallClock':
            return '';
        case 'amount':
        case 'number':
            return { ...value, value: null };
        case 'list':
            return { kind: 'list', value: [] };
        case 'yesNo':
            return value;
    }
}

/**
 * A module's sample record as one of the preview samples (CRM-421): records without a currency have no `foreign` one
 * (it is the standard one); `long` repeats the record's long text (`longKey`) to run onto a second page; `sparse` keeps
 * only the values named in `keep`.
 */
export function sampleRecordSource(base: Omit<RecordSource, 'customValues'>, customValues: Record<string, unknown>, sample: PdfSampleKey, opts: { longKey: string; keep: readonly string[] }): RecordSource {
    switch (sample) {
        case 'standard':
        case 'foreign':
            return { ...base, customValues };
        case 'long': {
            const line = String(base.values[opts.longKey] ?? '').split('\n')[0];
            return { ...base, customValues, values: { ...base.values, [opts.longKey]: Array.from({ length: 40 }, (_, i) => `${i + 1}. ${line}`).join('\n') } };
        }
        case 'noBank':
            return { ...base, customValues, bankAccounts: [], issuer: null };
        case 'sparse':
            return {
                ...base,
                values: Object.fromEntries(Object.entries(base.values).map(([key, value]) => [key, opts.keep.includes(key) ? value : blankOf(value)])),
                bankAccounts: [],
                customer: { ...NO_CUSTOMER, organizationName: base.customer.organizationName, contactName: base.customer.contactName },
                billing: NO_ADDRESS,
                shipping: NO_ADDRESS,
                owner: NO_PERSON,
                customValues: {},
            };
    }
}

// ─── Adapter ────────────────────────────────────────────────────────────────────

export interface RecordPdfModule {
    shape: RecordShape;
    auditEntityType: AuditEntityType;
    /** 404 when missing / soft-deleted, 403 without access (see PdfModuleAdapter). */
    loadRecordMeta(recordId: string, user: AuthUser, access?: PdfRecordAccess): Promise<RecordMeta>;
    loadSource(recordId: string): Promise<RecordSource>;
    sample: Omit<RecordSource, 'customValues'>;
    /** The long text the `long` sample repeats and the values the `sparse` one keeps. */
    sampleOptions: { longKey: string; keep: readonly string[] };
}

/** A record module's PDF adapter: the database loader and the preview samples, both through assembleRecordContext. */
export function recordPdfAdapter(config: RecordPdfModule): PdfModuleAdapter {
    return {
        auditEntityType: config.auditEntityType,
        loadRecordMeta: config.loadRecordMeta,
        buildContext: async (recordId, input) => assembleRecordContext(config.shape, await config.loadSource(recordId), input),
        buildSampleContext: (input, sample = 'standard') =>
            assembleRecordContext(config.shape, sampleRecordSource(config.sample, sampleCustomValues(input.customFields), sample, config.sampleOptions), input),
    };
}
